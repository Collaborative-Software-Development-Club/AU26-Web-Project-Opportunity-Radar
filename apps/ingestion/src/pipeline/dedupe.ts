import { createHash } from 'node:crypto';
import type { NormalizedLocation } from './normalize';

// Cross-board dedupe: an exact match on normalized organization, title and locations, with no similarity score.
// A duplicate is linked to one visible row and hidden; nothing is deleted or merged.

export type DedupeInput = {
	title: string;
	organization?: { name: string } | null;
	locations?: readonly Pick<NormalizedLocation, 'city' | 'stateRegion' | 'country' | 'countryCode'>[];
};

export type DedupeRow = {
	id: string;
	dedupeKey: string | null;
	applicationUrl: string;
	status: 'active' | 'closed' | 'expired';
	firstSeenAt: Date;
	duplicateOfId: string | null;
	dedupeExempt: boolean;
};

// One row whose duplicate_of_id must change; null makes the row visible again.
export type DuplicateLinkChange = { id: string; duplicateOfId: string | null };
export type AmbiguousGroup = { dedupeKey: string; ids: string[] };
export type DuplicateLinkPlan = { changes: DuplicateLinkChange[]; ambiguous: AmbiguousGroup[] };

// Names that normalization alone does not unify. Grow it from the cleanup report's near-misses.
const ORGANIZATION_ALIASES = new Map<string, string>([
	['royal philips', 'philips'],
]);

const LEGAL_ENDINGS = new Set([
	'inc', 'llc', 'ltd', 'limited', 'corp', 'corporation', 'co', 'company',
	'gmbh', 'ag', 'plc', 'nv', 'bv', 'sa', 'group', 'holdings',
]);

// Lowercase, accents removed, every run of punctuation or space collapsed to one space.
const normalizeText = (value: string | null | undefined): string =>
	(value ?? '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function organizationKey(name: string): string {
	const words = normalizeText(name).split(' ').filter(Boolean);
	if (words.length > 1 && words[0] === 'the') words.shift();
	// Only one trailing legal ending is dropped, so "Foo Group" and "Foo Group Inc" stay apart.
	if (words.length > 1 && LEGAL_ENDINGS.has(words[words.length - 1]!)) words.pop();
	const key = words.join(' ');
	return ORGANIZATION_ALIASES.get(key) ?? key;
}

export const titleKey = (title: string): string => normalizeText(title);

// The sorted set of city|state|country. The country falls back to its name when the code is missing.
export function locationKey(locations: DedupeInput['locations']): string[] {
	const parts = (locations ?? []).map(location => [
		normalizeText(location.city),
		normalizeText(location.stateRegion),
		location.countryCode?.trim().toUpperCase() || normalizeText(location.country),
	].join('|'));
	return [...new Set(parts)].filter(part => part !== '||').sort();
}

// Null means the row takes no part in dedupe: no organization, or nothing left to match on.
export function dedupeKey(row: DedupeInput): string | null {
	const organization = row.organization ? organizationKey(row.organization.name) : '';
	const title = titleKey(row.title);
	const locations = locationKey(row.locations);
	if (!organization || !title || !locations.length) return null;
	return createHash('sha256').update(JSON.stringify([organization, title, locations])).digest('hex');
}

// The board is the host plus the first path segment: "job-boards.greenhouse.io/lilasciences".
export function boardKey(applicationUrl: string): string | null {
	const url = URL.parse(applicationUrl.trim());
	if (!url || !url.host) return null;
	const segment = url.pathname.split('/').find(Boolean)?.toLowerCase();
	return segment ? `${url.host}/${segment}` : url.host;
}

// Active first, then the earliest first_seen_at, then the lowest id.
function visibleFirst(a: DedupeRow, b: DedupeRow): number {
	const active = Number(b.status === 'active') - Number(a.status === 'active');
	if (active) return active;
	const seen = a.firstSeenAt.getTime() - b.firstSeenAt.getTime();
	if (seen) return seen;
	return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// Plans every link from scratch, so a run fixes links left by an older rule. Exempt rows are left alone.
// A group with two rows on one board is ambiguous: that board lists them as two jobs, so nothing in it is linked.
export function planDuplicateLinks(rows: readonly DedupeRow[]): DuplicateLinkPlan {
	const target = new Map<string, string | null>();
	const groups = new Map<string, DedupeRow[]>();
	const ambiguous: AmbiguousGroup[] = [];

	for (const row of rows) {
		if (row.dedupeExempt) continue;
		target.set(row.id, null);
		if (!row.dedupeKey) continue;
		const group = groups.get(row.dedupeKey);
		if (group) group.push(row);
		else groups.set(row.dedupeKey, [row]);
	}

	for (const [key, group] of groups) {
		if (group.length < 2) continue;
		const boards = group.map(row => boardKey(row.applicationUrl));
		// An unreadable URL could be on any board, so it counts as a clash.
		if (boards.includes(null) || new Set(boards).size < boards.length) {
			ambiguous.push({ dedupeKey: key, ids: group.map(row => row.id) });
			continue;
		}
		const [visible, ...duplicates] = [...group].sort(visibleFirst);
		for (const row of duplicates) target.set(row.id, visible!.id);
	}

	const changes: DuplicateLinkChange[] = [];
	for (const row of rows) {
		const duplicateOfId = target.get(row.id);
		if (duplicateOfId !== undefined && duplicateOfId !== row.duplicateOfId) changes.push({ id: row.id, duplicateOfId });
	}
	return { changes, ambiguous };
}
