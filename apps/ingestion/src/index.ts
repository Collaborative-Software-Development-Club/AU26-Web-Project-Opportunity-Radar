import { fileURLToPath } from 'node:url';
import { grantsGovKeywords, requireDatabaseUrl, usajobsCredentials } from './config/env';
import { extractGrantsGov } from './pipeline/extract';
import {
	inUnitedStates, normalizeAtsPosting, normalizeFreehire, normalizeGrantsGovOpportunity, normalizeScholarships360, normalizeDevpost, normalizeUsajobs, type NormalizedOpportunity,
} from './pipeline/normalize';
import { dedupeStoredRows, loadOpportunities, recheckFreehire, unlinkDuplicate } from './pipeline/persist';
import { ATS_BOARDS, ATS_BOARDS_SOURCE_NAME, atsBoardPrefix, extractAtsBoards } from './sources/ats-boards';
import { extractFreehire, fetchFreehireJob, FREEHIRE_SOURCE_NAME } from './sources/freehire';
import { GRANTS_GOV_SOURCE_NAME } from './sources/grants-gov';
import { Scholarships360Scraper } from './sources/static-scrapers';
import { extractUsajobs, USAJOBS_SOURCE_NAME } from './sources/usajobs';
import { DevpostScraper } from './sources/devpost-scraper';

const USAGE = 'Usage: npm run ingest -w @radar/ingestion -- grants-gov [--keywords=health,education | --no-keyword] [--rows=100] [--max-results=10]\n'
	+ '       npm run ingest -w @radar/ingestion -- scholarships360\n'
	+ '       npm run ingest -w @radar/ingestion -- freehire [--posted-within-days=7] [--max-results=N per query]\n'
	+ '       npm run ingest -w @radar/ingestion -- freehire-recheck [--apply]\n'
	+ '       npm run ingest -w @radar/ingestion -- ats-boards [--ats=greenhouse|lever|ashby] [--board=<board token>] [--max-results=N]\n'
	+ '       npm run ingest -w @radar/ingestion -- usajobs [--max-results=N per hiring path]\n'
	+ '       npm run ingest -w @radar/ingestion -- dedupe [--apply | --unlink=<opportunity id>]\n'
	+ '       npm run ingest -w @radar/ingestion -- devpost';

type GrantsGovOptions = { keywords?: string; rows: number; maxResults?: number; noKeyword: boolean };

// Adding a source is one entry here plus its line in USAGE.
const JOBS: Record<string, (args: string[]) => Promise<void>> = {
	[GRANTS_GOV_SOURCE_NAME]: runGrantsGov,
	scholarships360: runScholarships360,
	devpost: runDevpost,
	[FREEHIRE_SOURCE_NAME]: runFreehire,
	[`${FREEHIRE_SOURCE_NAME}-recheck`]: runFreehireRecheck,
	[ATS_BOARDS_SOURCE_NAME]: runAtsBoards,
	[USAJOBS_SOURCE_NAME]: runUsajobs,
	dedupe: runDedupe,
};

export async function runIngestion(argv = process.argv.slice(2)): Promise<void> {
	const [source, ...args] = argv;
	if (source === '--help' || source === '-h') return console.log(USAGE);
	// Object.hasOwn keeps names like "toString" from matching inherited properties.
	const run = source !== undefined && Object.hasOwn(JOBS, source) ? JOBS[source] : undefined;
	if (!run) throw new Error(USAGE);
	requireDatabaseUrl();
	await run(args);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	try {
		await runIngestion();
	} catch (error) {
		console.error(`Ingestion failed: ${error instanceof Error ? error.message : 'unknown error'}`);
		process.exitCode = 1;
	}
}

function parseGrantsGovArgs(args: string[]): GrantsGovOptions {
	const options: GrantsGovOptions = { rows: 100, noKeyword: false };
	for (const arg of args) {
		if (arg.startsWith('--keywords=')) options.keywords = arg.slice('--keywords='.length);
		else if (arg.startsWith('--rows=')) options.rows = Number(arg.slice('--rows='.length));
		else if (arg.startsWith('--max-results=')) options.maxResults = Number(arg.slice('--max-results='.length));
		else if (arg === '--no-keyword') options.noKeyword = true;
		else throw new Error(USAGE);
	}
	if (!Number.isInteger(options.rows) || options.rows < 1 || options.rows > 100) {
		throw new Error('--rows must be an integer between 1 and 100.');
	}
	if (options.maxResults !== undefined && (!Number.isSafeInteger(options.maxResults) || options.maxResults < 1)) {
		throw new Error('--max-results must be a positive safe integer.');
	}
	if (options.noKeyword && options.keywords !== undefined) {
		throw new Error('--no-keyword cannot be combined with --keywords.');
	}
	if (options.noKeyword && options.maxResults === undefined) {
		throw new Error('--max-results is required with --no-keyword to cap broad searches.');
	}
	return options;
}

