import boards from './ats-boards.json';
import { politeFetch, type PoliteFetchOptions } from './politeFetch';

export const ATS_BOARDS_SOURCE_NAME = 'ats-boards';

export type AtsName = 'greenhouse' | 'lever' | 'ashby';
export type AtsBoard = { employer: string; ats: AtsName; token: string };
export type AtsKind = 'internship' | 'new-grad';
// One posting as its ATS returns it; normalizeAtsPosting reads the keys.
export type AtsPosting = { [key: string]: unknown };
export type AtsRecord = { board: AtsBoard; kind: AtsKind; posting: AtsPosting };

// The public job boards to read, one entry for each employer board. docs/sources.md says where the list comes from.
export const ATS_BOARDS = boards as AtsBoard[];

// Each API returns every published posting of one board in one response, so a run sends one request per board.
const BOARD_APIS: Record<AtsName, { url: (token: string) => string; postings: (payload: unknown) => unknown }> = {
	greenhouse: {
		url: token => `https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`,
		postings: payload => (payload as { jobs?: unknown } | null)?.jobs,
	},
	lever: {
		url: token => `https://api.lever.co/v0/postings/${token}?mode=json`,
		postings: payload => payload,
	},
	ashby: {
		url: token => `https://api.ashbyhq.com/posting-api/job-board/${token}?includeCompensation=true`,
		postings: payload => (payload as { jobs?: unknown } | null)?.jobs,
	},
};

export const atsBoardUrl = ({ ats, token }: AtsBoard): string => BOARD_APIS[ats].url(encodeURIComponent(token));

// A student word that only describes a staff job is no signal: "Intern Experience", "Internship Program Manager",
// "Early Career Recruiting". The same word after a dash or a comma is a team, so "New Grad - Recruiting Coordinator" stays.
// "Entry level" always names the level of the job itself, so "Entry Level Recruiter" stays too.
const STAFF_JOB = String.raw`(?!\s+(?:experience|recruit\w*|talent|coordinator|program(?:me)?s?\s+(?:manager|lead|coordinator|director)))`;
// Whole words only: "Internal Tools Engineer" and "International Sales" are not internships.
const INTERNSHIP = new RegExp(String.raw`\b(?:intern|interns|internship|internships|co-?op)\b${STAFF_JOB}`, 'i');
const NEW_GRAD = new RegExp(String.raw`(?:\b(?:new|university|college|recent)[- ]grad(?:uate)?s?|\bearly[- ]careers?)\b${STAFF_JOB}|\bentry[- ]level\b`, 'i');

// Internship is checked first, so a posting that carries both signals is filed as an internship, as in Freehire.
// A level in the title ("Engineer II - New Grad", "Senior Engineer - PhD Early Career") does not drop a posting: the samples
// show these are entry roles.
export function studentKind({ ats }: AtsBoard, posting: AtsPosting): AtsKind | null {
	const title = ats === 'lever' ? posting.text : posting.title;
	// Lever's commitment is the employer's own label ("Internship", "Intern", "Internship/Co-op"); Ashby's employmentType is the value "Intern".
	const type = ats === 'lever' ? (posting.categories as { commitment?: unknown } | null)?.commitment : posting.employmentType;
	if (typeof title !== 'string') return null;
	if (INTERNSHIP.test(title) || (typeof type === 'string' && INTERNSHIP.test(type))) return 'internship';
	return NEW_GRAD.test(title) ? 'new-grad' : null;
}

export async function fetchAtsBoard(board: AtsBoard, fetchOptions: PoliteFetchOptions = {}): Promise<AtsPosting[]> {
	// One retry at most. A large board is tens of megabytes of descriptions, so the timeout is longer than the default.
	const body = await politeFetch(atsBoardUrl(board), {
		maxAttempts: 2,
		timeoutMs: 60_000,
		...fetchOptions,
		headers: { Accept: 'application/json', ...fetchOptions.headers },
	});

	let postings: unknown;
	try {
		postings = BOARD_APIS[board.ats].postings(JSON.parse(body));
	} catch {
		throw new Error(`The ${board.ats} board ${board.token} returned invalid JSON.`);
	}
	if (!Array.isArray(postings)) throw new Error(`The ${board.ats} board ${board.token} returned no list of postings.`);
	return postings.filter((posting): posting is AtsPosting => Boolean(posting) && typeof posting === 'object');
}

// Reads the boards in turn and keeps the student roles. A board that cannot be read is counted and the run goes on.
// maxResults caps the whole run, and no further board is requested once it is reached.
export async function extractAtsBoards(options: {
	boards: AtsBoard[];
	maxResults?: number;
	fetchOptions?: PoliteFetchOptions;
	onBoardFailed?: (board: AtsBoard, error: unknown) => void;
}): Promise<{ records: AtsRecord[]; read: number; failedBoards: number }> {
	const maxResults = options.maxResults ?? Number.POSITIVE_INFINITY;
	const records: AtsRecord[] = [];
	let read = 0;
	let failedBoards = 0;

	for (const board of options.boards) {
		if (records.length >= maxResults) break;
		let postings: AtsPosting[];
		try {
			postings = await fetchAtsBoard(board, options.fetchOptions);
		} catch (error) {
			failedBoards += 1;
			options.onBoardFailed?.(board, error);
			continue;
		}
		read += postings.length;
		for (const posting of postings) {
			if (records.length >= maxResults) break;
			const kind = studentKind(board, posting);
			// Ashby marks a posting that is reachable only by direct link as unlisted.
			if (kind && posting.isListed !== false) records.push({ board, kind, posting });
		}
	}

	return { records, read, failedBoards };
}
