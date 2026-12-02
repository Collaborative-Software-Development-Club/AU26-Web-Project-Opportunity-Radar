import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { dedupeKey } from '../src/pipeline/dedupe';
import { inUnitedStates, normalizeAtsPosting, normalizeFreehire } from '../src/pipeline/normalize';
import type { DedupeRow } from '../src/pipeline/dedupe';
import { loadOpportunities, type OpportunityStore } from '../src/pipeline/persist';
import {
	ATS_BOARDS, atsBoardPrefix, atsBoardUrl, extractAtsBoards, studentKind, type AtsBoard, type AtsKind, type AtsPosting,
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
		'Early Career Software Engineer Intern', 'Technology Consulting Intern - Entry-Level',
	]) assert.equal(kind(title), 'internship', title);
	for (const title of [
		'Software Engineer, New Grad', 'Software Development Engineer - New Graduate', 'Software Engineer, University Grad',
		'University Graduate, Hardware', 'Analyst (Recent Graduates)', 'College Grad 2027 - Sales', 'Software Engineer, Early Career (AI)',
		'Early-Career Researcher', '2027 Early Careers Programme',
		'Associate Consultant - Entry-Level Technology Consulting', 'Entry Level Software Engineer', 'Technical Recruiter (Entry Level)',
		// "Graduate" before a role word.
		'Graduate Deep Learning Researcher - New York', 'Graduate Software Engineer', 'Graduate Analyst', 'Graduate Nurse', 'Graduate Programmer',
	]) assert.equal(kind(title), 'new-grad', title);
	for (const title of [
		'Internal Tools Engineer', 'International Sales', 'Backend Engineer, Internationalisation', 'Head of Americas Internal Audit',
		'Internist', 'Key Account Director, Campus', 'Graduate Program Manager', 'Senior Software Engineer',
		'Cooperative Programs Lead', 'Renewable Energy Analyst', 'Junior Payroll Specialist', 'Early-Mid Career Electrical Engineer',
		'Rotorcraft Flight Dynamics Engineer (Early to Mid Career)',
		// "Graduate" in a job about graduates, as a school or a kind of student, and with no role word after it.
		'Graduate Recruiter', 'Graduate Admissions Coordinator', 'Graduate School Advisor', 'Graduate School Data Analyst',
		'Graduate Student Researcher', 'Graduate Program Analyst', 'Graduate Research Assistant', 'Post-Graduate Researcher',
		'Undergraduate Research Analyst', 'Software Engineer, Graduate',
	]) assert.equal(kind(title), null, title);
	assert.equal(studentKind(stripe, {}), null);
});