// Normalizes each record, loads the good ones, and prints one summary line; any failure sets a non-zero exit code.
// A record that `normalize` answers with null is outside what the source loads, and is left out without a failure.
// completeBoards is read after every record is normalized, and the loader closes the stored rows that left those boards.
async function normalizeAndLoad<Raw>(
	sourceName: string,
	records: Raw[],
	normalize: (record: Raw) => NormalizedOpportunity | null,
	describe: (record: Raw) => string,
	failedBefore = 0,
	completeBoards?: Iterable<string>,
): Promise<void> {
	let failed = failedBefore;
	const normalized: NormalizedOpportunity[] = [];
	for (const record of records) {
		try {
			const opportunity = normalize(record);
			if (opportunity) normalized.push(opportunity);
		} catch (error) {
			failed += 1;
			console.error(`Skipped ${sourceName} opportunity ${describe(record)}: ${error instanceof Error ? error.message : 'normalization failed'}`);
		}
	}

	const loaded = await loadOpportunities(sourceName, normalized, undefined, new Date(), (record, error) => {
		const message = error instanceof Error ? error.message : 'database write failed';
		if (record) console.error(`Failed to load ${sourceName} opportunity ${record.externalId}: ${message}`);
		else console.error(`Failed to expire overdue rows, close rows that left their board or link duplicates after loading ${sourceName}: ${message}`);
	}, completeBoards);
	failed += loaded.failed;

	// `closed` is in the line only for a source that closes rows.
	console.log(JSON.stringify({
		source: sourceName, fetched: records.length, inserted: loaded.inserted, updated: loaded.updated, closed: loaded.closed, failed,
	}));
	if (failed) process.exitCode = 1;
}

async function runGrantsGov(args: string[]): Promise<void> {
	const options = parseGrantsGovArgs(args);
	const keywords = options.noKeyword ? [] : grantsGovKeywords(options.keywords);
	if (!options.noKeyword && !keywords.length) throw new Error('Set GRANTS_GOV_KEYWORDS or pass --keywords=keyword1,keyword2 (or use --no-keyword --max-results=N).');

	let skipped = 0;
	const extraction = await extractGrantsGov({
		keywords,
		noKeyword: options.noKeyword,
		rows: options.rows,
		maxResults: options.maxResults,
		onInvalidHit: (_hit, keyword) => {
			skipped += 1;
			console.error(`Skipped malformed Grants.gov result for keyword "${keyword}".`);
		},
	});

	await normalizeAndLoad(GRANTS_GOV_SOURCE_NAME, extraction.records, record => normalizeGrantsGovOpportunity(record),
		record => (typeof record.id === 'string' ? record.id : 'unknown'), skipped);
}

async function runScholarships360(args: string[]): Promise<void> {
	if (args.length) throw new Error(USAGE);
	const scraper = new Scholarships360Scraper();
	await normalizeAndLoad(scraper.sourceName, await scraper.fetch(), record => normalizeScholarships360(record),
		record => record.title);
}

async function runDevpost(args: string[]): Promise<void> {
	if (args.length) throw new Error(USAGE);
	const scraper = new DevpostScraper();
	await normalizeAndLoad(scraper.sourceName, await scraper.fetch(), record => normalizeDevpost(record),
		record => record.title);
}
async function runFreehire(args: string[]): Promise<void> {
	let postedWithinDays = 7;
	let maxResults: number | undefined;
	for (const arg of args) {
		if (arg.startsWith('--posted-within-days=')) postedWithinDays = Number(arg.slice('--posted-within-days='.length));
		else if (arg.startsWith('--max-results=')) maxResults = Number(arg.slice('--max-results='.length));
		else throw new Error(USAGE);
	}
	if (!Number.isInteger(postedWithinDays) || postedWithinDays < 1 || postedWithinDays > 365) {
		throw new Error('--posted-within-days must be an integer between 1 and 365.');
	}
	if (maxResults !== undefined && (!Number.isSafeInteger(maxResults) || maxResults < 1)) {
		throw new Error('--max-results must be a positive safe integer.');
	}

	const extraction = await extractFreehire({
		postedWithinDays,
		maxResults,
		onInvalidJob: (_job, kind) => console.error(`Skipped Freehire ${kind} result without a public_slug.`),
	});
	await normalizeAndLoad(FREEHIRE_SOURCE_NAME, extraction.records, record => normalizeFreehire(record),
		record => (typeof record.job.public_slug === 'string' ? record.job.public_slug : 'unknown'), extraction.skipped);
}

