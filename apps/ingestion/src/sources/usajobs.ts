import { politeFetch, type PoliteFetchOptions } from './politeFetch';
import type { StudentRole } from './student-role';

export const USAJOBS_SOURCE_NAME = 'usajobs';
export const USAJOBS_SEARCH_URL = 'https://data.usajobs.gov/api/Search';
// The documented limits: 500 rows per page and 10,000 rows per query.
const PAGE_SIZE = 500;
const MAX_ROWS = 10_000;

export type UsajobsKind = StudentRole;
// The hiring path decides the category. A posting open to both paths is an internship only when its offering type is
// 15328, "Internships" in the code list (/api/codelist/positionofferingtypes); otherwise it is a job for graduates.
export const USAJOBS_HIRING_PATHS: Record<UsajobsKind, string> = { internship: 'student', 'new-grad': 'graduates' };
const INTERNSHIP_OFFERING_TYPE = '15328';
// Both paths also return supervisory and clinical jobs at GS-12 and GS-13; a grade of 12 or more is not an entry role,
// except a law clerk program: the honors programs for LL.M. students start at GS-12.
const MAX_LOW_GRADE = 11;
const LAW_CLERK = /\blaw clerk\b/i;

// One entry of SearchResult.SearchResultItems; normalizeUsajobs reads the keys.
export type UsajobsItem = { MatchedObjectId?: unknown; MatchedObjectDescriptor?: unknown; [key: string]: unknown };
export type UsajobsRecord = { kind: UsajobsKind; item: UsajobsItem };
type Descriptor = {
	PositionTitle?: unknown; PositionOfferingType?: { Code?: unknown }[]; UserArea?: { Details?: { LowGrade?: unknown } };
};
const descriptor = (item: UsajobsItem) => (item.MatchedObjectDescriptor ?? {}) as Descriptor;

// The lowest grade is a number ("7", "07") on the GS-like scales; volunteer posts give "0" and pay bands give letters ("G").
export const entryGrade = (item: UsajobsItem): boolean => !(Number(descriptor(item).UserArea?.Details?.LowGrade) > MAX_LOW_GRADE)
	|| LAW_CLERK.test(String(descriptor(item).PositionTitle ?? ''));
export type UsajobsCredentials = { apiKey: string; userAgent: string };

type UsajobsSearchResponse = { SearchResult?: { SearchResultCountAll?: unknown; SearchResultItems?: unknown } };

export function usajobsSearchUrl(hiringPath: string, page: number): string {
	const params = new URLSearchParams({ HiringPath: hiringPath, Fields: 'Full', ResultsPerPage: String(PAGE_SIZE), Page: String(page) });
	return `${USAJOBS_SEARCH_URL}?${params}`;
}

export async function fetchUsajobsPage(
	hiringPath: string,
	page: number,
	credentials: UsajobsCredentials,
	fetchOptions: PoliteFetchOptions = {},
): Promise<{ items: UsajobsItem[]; total: number }> {
	// The API needs all three headers; User-Agent is the email address the key was issued to. One retry at most.
	const body = await politeFetch(usajobsSearchUrl(hiringPath, page), {
		maxAttempts: 2,
		...fetchOptions,
		headers: {
			Accept: 'application/json', Host: 'data.usajobs.gov', 'User-Agent': credentials.userAgent, 'Authorization-Key': credentials.apiKey,
		},
	});

	let payload: UsajobsSearchResponse;
	try {
		payload = JSON.parse(body) as UsajobsSearchResponse;
	} catch {
		throw new Error('USAJOBS returned invalid JSON.');
	}
	const items = payload.SearchResult?.SearchResultItems;
	const total = Number(payload.SearchResult?.SearchResultCountAll);
	if (!Array.isArray(items) || !Number.isInteger(total) || total < 0) throw new Error('USAJOBS search response was invalid.');
	return { items: items.filter((item): item is UsajobsItem => Boolean(item) && typeof item === 'object'), total };
}

// Reads each hiring path page by page and keeps the entry-grade postings, each once.
// maxResults caps the postings kept from each path, not the whole run.
export async function extractUsajobs(options: {
	credentials: UsajobsCredentials;
	maxResults?: number;
	fetchOptions?: PoliteFetchOptions;
}): Promise<{ records: UsajobsRecord[] }> {
	const maxResults = options.maxResults ?? Number.POSITIVE_INFINITY;
	const seen = new Map<string, UsajobsRecord>();
	const records: UsajobsRecord[] = [];

	for (const kind of Object.keys(USAJOBS_HIRING_PATHS) as UsajobsKind[]) {
		let taken = 0;
		for (let page = 1; taken < maxResults; page++) {
			const { items, total } = await fetchUsajobsPage(USAJOBS_HIRING_PATHS[kind], page, options.credentials, options.fetchOptions);
			for (const item of items) {
				if (taken >= maxResults) break;
				if (!entryGrade(item)) continue;
				// A posting without an id is kept, and the normalizer rejects it.
				const id = String(item.MatchedObjectId ?? '').trim();
				const first = seen.get(id);
				if (id && first) {
					if (descriptor(first.item).PositionOfferingType?.[0]?.Code !== INTERNSHIP_OFFERING_TYPE) first.kind = 'new-grad';
					continue;
				}
				const record = { kind, item };
				if (id) seen.set(id, record);
				records.push(record);
				taken += 1;
			}
			if (items.length < PAGE_SIZE || page * PAGE_SIZE >= Math.min(total, MAX_ROWS)) break;
		}
	}

	return { records };
}
