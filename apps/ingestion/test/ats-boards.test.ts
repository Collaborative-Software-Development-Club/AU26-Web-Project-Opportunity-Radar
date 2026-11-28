import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
	ATS_BOARDS, atsBoardUrl, extractAtsBoards, studentKind, type AtsBoard, type AtsPosting,
} from '../src/sources/ats-boards';
import { resetPoliteFetchState } from '../src/sources/politeFetch';

// Real responses cut to four postings each, with long strings trimmed: Stripe on Greenhouse, Palantir on Lever, Skydio on Ashby.
const body = (name: string) => readFileSync(new URL(`./fixtures/ats-${name}.json`, import.meta.url), 'utf8');
const stripe: AtsBoard = { employer: 'Stripe', ats: 'greenhouse', token: 'stripe' };
const palantir: AtsBoard = { employer: 'Palantir', ats: 'lever', token: 'palantir' };
const skydio: AtsBoard = { employer: 'Skydio', ats: 'ashby', token: 'skydio' };
const BODIES = new Map([
	[atsBoardUrl(stripe), body('greenhouse-stripe')],
	[atsBoardUrl(palantir), body('lever-palantir')],
	[atsBoardUrl(skydio), body('ashby-skydio')],
]);
const ashby = (JSON.parse(body('ashby-skydio')) as { jobs: AtsPosting[] }).jobs;

// Answers each URL with its status and body, recording every request.
function fakeApi(responses: Map<string, string | number>) {
	const requested: string[] = [];
	const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
		requested.push(String(input));
		assert.equal(new Headers(init?.headers).get('accept'), 'application/json');
		const response = responses.get(String(input)) ?? 404;
		return typeof response === 'number' ? new Response('', { status: response }) : new Response(response);
	}) as typeof fetch;
	resetPoliteFetchState();
	return { requested, fetchOptions: { fetchImpl, sleepImpl: async () => {} } };
}

test('the board list names each board once, with an employer, a known ATS and a token', () => {
	const keys = ATS_BOARDS.map(board => `${board.ats}:${board.token.toLowerCase()}`);
	assert.equal(new Set(keys).size, keys.length);
	for (const board of ATS_BOARDS) {
		assert.deepEqual(Object.keys(board), ['employer', 'ats', 'token']);
		assert.ok(['greenhouse', 'lever', 'ashby'].includes(board.ats), board.ats);
		assert.ok(board.employer.trim() && board.token.trim() && board.token === board.token.trim(), JSON.stringify(board));
	}
	for (const ats of ['greenhouse', 'lever', 'ashby']) assert.ok(ATS_BOARDS.some(board => board.ats === ats), ats);
});

test('builds one API URL per board and encodes the token', () => {
	assert.equal(atsBoardUrl(stripe), 'https://boards-api.greenhouse.io/v1/boards/stripe/jobs?content=true');
	assert.equal(atsBoardUrl(palantir), 'https://api.lever.co/v0/postings/palantir?mode=json');
	assert.equal(atsBoardUrl(skydio), 'https://api.ashbyhq.com/posting-api/job-board/skydio?includeCompensation=true');
	assert.equal(atsBoardUrl({ employer: 'Two Words', ats: 'ashby', token: 'two words' }),
		'https://api.ashbyhq.com/posting-api/job-board/two%20words?includeCompensation=true');
});

test('reads a student role from whole words in the title, and never from "Internal" or "International"', () => {
	const kind = (title: string) => studentKind(stripe, { title });
	for (const title of [
		'Software Engineer, Intern', 'Data Science Internship', 'Summer 2027 Interns', 'INTERN - Finance', 'Product Design Intern (Summer 2027)',
		'Mechanical Engineering Co-op', 'Electrical Engineering - 2027 January Co-Op', 'Software Coop',
		// Both signals: the internship wins.
		'Early Career Software Engineer Intern',
	]) assert.equal(kind(title), 'internship', title);
	for (const title of [
		'Software Engineer, New Grad', 'Software Development Engineer - New Graduate', 'Software Engineer, University Grad',
		'University Graduate, Hardware', 'Analyst (Recent Graduates)', 'College Grad 2027 - Sales', 'Software Engineer, Early Career (AI)',
		'Early-Career Researcher', '2027 Early Careers Programme',
	]) assert.equal(kind(title), 'new-grad', title);
	for (const title of [
		'Internal Tools Engineer', 'International Sales', 'Backend Engineer, Internationalisation', 'Head of Americas Internal Audit',
		'Internist', 'University Recruiter', 'Key Account Director, Campus', 'Graduate Program Manager', 'Senior Software Engineer',
		'Cooperative Programs Lead', 'Renewable Energy Analyst',
	]) assert.equal(kind(title), null, title);
	assert.equal(studentKind(stripe, {}), null);
});