async function runFreehireRecheck(args: string[]): Promise<void> {
	const [arg, ...rest] = args;
	if (rest.length || (arg !== undefined && arg !== '--apply')) throw new Error(USAGE);
	console.log(JSON.stringify(await recheckFreehire(slug => fetchFreehireJob(slug), arg === '--apply'), null, 2));
}

// Reads every board in the list, or only those of one ATS or with one token, and loads the roles in the United States.
// `fetched` counts the student roles read before that filter, and `failed` counts unreadable boards too.
// `closed` counts the stored rows of the boards read completely that this run no longer loads.
async function runAtsBoards(args: string[]): Promise<void> {
	let ats: string | undefined;
	let token: string | undefined;
	let maxResults: number | undefined;
	for (const arg of args) {
		if (arg.startsWith('--ats=')) ats = arg.slice('--ats='.length);
		else if (arg.startsWith('--board=')) token = arg.slice('--board='.length);
		else if (arg.startsWith('--max-results=')) maxResults = Number(arg.slice('--max-results='.length));
		else throw new Error(USAGE);
	}
	if (maxResults !== undefined && (!Number.isSafeInteger(maxResults) || maxResults < 1)) {
		throw new Error('--max-results must be a positive safe integer.');
	}
	const boards = ATS_BOARDS.filter(board => (ats === undefined || board.ats === ats) && (token === undefined || board.token === token));
	if (!boards.length) throw new Error('No board in the list matches --ats and --board.');

	const extraction = await extractAtsBoards({
		boards,
		maxResults,
		onBoardFailed: (board, error) => console.error(`Skipped the ${board.ats} board ${board.token}: ${error instanceof Error ? error.message : 'request failed'}`),
	});
	const completeBoards = new Set(extraction.completeBoards.map(atsBoardPrefix));
	await normalizeAndLoad(ATS_BOARDS_SOURCE_NAME, extraction.records, (record) => {
		try {
			const opportunity = normalizeAtsPosting(record);
			return inUnitedStates(opportunity) ? opportunity : null;
		} catch (error) {
			// The posting is still listed and could not be read, so the run closes no row of its board.
			completeBoards.delete(atsBoardPrefix(record.board));
			throw error;
		}
	}, record => `${atsBoardPrefix(record.board)}${String(record.posting.id)}`, extraction.failedBoards, completeBoards);
}

// Reads the student and recent-graduate hiring paths and loads the postings in the United States, as ats-boards does.
async function runUsajobs(args: string[]): Promise<void> {
	let maxResults: number | undefined;
	for (const arg of args) {
		if (arg.startsWith('--max-results=')) maxResults = Number(arg.slice('--max-results='.length));
		else throw new Error(USAGE);
	}
	if (maxResults !== undefined && (!Number.isSafeInteger(maxResults) || maxResults < 1)) {
		throw new Error('--max-results must be a positive safe integer.');
	}
	const extraction = await extractUsajobs({ credentials: usajobsCredentials(), maxResults });
	await normalizeAndLoad(USAJOBS_SOURCE_NAME, extraction.records, (record) => {
		const opportunity = normalizeUsajobs(record);
		return inUnitedStates(opportunity) ? opportunity : null;
	}, record => String(record.item.MatchedObjectId ?? 'unknown'));
}

// Prints what the cleanup changes, and writes it only with --apply. --unlink makes one row visible and exempt from later runs.
async function runDedupe(args: string[]): Promise<void> {
	const [arg, ...rest] = args;
	if (rest.length) throw new Error(USAGE);
	if (arg?.startsWith('--unlink=')) {
		const id = arg.slice('--unlink='.length);
		await unlinkDuplicate(id);
		return console.log(JSON.stringify({ unlinked: id }));
	}
	if (arg !== undefined && arg !== '--apply') throw new Error(USAGE);
	console.log(JSON.stringify(await dedupeStoredRows(arg === '--apply'), null, 2));
}
