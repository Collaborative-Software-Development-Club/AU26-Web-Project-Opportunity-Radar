import { politeFetch, type PoliteFetchOptions } from './politeFetch';
import { studentRole, type StudentRole } from './student-role';

export const FREEHIRE_SOURCE_NAME = 'freehire';
// The agent search takes the same query and filters as /jobs/search and returns each hit's full description, not a preview.
export const FREEHIRE_SEARCH_URL = 'https://freehire.me/api/v1/agent/jobs/search';
const PAGE_SIZE = 100;
const MAX_DEPTH = 10_000;

export type FreehireKind = StudentRole;

// Title-only searches: Freehire's employment_type/seniority facets are too noisy (sales reps tagged as internships).
// The queries only find the hits. The shared role check on the title decides whether a hit loads and under which category.
export const FREEHIRE_QUERIES: Record<FreehireKind, string> = {
	// "co-op" is quoted: unquoted it splits into co + op, and "co" matches every ", CO" (Colorado) title.
	internship: 'intern OR internship OR "co-op"',
	'new-grad': '"new grad" OR "new graduate" OR "university graduate" OR "recent graduate" OR "early career"',
};

export type FreehireJob = {
	public_slug?: unknown;
	title?: unknown;
	url?: unknown;
	description?: unknown;
	posted_at?: unknown;
	closed_at?: unknown;
	[key: string]: unknown;
};

export type FreehireRecord = { kind: FreehireKind; job: FreehireJob };

type FreehireSearchResponse = {
	data?: unknown;
	meta?: { total?: unknown; ignored_params?: unknown; ignored_values?: unknown };
};

export function freehireSearchUrl(q: string, offset: number, limit: number, postedWithinDays: number): string {
	const params = new URLSearchParams({
		q,
		q_fields: 'title',
		countries: 'us',
		posted_within_days: String(postedWithinDays),
		limit: String(limit),
		offset: String(offset),
		description_format: 'text',
	});
	return `${FREEHIRE_SEARCH_URL}?${params}`;
}

export async function fetchFreehirePage(
	q: string,
	offset: number,
	limit: number,
	postedWithinDays: number,
	fetchOptions: PoliteFetchOptions = {},
): Promise<{ jobs: FreehireJob[]; total: number }> {
	const body = await politeFetch(freehireSearchUrl(q, offset, limit, postedWithinDays), {
		...fetchOptions,
		headers: { Accept: 'application/json' },
	});

	let payload: FreehireSearchResponse;
	try {
		payload = JSON.parse(body) as FreehireSearchResponse;
	} catch {
		throw new Error('Freehire returned invalid JSON.');
	}

	// Freehire silently drops unknown filters, which would turn this into a whole-catalogue crawl.
	const { ignored_params: ignoredParams, ignored_values: ignoredValues } = payload.meta ?? {};
	if (ignoredParams || ignoredValues) {
		throw new Error(`Freehire ignored part of the query: ${JSON.stringify({ ignoredParams, ignoredValues })}`);
	}

	const total = Number(payload.meta?.total);
	if (!Array.isArray(payload.data) || !Number.isInteger(total) || total < 0) {
		throw new Error('Freehire search response was invalid.');
	}
	return { jobs: payload.data as FreehireJob[], total };
}

export const FREEHIRE_JOB_URL = 'https://freehire.me/api/v1/jobs/';

export async function fetchFreehireJob(slug: string, fetchOptions: PoliteFetchOptions = {}): Promise<FreehireJob | null> {
	let body: string;
	try {
		body = await politeFetch(`${FREEHIRE_JOB_URL}${encodeURIComponent(slug)}`, { ...fetchOptions, headers: { Accept: 'application/json' } });
	} catch (error) {
		if (error instanceof Error && error.message.startsWith('HTTP 404 ')) return null;
		throw error;
	}
	const job = (JSON.parse(body) as { data?: unknown }).data;
	if (!job || typeof job !== 'object') throw new Error(`Freehire returned no job for ${slug}.`);
	return job as FreehireJob;
}

// Runs each query in turn, de-duplicating by public_slug; maxResults caps the hits kept from each query, not the whole run.
// A hit whose title names no student role is left out and is not counted in `skipped`: Freehire matches quoted words
// loosely, so the queries also return "Internship Program Manager" and "Early to Mid Career" roles.
export async function extractFreehire(options: {
	postedWithinDays: number;
	maxResults?: number;
	fetchOptions?: PoliteFetchOptions;
	onInvalidJob?: (job: unknown, kind: FreehireKind) => void;
}): Promise<{ records: FreehireRecord[]; skipped: number }> {
	const maxResults = options.maxResults ?? Number.POSITIVE_INFINITY;
	const records = new Map<string, FreehireRecord>();
	let skipped = 0;

	for (const kind of Object.keys(FREEHIRE_QUERIES) as FreehireKind[]) {
		let taken = 0;
		for (let offset = 0; offset < MAX_DEPTH && taken < maxResults; offset += PAGE_SIZE) {
			const page = await fetchFreehirePage(FREEHIRE_QUERIES[kind], offset, PAGE_SIZE, options.postedWithinDays, options.fetchOptions);
			for (const job of page.jobs) {
				if (taken >= maxResults) break;
				const slug = job && typeof job.public_slug === 'string' ? job.public_slug.trim() : '';
				if (!slug) {
					skipped += 1;
					options.onInvalidJob?.(job, kind);
					continue;
				}
				// The title names the category, not the query: "New Grad - Engineering (internship)" comes from the new-grad query.
				const role = studentRole(job.title);
				if (records.has(slug) || !role) continue;
				records.set(slug, { kind: role, job });
				taken += 1;
			}
			if (page.jobs.length < PAGE_SIZE || offset + PAGE_SIZE >= page.total) break;
		}
	}

	return { records: [...records.values()], skipped };
}