test('takes Lever commitment and Ashby employmentType as the internship signal', () => {
	const leverKind = (commitment: unknown, text = 'Associate Consultant') => studentKind(palantir, { text, categories: { commitment } });
	assert.equal(leverKind('Internship'), 'internship');
	assert.equal(leverKind('Intern'), 'internship');
	assert.equal(leverKind('Internship/Co-op'), 'internship');
	assert.equal(leverKind('Full-time'), null);
	assert.equal(leverKind('Full-time', 'Software Engineer, New Grad'), 'new-grad');
	assert.equal(studentKind(palantir, { text: 'Software Engineer, Internship' }), 'internship');
	// Lever's title key is `text`, so a `title` key is not read.
	assert.equal(studentKind(palantir, { title: 'Software Engineer, Internship' }), null);

	assert.equal(studentKind(skydio, { title: 'Flight Test Engineer', employmentType: 'Intern' }), 'internship');
	assert.equal(studentKind(skydio, { title: 'Flight Test Engineer', employmentType: 'FullTime' }), null);
});

test('sends one request per board and keeps only the student roles', async () => {
	const api = fakeApi(BODIES);
	const { records, read, failedBoards } = await extractAtsBoards({ boards: [stripe, palantir, skydio], fetchOptions: api.fetchOptions });

	assert.deepEqual(api.requested, [atsBoardUrl(stripe), atsBoardUrl(palantir), atsBoardUrl(skydio)]);
	assert.equal(read, 12);
	assert.equal(failedBoards, 0);
	assert.deepEqual(records.map(record => [record.board.token, record.kind, record.posting.title ?? record.posting.text]), [
		['stripe', 'internship', 'Data Analyst, Intern'],
		['stripe', 'new-grad', 'Operations Associate, New Grad (Mexico)'],
		['stripe', 'internship', 'Software Engineer, Intern (Summer)'],
		['palantir', 'internship', 'Software Engineer, Internship'],
		['palantir', 'new-grad', 'Forward Deployed Software Engineer, New Grad - UK Government'],
		// The title names no internship; the Lever commitment does.
		['palantir', 'internship', 'Meritocracy Fellowship'],
		['skydio', 'internship', 'Software Engineer Intern - Summer 2027'],
		['skydio', 'new-grad', 'Product Design Engineer (Early Career)'],
		// Ashby files this one as FullTime; the title says Intern.
		['skydio', 'internship', 'Manufacturing Intern - Summer 2027'],
	]);
});

test('counts a board that cannot be read and goes on, with one retry at most', async () => {
	const failed: string[] = [];
	const gone: AtsBoard = { employer: 'Gone', ats: 'greenhouse', token: 'gone' };
	const broken: AtsBoard = { employer: 'Broken', ats: 'lever', token: 'broken' };
	const odd: AtsBoard = { employer: 'Odd', ats: 'ashby', token: 'odd' };
	const api = fakeApi(new Map<string, string | number>([
		...BODIES, [atsBoardUrl(gone), 404], [atsBoardUrl(broken), 503], [atsBoardUrl(odd), '{"jobs":null}'],
	]));
	const { records, failedBoards } = await extractAtsBoards({
		boards: [gone, broken, odd, skydio],
		fetchOptions: api.fetchOptions,
		onBoardFailed: (board, error) => failed.push(`${board.token}: ${(error as Error).message}`),
	});

	assert.equal(failedBoards, 3);
	assert.equal(records.length, 3);
	// 404 is not retried; 503 is retried once.
	assert.deepEqual(api.requested, [atsBoardUrl(gone), atsBoardUrl(broken), atsBoardUrl(broken), atsBoardUrl(odd), atsBoardUrl(skydio)]);
	assert.match(failed[0]!, /^gone: HTTP 404/);
	assert.match(failed[1]!, /^broken: Giving up .* after 2 attempts/);
	assert.match(failed[2]!, /^odd: The ashby board odd returned no list of postings/);
});

test('stops at maxResults without requesting further boards, and skips unlisted Ashby postings', async () => {
	const api = fakeApi(BODIES);
	const capped = await extractAtsBoards({ boards: [stripe, palantir, skydio], maxResults: 4, fetchOptions: api.fetchOptions });
	assert.equal(capped.records.length, 4);
	assert.deepEqual(api.requested, [atsBoardUrl(stripe), atsBoardUrl(palantir)]);

	const unlisted = JSON.stringify({ jobs: [{ ...ashby[0], isListed: false }, ashby[1]] });
	const hidden = await extractAtsBoards({ boards: [skydio], fetchOptions: fakeApi(new Map([[atsBoardUrl(skydio), unlisted]])).fetchOptions });
	assert.deepEqual(hidden.records.map(record => record.posting.title), ['Product Design Engineer (Early Career)']);
});
