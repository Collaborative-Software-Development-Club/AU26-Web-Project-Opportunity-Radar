import { createHash } from 'node:crypto';
import type { NormalizedLocation } from './normalize';

// Cross-board dedupe: an exact match on normalized organization, title and locations, with no similarity score.
// Two rows whose application URLs name one posting also match, whatever their organization names, and so do two rows
// with one title and one application URL.
// A duplicate is linked to one visible row and hidden; nothing is deleted or merged.

export type DedupeInput = {
	title: string;
	organization?: { name: string } | null;
	locations?: readonly Pick<NormalizedLocation, 'city' | 'stateRegion' | 'country' | 'countryCode'>[];
};

export type DedupeRow = {
	id: string;
	title: string;
	dedupeKey: string | null;
	applicationUrl: string;
	status: 'active' | 'closed' | 'expired';
	firstSeenAt: Date;
	duplicateOfId: string | null;
	dedupeExempt: boolean;
};

// One row whose duplicate_of_id must change; null makes the row visible again.
export type DuplicateLinkChange = { id: string; duplicateOfId: string | null };
// The rows that stay visible in a group the planner does not link: one for each posting.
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

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
// The URL forms that name one posting, matched against the host and path in lower case. The second part is the identity:
// the host and the posting id, without what differs between two URLs of one posting.
const POSTING_URL_FORMS: [RegExp, string][] = [
	[new RegExp(`^(jobs\\.lever\\.co/[^/]+/${UUID})(?:/apply)?$`), '$1'],
	[new RegExp(`^(jobs\\.ashbyhq\\.com/[^/]+/${UUID})(?:/application)?$`), '$1'],
	// Greenhouse serves one board on two hosts.
	[/^(?:job-)?boards\.greenhouse\.io\/([^/]+)\/jobs\/(\d+)$/, 'greenhouse.io/$1/$2'],
	// Oracle Recruiting Cloud serves one posting under several career sites of one host, so the language and the site are left out.
	[/^([^/]+)\/hcmui\/candidateexperience\/[^/]+\/sites\/[^/]+\/job\/([^/]+)$/, '$1/hcmui/$2'],
];

// The posting behind an application URL, for the URL forms that carry a posting id. Null for every other URL.
// The query string, a trailing slash and letter case make no difference.
export function postingIdentity(applicationUrl: string): string | null {
	const url = URL.parse(applicationUrl.trim());
	if (!url) return null;
	const page = `${url.hostname}${url.pathname}`.toLowerCase().replace(/\/+$/, '');
	for (const [form, identity] of POSTING_URL_FORMS) {
		if (form.test(page)) return page.replace(form, identity);
	}
	// A Greenhouse posting on the employer's own site names its id and no board, so the site stands in for the board.
	const id = url.searchParams.get('gh_jid');
	return id && /^\d+$/.test(id) ? `${url.hostname.replace(/^www\./, '')}?gh_jid=${id}` : null;
}

// The application URL as a posting identity, for a URL with no known form. Null for a URL with no path, or with no digit
// in its path or query, such as a careers home page: it names no posting id. utm_* parameters, the fragment, a trailing
// slash and the case of the host make no difference.
export function sameUrlIdentity(applicationUrl: string): string | null {
	const url = URL.parse(applicationUrl.trim());
	if (!url) return null;
	const path = url.pathname.replace(/\/+$/, '');
	const query = new URLSearchParams([...url.searchParams].filter(([name]) => !/^utm_/i.test(name))).toString();
	return path && /\d/.test(path + query) ? `${url.host}${path}${query && `?${query}`}` : null;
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
// Rows with one posting identity and one title are one posting, whatever their keys and boards. For a URL with no known
// form, the identity is the URL itself, unless rows with two titles share it. Postings that share a key
// form a group. A group with two postings on one board is ambiguous: that board lists them as two jobs, so only the rows
// of one posting are linked in it.
export function planDuplicateLinks(rows: readonly DedupeRow[]): DuplicateLinkPlan {
	const target = new Map<string, string | null>();
	const ambiguous: AmbiguousGroup[] = [];
	// The rows of one posting can have two keys (one job under two organization names), and the posting then joins both
	// groups. The parent map merges them.
	const parent = new Map<string, string>();
	const rootOf = (node: string): string => {
		for (let next = parent.get(node); next !== undefined; next = parent.get(node)) node = next;
		return node;
	};
	const keyed: { row: DedupeRow; posting: string }[] = [];
	// A URL that rows with two titles share is a careers page of several jobs, so it names no posting.
	// shortcut: such a page with a digit and one title still links that title in two cities; compare locations if one shows up.
	const titlesAt = new Map<string, Set<string>>();
	for (const row of rows) {
		const url = row.dedupeKey ? sameUrlIdentity(row.applicationUrl) : null;
		if (url) titlesAt.set(url, (titlesAt.get(url) ?? new Set<string>()).add(titleKey(row.title)));
	}

	for (const row of rows) {
		if (row.dedupeExempt) continue;
		target.set(row.id, null);
		if (!row.dedupeKey) continue;
		const url = sameUrlIdentity(row.applicationUrl);
		const identity = postingIdentity(row.applicationUrl) ?? (url && titlesAt.get(url)!.size === 1 ? url : null);
		// One identity under two titles is a sign of a wrong identity, so the title is part of the posting.
		const posting = identity ? `${identity} ${titleKey(row.title)}` : row.id;
		keyed.push({ row, posting });
		const [from, to] = [rootOf(`posting ${posting}`), rootOf(`key ${row.dedupeKey}`)];
		if (from !== to) parent.set(from, to);
	}

	const groups = new Map<string, Map<string, DedupeRow[]>>();
	for (const { row, posting } of keyed) {
		const root = rootOf(`key ${row.dedupeKey}`);
		const postings = groups.get(root) ?? new Map<string, DedupeRow[]>();
		groups.set(root, postings);
		postings.set(posting, [...(postings.get(posting) ?? []), row]);
	}

	for (const group of groups.values()) {
		const postings = [...group.values()];
		// One posting counts once on a board. An unreadable URL could be on any board, so it counts as a clash.
		const boards = postings.flatMap(posting => [...new Set(posting.map(row => boardKey(row.applicationUrl)))]);
		const clash = postings.length > 1 && (boards.includes(null) || new Set(boards).size < boards.length);
		const visible = (clash ? postings : [postings.flat()]).map((unit) => {
			const [first, ...duplicates] = [...unit].sort(visibleFirst);
			for (const row of duplicates) target.set(row.id, first!.id);
			return first!;
		});
		if (clash) ambiguous.push({ dedupeKey: visible[0]!.dedupeKey!, ids: visible.map(row => row.id) });
	}

	const changes: DuplicateLinkChange[] = [];
	for (const row of rows) {
		const duplicateOfId = target.get(row.id);
		if (duplicateOfId !== undefined && duplicateOfId !== row.duplicateOfId) changes.push({ id: row.id, duplicateOfId });
	}
	return { changes, ambiguous };
}