test('drops a staff job that only names students, and keeps the role when the student word is the role itself', () => {
	const kind = (title: string) => studentKind(stripe, { title });
	for (const title of [
		'Program Manager, Intern Experience', 'Head of Early Career Recruiting', 'Internship Program Manager', 'University Recruiter',
		'Campus Recruiting Coordinator', 'Internship Coordinator', 'Early Career Recruiter', 'Early Career Talent Advisor (Campus/University Recruiter)',
		'Early Careers Programme Lead', 'New Grad Recruiter', 'Co-op Program Coordinator',
	]) assert.equal(kind(title), null, title);
	for (const title of [
		// The intern word ends the role, whatever stands before it.
		'Recruiting Intern', 'University Recruiting Intern', 'MBA Program Manager Intern [Summer 2027]', 'Technical Program Management Intern',
		'User Experience Research Intern', 'Early Career Recruiting Intern', 'Winter 2027 Technical Program Management Co-op',
		// A programme is not a staff job, and a dash or a comma starts the team.
		'Summer Internship Program - Software Engineering', 'Internship - Brand Experience and Community Outreach',
	]) assert.equal(kind(title), 'internship', title);
	for (const title of [
		'Capital Markets Specialist I (2027 Early Career Program)', '2027 Early Career Technical Program Manager', 'NEW GRAD - Recruiting Coordinator',
		'Technical Recruiter - New Grad', 'Recent Graduate – Recruiter', 'Early Career Software Engineer, Developer Experience',
		'Entry Level Recruiter', 'Entry-Level Talent Acquisition Coordinator',
		// A level next to the new-grad word is still an entry role.
		'Software Engineer II New College Grad- Master\'s (Chandler, AZ)', 'Engineer II, Software - Perception (SD/DC/Bos) - New Grad - 6139',
		'[2027] Senior Machine Learning Engineer - PhD Early Career', 'Staff Nurse I/New Grad, Emergency Services', 'Product Manager: New Grad Accelerator',
	]) assert.equal(kind(title), 'new-grad', title);
	// The employer's own label still counts.
	assert.equal(studentKind(palantir, { text: 'Campus Recruiting Coordinator', categories: { commitment: 'Internship' } }), 'internship');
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

const greenhouse = (JSON.parse(body('greenhouse-stripe')) as { jobs: AtsPosting[] }).jobs;
const lever = JSON.parse(body('lever-palantir')) as AtsPosting[];
const NOW = new Date('2026-11-28T00:00:00Z');
const normalize = (board: AtsBoard, posting: AtsPosting, kind: AtsKind = 'internship') => normalizeAtsPosting({ board, kind, posting }, NOW);

test('normalizes a Greenhouse posting: escaped HTML to text, offices as the location fallback', () => {
	const opportunity = normalize(stripe, greenhouse[0]!);

	assert.equal(opportunity.title, 'Data Analyst, Intern');
	assert.equal(opportunity.externalId, 'greenhouse:stripe:8194291');
	assert.equal(opportunity.slug, 'ats-boards-greenhouse-stripe-8194291');
	assert.equal(opportunity.applicationUrl, 'https://stripe.com/jobs/search?gh_jid=8194291');
	assert.equal(opportunity.sourceUrl, opportunity.applicationUrl);
	assert.equal(opportunity.sourceName, 'ats-boards');
	assert.equal(opportunity.sourceType, 'api');
	assert.equal(opportunity.status, 'active');
	assert.equal(opportunity.postedAt?.toISOString(), '2026-10-01T15:05:29.000Z');
	assert.equal(opportunity.applicationDeadline, null);
	assert.deepEqual(opportunity.category, { slug: 'internship', name: 'Internship' });
	assert.deepEqual(opportunity.organization, { name: 'Stripe', slug: 'stripe' });
	assert.equal(opportunity.summary, null);
	assert.equal(opportunity.fields, undefined);
	assert.equal(opportunity.compensation, null);
	assert.equal(opportunity.compensationText, null);
	assert.equal(opportunity.workMode, null);
	// `content` arrives as "&lt;h2&gt;Who we are&lt;/h2&gt;…": headings and paragraphs end up on their own lines.
	assert.ok(opportunity.description?.startsWith('Who we are\nAbout Stripe\nStripe is a technology company'));
	assert.doesNotMatch(opportunity.description ?? '', /<[a-z/]|&lt;|&amp;/i);
	assert.ok((opportunity.description ?? '').length <= 1001);
	// "New York, Seattle, South San Francisco HQ" is a list, so the offices give the places.
	assert.deepEqual(opportunity.locations?.map(place => [place.city, place.stateRegion, place.countryCode]), [
		['New York', 'New York', 'US'], ['Seattle', 'Washington', 'US'], ['San Francisco', 'California', 'US'],
	]);

	// "Mexico City, Mexico" reads on its own.
	assert.deepEqual(normalize(stripe, greenhouse[1]!, 'new-grad').locations,
		[{ city: 'Mexico City', stateRegion: null, country: 'Mexico', countryCode: 'MX' }]);
	assert.deepEqual(normalize(stripe, greenhouse[1]!, 'new-grad').category, { slug: 'new-grad', name: 'New Grad' });
	// A list of cities gives no place, and its office has only the name "US".
	assert.deepEqual(normalize(stripe, greenhouse[2]!).locations, [{ city: null, stateRegion: null, country: 'United States', countryCode: 'US' }]);
});

test('uses the Greenhouse company name, deadline and remote location when the posting has them', () => {
	const posting = {
		...greenhouse[0]!,
		company_name: 'Stripe, Inc.',
		location: { name: 'Remote US' },
		application_deadline: '2027-01-15T20:00:00Z',
		content: '&lt;p&gt;Apply by December 31, 2026.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Pursuing a Bachelor&amp;#39;s or Master&amp;#39;s degree&lt;/li&gt;&lt;li&gt;R&amp;amp;D experience&lt;/li&gt;&lt;/ul&gt;',
	};
	const opportunity = normalize(stripe, posting);
	assert.deepEqual(opportunity.organization, { name: 'Stripe, Inc.', slug: 'stripe-inc' });
	assert.equal(opportunity.workMode, 'remote');
	assert.deepEqual(opportunity.locations, [{ city: null, stateRegion: null, country: 'United States', countryCode: 'US' }]);
	// The stated deadline wins over the one in the text.
	assert.equal(opportunity.applicationDeadline?.toISOString(), '2027-01-15T20:00:00.000Z');
	assert.equal(opportunity.description, "Apply by December 31, 2026.\nPursuing a Bachelor's or Master's degree\nR&D experience");
	assert.deepEqual(opportunity.educationLevels, ['Bachelor', 'Master']);

	// Without a name from the API, the board list gives the employer.
	assert.deepEqual(normalize(stripe, { ...posting, company_name: ' ' }).organization, { name: 'Stripe', slug: 'stripe' });
	assert.equal(normalize(stripe, { ...posting, application_deadline: '2026-11-01T00:00:00Z' }).status, 'expired');
});

test('normalizes a Lever posting: board employer, hosted URL, epoch date, work mode and requirement lists', () => {
	const opportunity = normalize(palantir, lever[0]!);

	assert.equal(opportunity.title, 'Software Engineer, Internship');
	assert.equal(opportunity.externalId, 'lever:palantir:7d69cf8a-06fd-4f05-bd84-27149db29c4d');
	assert.equal(opportunity.slug, 'ats-boards-lever-palantir-7d69cf8a-06fd-4f05-bd84-27149db29c4d');
	assert.equal(opportunity.applicationUrl, 'https://jobs.lever.co/palantir/7d69cf8a-06fd-4f05-bd84-27149db29c4d');
	assert.equal(opportunity.sourceUrl, opportunity.applicationUrl);
	// Lever names no employer.
	assert.deepEqual(opportunity.organization, { name: 'Palantir', slug: 'palantir' });
	assert.equal(opportunity.postedAt?.toISOString(), '2022-06-30T21:19:00.945Z');
	assert.equal(opportunity.workMode, 'onsite');
	assert.deepEqual(opportunity.locations, [{ city: 'New York', stateRegion: 'New York', country: 'United States', countryCode: 'US' }]);
	assert.ok(opportunity.description?.startsWith('A World-Changing Company'));
	assert.equal(opportunity.compensation, null);

	const newGrad = normalize(palantir, lever[1]!, 'new-grad');
	assert.equal(newGrad.workMode, 'hybrid');
	assert.deepEqual(newGrad.locations, [{ city: 'London', stateRegion: null, country: 'United Kingdom', countryCode: 'GB' }]);
	// The degree stands in a requirement list, apart from the description.
	assert.deepEqual(normalize(palantir, lever[2]!).educationLevels, ['High School', 'Bachelor']);
	assert.deepEqual(normalize(palantir, { ...lever[0]!, lists: [{ text: 'What We Require', content: '<li>Pursuing a PhD in Physics</li>' }] }).educationLevels, ['PhD']);
});

test('maps Lever pay, locations and a deadline in the text', () => {
	const posting = lever[0]!;
	const pay = (salaryRange: unknown) => normalize(palantir, { ...posting, salaryRange });
	const hourly = pay({ min: 47, max: 47, currency: 'USD', interval: 'per-hour-wage' });
	assert.deepEqual(hourly.compensation, { compensationType: 'pay', isPaid: true, minAmount: '47.00', maxAmount: '47.00', currency: 'USD', period: 'hour' });
	assert.equal(hourly.compensationText, '$47/hour');
	assert.equal(pay({ min: 123000, max: 168000, currency: 'USD', interval: 'per-year-salary' }).compensationText, '$123,000–$168,000/year');
	// An interval with no stored period, and a range that is the wrong way round.
	assert.equal(pay({ min: 3000, max: 4000, currency: 'USD', interval: 'bi-week-salary' }).compensation, null);
	assert.equal(pay({ min: 50, max: 40, currency: 'USD', interval: 'per-hour-wage' }).compensation, null);

	const places = (allLocations: string[], country: unknown = 'US') =>
		normalize(palantir, { ...posting, country, categories: { commitment: 'Internship', location: allLocations[0], allLocations } })
			.locations?.map(place => [place.city, place.stateRegion, place.countryCode]);
	assert.deepEqual(places(['Washington, D.C.', 'Los Angeles, California', 'Palo Alto, CA']),
		[['Washington', 'District of Columbia', 'US'], ['Los Angeles', 'California', 'US'], ['Palo Alto', 'California', 'US']]);
	// A US state wins over the country of the same name or code.
	assert.deepEqual(places(['Atlanta, Georgia', 'Gary, IN']), [['Atlanta', 'Georgia', 'US'], ['Gary', 'Indiana', 'US']]);
	// `country` covers the primary location only: "Tokyo" is in Japan, and the bare "Seoul" after it is dropped.
	assert.deepEqual(places(['Tokyo', 'Seoul', 'Seoul, South Korea', 'Banbury, UK'], 'JP'), [['Tokyo', null, 'JP'], ['Seoul', null, 'KR'], ['Banbury', null, 'GB']]);
	// A place written another way keeps the known country only, and the same place is listed once.
	assert.deepEqual(places(['China - Shanghai', 'China'], 'CN'), [[null, null, 'CN']]);
	assert.deepEqual(places(['N/A'], null), []);
	assert.equal(normalize(palantir, { ...posting, workplaceType: 'on-site' }).workMode, 'onsite');
	assert.equal(normalize(palantir, { ...posting, workplaceType: 'unspecified' }).workMode, null);

	const deadline = (descriptionPlain: string, createdAt: number) =>
		normalize(palantir, { ...posting, descriptionPlain, createdAt }).applicationDeadline?.toISOString() ?? null;
	assert.equal(deadline('Please apply by December 31, 2026.', Date.parse('2026-11-01T00:00:00Z')), '2026-12-31T23:59:59.999Z');
	// A posting from 2022 that is still listed: "January 15" would read as 2023, which has passed, so it is no deadline.
	assert.equal(deadline('Apply by January 15.', Date.parse('2022-06-30T00:00:00Z')), null);
	assert.equal(normalize(palantir, { ...posting, descriptionPlain: 'Apply by January 15.' }).status, 'active');
});

test('normalizes an Ashby posting: structured address, work mode and the title as an education signal', () => {
	const opportunity = normalize(skydio, ashby[0]!);

	assert.equal(opportunity.title, 'Software Engineer Intern - Summer 2027');
	assert.equal(opportunity.externalId, 'ashby:skydio:79fdda46-4ff5-42c7-b208-55f2084cdb8c');
	assert.equal(opportunity.applicationUrl, 'https://jobs.ashbyhq.com/skydio/79fdda46-4ff5-42c7-b208-55f2084cdb8c');
	assert.deepEqual(opportunity.organization, { name: 'Skydio', slug: 'skydio' });
	assert.equal(opportunity.postedAt?.toISOString(), '2026-10-13T17:51:26.463Z');
	assert.equal(opportunity.workMode, 'hybrid');
	assert.deepEqual(opportunity.locations, [{ city: 'San Mateo', stateRegion: 'California', country: 'United States', countryCode: 'US' }]);
	assert.ok(opportunity.description?.startsWith('Skydio is the leading US drone company'));
	assert.equal(opportunity.compensation, null);
	assert.equal(opportunity.compensationText, null);
	assert.equal(normalize(skydio, ashby[2]!).workMode, 'onsite');

	assert.deepEqual(normalize(skydio, { ...ashby[0]!, title: 'PhD Autonomy Engineer Intern', descriptionPlain: 'Build drones.' }).educationLevels, ['PhD']);
});

test('maps Ashby secondary locations, short state names and pay', () => {
	const posting = ashby[0]!;
	const address = (addressLocality?: string, addressRegion?: string, addressCountry?: string) => ({ postalAddress: { addressLocality, addressRegion, addressCountry } });
	const places = normalize(skydio, {
		...posting,
		address: address('San Jose', 'CA', 'United States'),
		secondaryLocations: [
			{ location: 'Austin', address: address('Austin', 'Texas', 'United States of America') },
			{ location: 'Zurich, Switzerland', address: address('Zurich', 'Zurich', 'Switzerland') },
			// The docs show a secondary address with no postalAddress level.
			{ location: 'Seattle', address: { addressLocality: 'Seattle', addressRegion: 'WA', addressCountry: 'USA' } },
			// No address: the location name is read.
			{ location: 'Boston, MA' },
			{ location: 'San Jose', address: address('San Jose', 'CA', 'United States') },
		],
	}).locations?.map(place => [place.city, place.stateRegion, place.countryCode]);
	assert.deepEqual(places, [
		['San Jose', 'California', 'US'], ['Austin', 'Texas', 'US'], ['Zurich', null, 'CH'], ['Seattle', 'Washington', 'US'], ['Boston', 'Massachusetts', 'US'],
	]);
	assert.deepEqual(normalize(skydio, { ...posting, location: 'US Remote', address: address(undefined, undefined, 'United States') }).locations,
		[{ city: null, stateRegion: null, country: 'United States', countryCode: 'US' }]);

	const pay = (compensation: unknown) => normalize(skydio, { ...posting, compensation });
	const salary = { compensationType: 'Salary', interval: '1 HOUR', currencyCode: 'USD', minValue: 35, maxValue: 75 };
	const hourly = pay({ scrapeableCompensationSalarySummary: '$35 - $75', summaryComponents: [{ compensationType: 'EquityPercentage', interval: 'NONE', minValue: 0.5, maxValue: 1.75 }, salary] });
	assert.deepEqual(hourly.compensation, { compensationType: 'pay', isPaid: true, minAmount: '35.00', maxAmount: '75.00', currency: 'USD', period: 'hour' });
	assert.equal(hourly.compensationText, '$35–$75/hour');
	assert.equal(pay({ summaryComponents: [{ ...salary, interval: '1 YEAR', minValue: 95000, maxValue: 145000 }] }).compensationText, '$95,000–$145,000/year');
	// No salary part that fits the stored shape: the employer's summary stays as text.
	const summaryOnly = pay({ scrapeableCompensationSalarySummary: '$8K - $10K', summaryComponents: [{ ...salary, interval: '2 WEEK' }] });
	assert.equal(summaryOnly.compensation, null);
	assert.equal(summaryOnly.compensationText, '$8K - $10K');
	assert.equal(normalize(skydio, { ...posting, workplaceType: null }).workMode, null);
});

test('keeps a posting only when one of its locations is in the United States', () => {
	// The fixtures: New York, London, San Mateo, Mexico City, and a list of US cities under the office "US".
	assert.equal(inUnitedStates(normalize(palantir, lever[0]!)), true);
	assert.equal(inUnitedStates(normalize(palantir, lever[1]!, 'new-grad')), false);
	assert.equal(inUnitedStates(normalize(skydio, ashby[0]!)), true);
	assert.equal(inUnitedStates(normalize(stripe, greenhouse[1]!, 'new-grad')), false);
	assert.equal(inUnitedStates(normalize(stripe, greenhouse[2]!)), true);

	// Greenhouse has only names: the location, then the offices.
	const named = (name: string, offices: { name: string; location: string | null }[] = []) =>
		inUnitedStates(normalize(stripe, { ...greenhouse[0]!, location: { name }, offices }));
	for (const name of ['Remote US', 'US-Remote', 'Remote in the US', 'Remote - USA', 'United States', 'Chicago, IL', 'Boston, MA; Toronto, ON', 'New York']) {
		assert.equal(named(name), true, name);
	}
	for (const name of [
		// Remote with no country, and no location at all.
		'Remote', '', 'N/A',
		// Another country, a city with no state or country, and a bare code that is Canada as often as California.
		'Remote Canada', 'Dublin, Ireland', 'Toronto', 'Bucharest', 'CA-Remote', 'Toronto, ON',
	]) assert.equal(named(name), false, name);
	assert.equal(named('Remote', [{ name: 'Remote - USA', location: null }]), true);
	assert.equal(named('Remote', [{ name: 'Costa Mesa, CA (OC-00)', location: 'Costa Mesa, California, United States' }]), true);
	assert.equal(named('London', [{ name: 'Remote UK', location: null }]), false);
	assert.equal(named('Dublin', [{ name: 'Ireland Locations', location: null }]), false);

	// Lever gives the country of the primary location, so "Remote" follows it.
	const lever1 = (location: string, country: unknown, allLocations = [location]) =>
		inUnitedStates(normalize(palantir, { ...lever[0]!, country, categories: { commitment: 'Internship', location, allLocations } }));
	assert.equal(lever1('Remote', 'US'), true);
	assert.equal(lever1('Remote', 'CA'), false);
	assert.equal(lever1('Remote', null), false);
	assert.equal(lever1('Massachusetts - Boston', 'US'), true);
	assert.equal(lever1('Hungary - Budapest', 'HU'), false);
	assert.equal(lever1('London, United Kingdom', 'GB', ['London, United Kingdom', 'New York, NY']), true);

	// Ashby gives an address, and the location name is read only when there is none.
	const ashby1 = (location: string, postalAddress?: object) =>
		inUnitedStates(normalize(skydio, { ...ashby[0]!, location, address: postalAddress && { postalAddress }, secondaryLocations: [] }));
	assert.equal(ashby1('US Remote', { addressCountry: 'United States' }), true);
	assert.equal(ashby1('Remote', { addressLocality: 'San Diego', addressRegion: 'CA', addressCountry: 'United States' }), true);
	assert.equal(ashby1('Zurich, Switzerland', { addressLocality: 'Zurich', addressRegion: 'Zurich', addressCountry: 'Switzerland' }), false);
	assert.equal(ashby1('Remote'), false);
	assert.equal(ashby1('Remote US'), true);
});

test('rejects postings missing an id or a title, or with a non-http url', () => {
	assert.throws(() => normalize(stripe, { ...greenhouse[0]!, id: undefined }), /missing its id/);
	assert.throws(() => normalize(palantir, { ...lever[0]!, text: ' ' }), /lever:palantir:7d69cf8a-06fd-4f05-bd84-27149db29c4d is missing its title/);
	assert.throws(() => normalize(skydio, { ...ashby[0]!, jobUrl: 'javascript:alert(1)' }), /invalid url/);
	assert.throws(() => normalize(stripe, { ...greenhouse[0]!, absolute_url: undefined }), /invalid url/);
});

test('loadOpportunities links an ATS posting to its organization, locations, education levels and pay, and leaves fields alone', async () => {
	const calls: unknown[] = [];
	const store: OpportunityStore = {
		async ensureOrganization(organization) { calls.push(['org', organization]); return { id: 'org-1', name: organization.name }; },
		async upsert(record, _now, organizationId, key) { calls.push(['upsert', record.externalId, record.workMode, organizationId, key]); return { id: 'opp-1', inserted: true }; },
		async attachCategory(id, category) { calls.push(['category', id, category.slug]); },
		async replaceLocations(id, locations) { calls.push(['locations', id, locations.map(place => place.city)]); },
		async replaceFields() { throw new Error('ats-boards sets no fields'); },
		async replaceEducationLevels(id, levels) { calls.push(['education', id, levels]); },
		async setCompensation(id, compensation) { calls.push(['pay', id, compensation.rawText]); },
		async expireOverdue(sourceName) { calls.push(['expire', sourceName]); return 0; },
		async listActiveExternalIds() { return []; },
		async close() { return 0; },
		async listDedupeRows() { return []; },
		async applyDuplicateLinks() {},
	};
	const record = normalize(palantir, { ...lever[2]!, salaryRange: { min: 30, max: 40, currency: 'USD', interval: 'per-hour-wage' } });
	const key = dedupeKey(record);

	assert.deepEqual(await loadOpportunities('ats-boards', [record], store, NOW), { inserted: 1, updated: 0, failed: 0 });
	assert.match(key ?? '', /^[0-9a-f]{64}$/);
	assert.deepEqual(calls, [
		['org', { name: 'Palantir', slug: 'palantir' }],
		['upsert', 'lever:palantir:7fa0ceca-c30e-48de-9b27-f98469c374f3', 'onsite', 'org-1', key],
		['category', 'opp-1', 'internship'],
		['locations', 'opp-1', ['New York']],
		['education', 'opp-1', ['High School', 'Bachelor']],
		['pay', 'opp-1', '$30–$40/hour'],
		['expire', 'ats-boards'],
	]);
});

test('gives an ATS posting the dedupe key of the Freehire row for the same job', () => {
	const ats = normalize(skydio, ashby[0]!);
	const freehire = normalizeFreehire({
		kind: 'internship',
		job: {
			public_slug: 'abc123', title: 'Software Engineer Intern – Summer 2027', url: 'https://jobs.ashbyhq.com/skydio/79fdda46-4ff5-42c7-b208-55f2084cdb8c',
			company: 'Skydio, Inc.', cities: ['San Mateo'], countries: ['us'], location: 'San Mateo, CA USA',
		},
	});
	assert.equal(dedupeKey(ats), dedupeKey(freehire));
	assert.notEqual(dedupeKey(ats), dedupeKey({ ...freehire, organization: { name: 'Skydio Robotics' } }));
});

type StoredRow = DedupeRow & { sourceName: string; externalId: string };

// Mirrors the database store for the columns that the closing step and the dedupe read.
function fakeStore() {
	const rows = new Map<string, StoredRow>();
	const store: OpportunityStore = {
		async ensureOrganization({ name, slug }) { return { id: slug, name }; },
		// Like the database: an upsert writes the status of the record and keeps first_seen_at and the link.
		async upsert(record, now, _organizationId, key) {
			const id = `${record.sourceName}/${record.externalId}`;
			const existing = rows.get(id);
			rows.set(id, {
				id, sourceName: record.sourceName!, externalId: record.externalId, title: record.title, dedupeKey: key,
				applicationUrl: record.applicationUrl, status: record.status, firstSeenAt: existing?.firstSeenAt ?? now,
				duplicateOfId: existing?.duplicateOfId ?? null, dedupeExempt: false,
			});
			return { id, inserted: !existing };
		},
		async attachCategory() {},
		async replaceLocations() {},
		async replaceFields() {},
		async replaceEducationLevels() {},
		async setCompensation() {},
		async expireOverdue() { return 0; },
		async listActiveExternalIds(sourceName) {
			return [...rows.values()].filter(row => row.sourceName === sourceName && row.status === 'active').map(row => row.externalId);
		},
		async close(sourceName, externalIds) {
			const closing = [...rows.values()]
				.filter(row => row.sourceName === sourceName && row.status === 'active' && externalIds.includes(row.externalId));
			for (const row of closing) row.status = 'closed';
			return closing.length;
		},
		async listDedupeRows() { return [...rows.values()]; },
		async applyDuplicateLinks(changes) {
			for (const { id, duplicateOfId } of changes) rows.get(id)!.duplicateOfId = duplicateOfId;
		},
	};
	const statuses = () => Object.fromEntries([...rows.values()].map(row => [row.id, row.status]));
	return { rows, store, statuses };
}

// One run as index.ts wires it: read the boards, keep the roles in the United States, load them and close what left.
async function run(store: OpportunityStore, responses: Map<string, string | number>, boards: AtsBoard[], maxResults?: number, now = NOW) {
	const extraction = await extractAtsBoards({ boards, maxResults, fetchOptions: fakeApi(responses).fetchOptions });
	const records = extraction.records.map(record => normalizeAtsPosting(record, now)).filter(inUnitedStates);
	return loadOpportunities('ats-boards', records, store, now, undefined, extraction.completeBoards.map(atsBoardPrefix));
}

const SKYDIO_INTERN = 'ats-boards/ashby:skydio:79fdda46-4ff5-42c7-b208-55f2084cdb8c';
const ALL_ACTIVE = {
	'ats-boards/greenhouse:stripe:8194291': 'active',
	'ats-boards/greenhouse:stripe:8128745': 'active',
	'ats-boards/lever:palantir:7d69cf8a-06fd-4f05-bd84-27149db29c4d': 'active',
	'ats-boards/lever:palantir:7fa0ceca-c30e-48de-9b27-f98469c374f3': 'active',
	[SKYDIO_INTERN]: 'active',
	'ats-boards/ashby:skydio:ba62805c-ebe7-4b99-85af-f58c807b4dd1': 'active',
	'ats-boards/ashby:skydio:8f4f62b0-a2ea-498d-b78f-6f661b724a3c': 'active',
};
const ALL_BOARDS = [stripe, palantir, skydio];
// The Skydio board without its first posting, the Software Engineer Intern.
const skydioWithout = (...left: number[]) => JSON.stringify({ jobs: ashby.filter((_job, index) => !left.includes(index)) });
const withSkydio = (skydioBody: string | number) => new Map<string, string | number>([...BODIES, [atsBoardUrl(skydio), skydioBody]]);

test('closes a row whose posting left its board, and opens it again when the posting is listed again', async () => {
	const { rows, store, statuses } = fakeStore();
	const later = new Date('2026-12-05T00:00:00Z');

	assert.deepEqual(await run(store, BODIES, ALL_BOARDS), { inserted: 7, updated: 0, failed: 0, closed: 0 });
	assert.deepEqual(statuses(), ALL_ACTIVE);

	assert.deepEqual(await run(store, withSkydio(skydioWithout(0)), ALL_BOARDS), { inserted: 0, updated: 6, failed: 0, closed: 1 });
	assert.deepEqual(statuses(), { ...ALL_ACTIVE, [SKYDIO_INTERN]: 'closed' });

	assert.deepEqual(await run(store, BODIES, ALL_BOARDS, undefined, later), { inserted: 0, updated: 7, failed: 0, closed: 0 });
	assert.deepEqual(statuses(), ALL_ACTIVE);
	assert.equal(rows.get(SKYDIO_INTERN)!.firstSeenAt, NOW);
});

test('closes nothing on a board that failed, that returned no postings or that the run did not read to the end', async () => {
	const { store, statuses } = fakeStore();
	await run(store, BODIES, ALL_BOARDS);

	const failedOrEmpty = new Map<string, string | number>([
		[atsBoardUrl(stripe), 503], [atsBoardUrl(palantir), '[]'], [atsBoardUrl(skydio), '{"jobs":[]}'],
	]);
	assert.deepEqual(await run(store, failedOrEmpty, ALL_BOARDS), { inserted: 0, updated: 0, failed: 0, closed: 0 });
	assert.deepEqual(statuses(), ALL_ACTIVE);

	// The cap stops the run inside the Skydio board, so the missing posting is no proof that it left.
	assert.deepEqual(await run(store, withSkydio(skydioWithout(0)), [skydio], 1), { inserted: 0, updated: 1, failed: 0, closed: 0 });
	assert.deepEqual(statuses(), ALL_ACTIVE);

	// The cap is reached on the last posting of the Stripe board, so that board was read to the end. Palantir and Skydio
	// were not requested.
	const stripeWithout = JSON.stringify({ jobs: greenhouse.slice(1, 3) });
	const capped = new Map<string, string | number>([...withSkydio(skydioWithout(0)), [atsBoardUrl(stripe), stripeWithout]]);
	assert.deepEqual(await run(store, capped, ALL_BOARDS, 2), { inserted: 0, updated: 1, failed: 0, closed: 1 });
	assert.deepEqual(statuses(), { ...ALL_ACTIVE, 'ats-boards/greenhouse:stripe:8194291': 'closed' });
});

test('closes only rows of its own source on the boards it read', async () => {
	const { store, statuses } = fakeStore();
	await run(store, BODIES, ALL_BOARDS);
	// A row of another source with an id that reads like a Skydio posting, and a row of a board with a longer token.
	const other = (sourceName: string, externalId: string) => ({ ...normalize(skydio, ashby[0]!), sourceName, externalId });
	await loadOpportunities('freehire', [other('freehire', 'ashby:skydio:not-listed')], store, NOW);
	await loadOpportunities('ats-boards', [other('ats-boards', 'ashby:skydio:x:not-listed')], store, NOW);
	const before = { ...ALL_ACTIVE, 'freehire/ashby:skydio:not-listed': 'active', 'ats-boards/ashby:skydio:x:not-listed': 'active' };
	assert.deepEqual(statuses(), before);

	// The Stripe and Palantir rows are not in this run, and their boards were not read.
	assert.equal((await run(store, withSkydio(skydioWithout(0)), [skydio])).closed, 1);
	assert.deepEqual(statuses(), { ...before, [SKYDIO_INTERN]: 'closed' });
});

test('closes a stored row that the role check or the United States filter no longer keeps', async () => {
	const { store, statuses } = fakeStore();
	await run(store, BODIES, ALL_BOARDS);

	const changed = JSON.stringify({ jobs: [
		{ ...ashby[0]!, title: 'Software Engineer', employmentType: 'FullTime' },
		{ ...ashby[1]!, location: 'Zurich, Switzerland', address: { postalAddress: { addressLocality: 'Zurich', addressCountry: 'Switzerland' } }, secondaryLocations: [] },
		ashby[2]!,
	] });
	assert.equal((await run(store, withSkydio(changed), ALL_BOARDS)).closed, 2);
	assert.deepEqual(statuses(), {
		...ALL_ACTIVE, [SKYDIO_INTERN]: 'closed', 'ats-boards/ashby:skydio:ba62805c-ebe7-4b99-85af-f58c807b4dd1': 'closed',
	});
});

test('shows the Freehire copy of a posting once its ATS row closes', async () => {
	const { rows, store } = fakeStore();
	const freehire = normalizeFreehire({
		kind: 'internship',
		job: {
			public_slug: 'abc123', title: 'Software Engineer Intern – Summer 2027', url: 'https://jobs.ashbyhq.com/skydio/79fdda46-4ff5-42c7-b208-55f2084cdb8c',
			company: 'Skydio, Inc.', cities: ['San Mateo'], countries: ['us'], location: 'San Mateo, CA USA',
		},
	});
	const links = () => [rows.get(SKYDIO_INTERN)!.duplicateOfId, rows.get('freehire/abc123')!.duplicateOfId];

	await run(store, BODIES, [skydio]);
	await loadOpportunities('freehire', [freehire], store, new Date('2026-11-29T00:00:00Z'));
	// One posting on one board: the row seen first stays visible.
	assert.deepEqual(links(), [null, SKYDIO_INTERN]);

	await run(store, withSkydio(skydioWithout(0)), [skydio]);
	assert.equal(rows.get(SKYDIO_INTERN)!.status, 'closed');
	assert.deepEqual(links(), ['freehire/abc123', null]);
});
