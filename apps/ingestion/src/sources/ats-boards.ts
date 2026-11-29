import boards from './ats-boards.json';
import { politeFetch, type PoliteFetchOptions } from './politeFetch';
import { studentRole, type StudentRole } from './student-role';

export const ATS_BOARDS_SOURCE_NAME = 'ats-boards';

export type AtsName = 'greenhouse' | 'lever' | 'ashby';
export type AtsBoard = { employer: string; ats: AtsName; token: string };
export type AtsKind = StudentRole;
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

// Every external id of one board starts with this: "greenhouse:stripe:".
export const atsBoardPrefix = ({ ats, token }: AtsBoard): string => `${ats}:${token}:`;

// The shared role check, with the type each ATS gives a posting: Lever's commitment is the employer's own label
// ("Internship", "Intern", "Internship/Co-op"), and Ashby's employmentType is the value "Intern".
export function studentKind({ ats }: AtsBoard, posting: AtsPosting): AtsKind | null {
	return ats === 'lever'
		? studentRole(posting.text, (posting.categories as { commitment?: unknown } | null)?.commitment)
		: studentRole(posting.title, posting.employmentType);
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
// completeBoards are the boards that answered with at least one posting and were read to the end. Only their stored rows
// may be closed, because an empty or half-read list does not show which postings are gone.
export async function extractAtsBoards(options: {
	boards: AtsBoard[];
	maxResults?: number;
	fetchOptions?: PoliteFetchOptions;
	onBoardFailed?: (board: AtsBoard, error: unknown) => void;
}): Promise<{ records: AtsRecord[]; read: number; failedBoards: number; completeBoards: AtsBoard[] }> {
	const maxResults = options.maxResults ?? Number.POSITIVE_INFINITY;
	const records: AtsRecord[] = [];
	const completeBoards: AtsBoard[] = [];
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
		let complete = postings.length > 0;
		for (const posting of postings) {
			if (records.length >= maxResults) {
				complete = false;
				break;
			}
			const kind = studentKind(board, posting);
			// Ashby marks a posting that is reachable only by direct link as unlisted.
			if (kind && posting.isListed !== false) records.push({ board, kind, posting });
		}
		if (complete) completeBoards.push(board);
	}

	return { records, read, failedBoards, completeBoards };
}
