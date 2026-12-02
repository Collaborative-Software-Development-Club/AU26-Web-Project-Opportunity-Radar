import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkFreehireJob, educationLevelsIn, normalizeFreehire } from '../src/pipeline/normalize';
import { extractFreehire, FREEHIRE_QUERIES, type FreehireJob } from '../src/sources/freehire';
import { resetPoliteFetchState } from '../src/sources/politeFetch';

// Four real search hits (descriptions trimmed): two co-ops, then two early-career roles.
const jobs = JSON.parse(readFileSync(new URL('./fixtures/freehire-jobs.json', import.meta.url), 'utf8')) as FreehireJob[];

// Serves pages per query from `pages`, recording every requested URL.
function fakeApi(pages: Record<string, Array<{ data: unknown[]; total: number; meta?: object }>>) {
	const requested: URL[] = [];
	const fetchImpl = (async (input: string | URL | Request) => {
		const url = new URL(String(input));
		requested.push(url);
		const page = pages[url.searchParams.get('q')!]?.[Number(url.searchParams.get('offset')) / 100];
		if (!page) return Response.json({ data: [], meta: { total: 0 } });
		return Response.json({ data: page.data, meta: { total: page.total, limit: 100, offset: 0, ...page.meta } });
	}) as typeof fetch;
	resetPoliteFetchState();
	return { requested, fetchOptions: { fetchImpl, sleepImpl: async () => {} } };
}

test('runs both title searches with the US + recency filters', async () => {
	const api = fakeApi({});
	await extractFreehire({ postedWithinDays: 7, fetchOptions: api.fetchOptions });

	assert.deepEqual(api.requested.map(url => url.searchParams.get('q')), [FREEHIRE_QUERIES.internship, FREEHIRE_QUERIES['new-grad']]);
	for (const url of api.requested) {
		assert.equal(url.origin + url.pathname, 'https://freehire.me/api/v1/agent/jobs/search');
		assert.equal(url.searchParams.get('description_format'), 'text');
		assert.equal(url.searchParams.get('q_fields'), 'title');
		assert.equal(url.searchParams.get('countries'), 'us');
		assert.equal(url.searchParams.get('posted_within_days'), '7');
		assert.equal(url.searchParams.get('limit'), '100');
	}
});

test('pages until total, de-duplicates by slug, and files each hit by its title', async () => {
	const fullPage = [jobs[0], jobs[1], ...Array.from({ length: 98 }, (_, i) => ({ ...jobs[0], public_slug: `filler-${i}` }))];
	const api = fakeApi({
		[FREEHIRE_QUERIES.internship]: [{ data: fullPage, total: 101 }, { data: [jobs[2]], total: 101 }],
		[FREEHIRE_QUERIES['new-grad']]: [{ data: [jobs[2], jobs[3]], total: 2 }],
	});
	const { records, skipped } = await extractFreehire({ postedWithinDays: 7, fetchOptions: api.fetchOptions });

	assert.equal(skipped, 0);
	assert.deepEqual(api.requested.map(url => url.searchParams.get('offset')), ['0', '100', '0']);
	assert.equal(records.length, 102);
	assert.deepEqual(records.filter(r => !String(r.job.public_slug).startsWith('filler-')).map(r => [r.job.public_slug, r.kind]), [
		[jobs[0]!.public_slug, 'internship'],
		[jobs[1]!.public_slug, 'internship'],
		// "Early-Career Geotechnical Engineer - 2027 Graduate": the internship query returned it first, and the title says new grad.
		[jobs[2]!.public_slug, 'new-grad'],
		[jobs[3]!.public_slug, 'new-grad'],
	]);
});

test('keeps a hit only when its title names a student role, without counting a dropped hit as skipped', async () => {
	const hits = (titles: string[]) => titles.map(title => ({ ...jobs[0], public_slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'), title }));
	const api = fakeApi({
		[FREEHIRE_QUERIES.internship]: [{
			data: hits(['Internship Program Manager', 'Software Engineering Intern', 'Internship Coordinator', 'Mechanical Engineering Co-op']),
			total: 4,
		}],
		[FREEHIRE_QUERIES['new-grad']]: [{
			data: hits([
				'Early Career Recruiter', 'Software Engineer, New Grad', 'New Grad - Engineering (internship)', 'Graduate Deep Learning Researcher - New York',
				'Early-Mid Career R&D S&E, Electrical Engineer', 'Rotorcraft Flight Dynamics Engineer (Early to Mid Career)', 'Graduate Program Manager - New York',
				'Graduate School Advisor, New York University', 'Entry Level Analyst - Recent Graduates', 'Early Career Talent Advisor (Campus/University Recruiter)',
			]),
			total: 10,
		}],
	});
	const { records, skipped } = await extractFreehire({ postedWithinDays: 7, fetchOptions: api.fetchOptions });

	assert.equal(skipped, 0);
	assert.deepEqual(records.map(r => [r.job.title, r.kind]), [
		['Software Engineering Intern', 'internship'],
		['Mechanical Engineering Co-op', 'internship'],
		['Software Engineer, New Grad', 'new-grad'],
		// The new-grad query found it, and the title says internship.
		['New Grad - Engineering (internship)', 'internship'],
		['Graduate Deep Learning Researcher - New York', 'new-grad'],
		['Entry Level Analyst - Recent Graduates', 'new-grad'],
	]);
	assert.deepEqual(normalizeFreehire(records[3]!).category, { slug: 'internship', name: 'Internship' });

	// The cap counts the hits that are kept.
	const capped = await extractFreehire({ postedWithinDays: 7, maxResults: 1, fetchOptions: fakeApi({
		[FREEHIRE_QUERIES.internship]: [{ data: hits(['Internship Program Manager', 'Software Engineering Intern', 'Mechanical Engineering Co-op']), total: 3 }],
	}).fetchOptions });
	assert.deepEqual(capped.records.map(r => r.job.title), ['Software Engineering Intern']);
});

test('caps each query separately and skips hits without a slug', async () => {
	const invalid: unknown[] = [];
	const api = fakeApi({
		[FREEHIRE_QUERIES.internship]: [{ data: [{ title: 'No slug' }, jobs[0], jobs[1]], total: 3 }],
		[FREEHIRE_QUERIES['new-grad']]: [{ data: [jobs[2], jobs[3]], total: 2 }],
	});
	const { records, skipped } = await extractFreehire({
		postedWithinDays: 7, maxResults: 1, fetchOptions: api.fetchOptions, onInvalidJob: job => invalid.push(job),
	});

	assert.equal(skipped, 1);
	assert.deepEqual(invalid, [{ title: 'No slug' }]);
	assert.deepEqual(records.map(r => r.kind), ['internship', 'new-grad']);
});

test('refuses a response where Freehire ignored part of the query', async () => {
	const api = fakeApi({
		[FREEHIRE_QUERIES.internship]: [{ data: [jobs[0]], total: 7_000_000, meta: { ignored_params: [{ param: 'q_fields' }] } }],
	});
	await assert.rejects(extractFreehire({ postedWithinDays: 7, fetchOptions: api.fetchOptions }), /ignored part of the query/);
});

test('normalizes a real hit into an active opportunity with plain-text description', () => {
	const job = jobs[0]!;
	const opportunity = normalizeFreehire({ kind: 'internship', job });

	assert.equal(opportunity.title, 'Co-Op, AI Nucleic Acid Design');
	assert.equal(opportunity.externalId, job.public_slug);
	assert.equal(opportunity.slug, `freehire-${job.public_slug}`);
	assert.equal(opportunity.applicationUrl, job.url);
	assert.equal(opportunity.sourceUrl, `https://freehire.me/jobs/${job.public_slug}`);
	assert.equal(opportunity.sourceName, 'freehire');
	assert.equal(opportunity.sourceType, 'api');
	assert.equal(opportunity.status, 'active');
	assert.equal(opportunity.postedAt?.toISOString(), '2026-11-03T15:42:46.000Z');
	assert.equal(opportunity.applicationDeadline, null);
	assert.deepEqual(opportunity.category, { slug: 'internship', name: 'Internship' });
	assert.ok(opportunity.description?.startsWith('Your Impact at LILA'));
	assert.doesNotMatch(opportunity.description ?? '', /<[a-z]/i);
});

test('stores a preview of a long description and matches education levels on the full text', () => {
	const description = `${'Build things with the team. '.repeat(40)}Pursuing a PhD in Physics.`;
	const opportunity = normalizeFreehire({ kind: 'internship', job: { ...jobs[0]!, description } });
	const stored = opportunity.description ?? '';

	assert.ok(stored.length <= 1001 && stored.endsWith('…'));
	assert.ok(description.startsWith(stored.slice(0, -1)));
	assert.deepEqual(opportunity.educationLevels, ['PhD']);
});

test('takes the summary from enrichment.summary, or null when it is missing or blank', () => {
	const job = jobs[4]!;
	const summary = (value: unknown) => normalizeFreehire({ kind: 'internship', job: { ...job, enrichment: { ...(job.enrichment as object), summary: value } } }).summary;
	assert.equal(summary('  A 10-week product marketing internship in New York City.\n'), 'A 10-week product marketing internship in New York City.');
	assert.equal(summary('   '), null);
	assert.equal(summary(undefined), null);
	assert.equal(summary(42), null);
	assert.equal(normalizeFreehire({ kind: 'internship', job: { ...job, enrichment: undefined } }).summary, null);
});

test('reads an application deadline only from a deadline phrase next to a date', () => {
	const deadline = (description: string, posted_at: unknown = '2026-11-25T00:00:00Z') =>
		normalizeFreehire({ kind: 'internship', job: { ...jobs[0]!, description, posted_at } }).applicationDeadline?.toISOString() ?? null;
	// The end of the stated day in UTC, like the other sources.
	assert.equal(deadline('*DATE POSTED:* *11/25/2026* *CLOSING DATE:* *1/15/2027*'), '2027-01-15T23:59:59.999Z');
	assert.equal(deadline('Application Deadline:\n\n12/03/2026\n\nAddress:'), '2026-12-03T23:59:59.999Z');
	assert.equal(deadline('Please apply by December 31, 2026. This position may close early.'), '2026-12-31T23:59:59.999Z');
	assert.equal(deadline('Applications will close on 8th February 2027 with interviews the week after.'), '2027-02-08T23:59:59.999Z');
	assert.equal(deadline('Candidates should submit a cover letter and resume until January 8, 2027.'), '2027-01-08T23:59:59.999Z');
	// No year: the first such date on or after the posting date.
	assert.equal(deadline('Apply by January 15.'), '2027-01-15T23:59:59.999Z');
	assert.equal(deadline('Apply by Friday, December 4'), '2026-12-04T23:59:59.999Z');
	assert.equal(deadline('Deadline: Monday, January 4 at 11:59 PM ET'), '2027-01-04T23:59:59.999Z');
	assert.equal(deadline('The deadline is *December 31st, 2026.*'), '2026-12-31T23:59:59.999Z');
	assert.equal(deadline('*Applications Closing:* December 11th. (Subject to change.)'), '2026-12-11T23:59:59.999Z');
	assert.equal(deadline('This position is anticipated to close on Dec 3, 2026.'), '2026-12-03T23:59:59.999Z');
	// Before the posting date, more than 12 months after it, or not a calendar date.
	assert.equal(deadline('Application deadline: 11/01/2026'), null);
	assert.equal(deadline('Application deadline: 12/15/2027'), null);
	assert.equal(deadline('Closing date: 2/30/2027'), null);
	// A date that is not next to a deadline phrase, a deadline with no date, and a posting with no posting date.
	for (const text of [
		'Internship duration: May 31, 2027 - August 6, 2027',
		'Start Date: January 18, 2027 End Date: April 15, 2027',
		'This position was posted on 11/27/2026. The application deadline for this position is 45 days from the posting date.',
		'Application Window Notice Nov 30 2026 12:00 AM: the window stays open until at least that date.',
		'Applications will be accepted on an ongoing basis until the requisition is closed.',
		'You will juggle multiple assignments and deadlines. The internship runs June 7 through August 13, 2027.',
		'Thrives in a deadline-driven setting. Start date: January 4, 2027.',
	]) assert.equal(deadline(text), null, text);
	assert.equal(deadline('Closing date: 1/15/2027', null), null);
});

test('skips a priority deadline, a month with only a year, and a date with no year more than six months out', () => {
	const deadline = (description: string, posted_at = '2026-11-23T00:00:00Z') =>
		normalizeFreehire({ kind: 'internship', job: { ...jobs[0]!, description, posted_at } }).applicationDeadline?.toISOString() ?? null;
	for (const text of [
		'Priority Application Deadline: December 6, 2026 While there is a priority deadline, we review applications on a rolling basis.',
		'Priority deadline: January 8, 2027.',
		'Application deadline: January 2027.',
		'The deadline is May 2027 for the fall cohort.',
		'Deadline: November 15th. Applicants hear back within two weeks.',
		'Apply before October 7 if you can.',
	]) assert.equal(deadline(text), null, text);
	assert.equal(deadline('Priority deadline: December 1, 2026. Final deadline: January 8, 2027.'), '2027-01-08T23:59:59.999Z');
	assert.equal(deadline('Deadline: May 15.'), '2027-05-15T23:59:59.999Z');
	assert.equal(deadline('Deadline: June 15.'), null);
});

test('reads close-date, closing-window and posting-expiry phrasings as the deadline', () => {
	const deadline = (description: string, posted_at = '2026-10-29T00:00:00Z') =>
		normalizeFreehire({ kind: 'internship', job: { ...jobs[0]!, description, posted_at } }).applicationDeadline?.toISOString() ?? null;
	assert.equal(deadline('Application close date: 12/31/2026 Responsibilities will vary.'), '2026-12-31T23:59:59.999Z');
	assert.equal(deadline('Anticipated Close Date: 01/20/2027 Pay Transparency'), '2027-01-20T23:59:59.999Z');
	assert.equal(deadline('Closes: December 6, 2026 Job Description'), '2026-12-06T23:59:59.999Z');
	assert.equal(deadline('Application window closes 11/7/26 This is a 10–12-week internship.'), '2026-11-07T23:59:59.999Z');
	assert.equal(deadline('We anticipate the application window for this opening will close on: 01/22/2027'), '2027-01-22T23:59:59.999Z');
	assert.equal(deadline('Applications for this position will close Friday, November 13th.'), '2026-11-13T23:59:59.999Z');
	assert.equal(deadline('Job Posting End Date: November 24, 2026 at 11:59pm CST'), '2026-11-24T23:59:59.999Z');
	assert.equal(deadline('Date Posted:November 01, 2026Posting Expiration Date:December 15, 2026Department:'), '2026-12-15T23:59:59.999Z');
	assert.equal(deadline('This job posting is anticipated to expire on March 31, 2027.'), '2027-03-31T23:59:59.999Z');
	for (const text of [
		'Start Date: January 18, 2027 End Date: May 14, 2027',
		'RTX anticipates the application window closing approximately 40 days from the date the notice was posted.',
		'The application window is expected to close within 30 days of the posting date.',
		'The posting stays up for at least 3 days with an anticipated close date of no earlier than 3 days after posting.',
		'If your certification is set to expire between June 7th and August 1st 2027, renew it first.',
		'Our 8-week summer internships begin June 7th and end July 30th.',
	]) assert.equal(deadline(text), null, text);
});

test('reads through, until, due-by and deadline-for phrasings as the deadline', () => {
	const deadline = (description: string, posted_at = '2026-10-29T00:00:00Z') =>
		normalizeFreehire({ kind: 'internship', job: { ...jobs[0]!, description, posted_at } }).applicationDeadline?.toISOString() ?? null;
	assert.equal(deadline('The application deadline for the Summer 2027 Internship program is December 18, 2026.'), '2026-12-18T23:59:59.999Z');
	assert.equal(deadline('Please note that the deadline for applications is Sunday, January 31, 2027, at midnight PST.'), '2027-01-31T23:59:59.999Z');
	assert.equal(deadline('Start Date: November 3, 2026 Deadline for applications: November 13, 2026 What we offer'), '2026-11-13T23:59:59.999Z');
	assert.equal(deadline('Accepting applications through November 30, 2026'), '2026-11-30T23:59:59.999Z');
	assert.equal(deadline('We are accepting applications for this role through December 10th.'), '2026-12-10T23:59:59.999Z');
	assert.equal(deadline('This position is expected to stay open until 11/12/2026.'), '2026-11-12T23:59:59.999Z');
	assert.equal(deadline('The current application will be open through November 8th.'), '2026-11-08T23:59:59.999Z');
	assert.equal(deadline('Applications are due by November 30th. The first date of the internship will be Monday, January 4.'), '2026-11-30T23:59:59.999Z');
	assert.equal(deadline('All applications are due no later than Friday, October 30, 2026, at 11:59 PM EST.'), '2026-10-30T23:59:59.999Z');
	assert.equal(deadline('Please submit your application as soon as possible and no later than 11/11/2026 at 11:59 PM.'), '2026-11-11T23:59:59.999Z');
	for (const text of [
		'Deadline for Initial Review of Applicants on 12/9/2026, Open Until Filled',
		'Applications for this job will be accepted at least until November 7, 2026.',
		'This job posting will remain open until 2026-11-16 05:00 PM (UTC) and will be extended if necessary.',
		'Candidates must be available to start no later than January 4, 2027.',
		'Hold an active license or have submitted a licensure application by December 1, 2026, with license obtained no later than February 1, 2027.',
		'Applicants will be informed of the selection decisions on or before Friday, February 26, 2027.',
		'Students selected for interviews will be notified by email by December 31, 2026.',
		'The position will remain open until filled. The internship runs from June 7 through August 13, 2027.',
	]) assert.equal(deadline(text), null, text);
});

test('re-check closes a job Freehire dropped, closed or has not seen for 14 days, and reads a deadline from its HTML', () => {
	const now = new Date('2026-12-02T00:00:00Z');
	const job = (fields: FreehireJob): FreehireJob => ({
		...jobs[0]!, closed_at: null, last_seen_at: '2026-11-30T00:00:00Z', posted_at: '2026-11-20T00:00:00Z', description: '<p>About the role</p>', ...fields,
	});
	assert.deepEqual(checkFreehireJob(null, now), { close: 'gone', deadline: null });
	assert.equal(checkFreehireJob(job({ closed_at: '2026-11-25T16:26:16Z' }), now).close, 'closed');
	assert.equal(checkFreehireJob(job({ last_seen_at: '2026-11-17T23:59:59Z' }), now).close, 'unseen');
	assert.deepEqual(checkFreehireJob(job({ last_seen_at: '2026-11-18T00:00:00Z' }), now), { close: null, deadline: null });
	assert.equal(checkFreehireJob(job({ last_seen_at: undefined }), now).close, null);
	assert.equal(
		checkFreehireJob(job({ description: '<p><b>Closing Date:</b> 1/15/2027</p>' }), now).deadline?.toISOString(),
		'2027-01-15T23:59:59.999Z',
	);
});

test('files new-grad hits under their own category and marks closed postings', () => {
	const opportunity = normalizeFreehire({ kind: 'new-grad', job: { ...jobs[2]!, closed_at: '2026-11-04T00:00:00Z' } });
	assert.deepEqual(opportunity.category, { slug: 'new-grad', name: 'New Grad' });
	assert.equal(opportunity.status, 'closed');
});

test('rejects hits missing required fields or with a non-http url', () => {
	const job = jobs[0]!;
	assert.throws(() => normalizeFreehire({ kind: 'internship', job: { ...job, public_slug: '' } }), /missing its public_slug/);
	assert.throws(() => normalizeFreehire({ kind: 'internship', job: { ...job, title: ' ' } }), /missing its title/);
	assert.throws(() => normalizeFreehire({ kind: 'internship', job: { ...job, url: 'javascript:alert(1)' } }), /invalid url/);
	assert.throws(() => normalizeFreehire({ kind: 'internship', job: { ...job, url: undefined } }), /invalid url/);
});

test('maps company, work mode, every city with its full state name, and structured pay', () => {
	const pay = normalizeFreehire({ kind: 'internship', job: jobs[4]! });
	assert.deepEqual(pay.organization, { name: 'SharkNinja', slug: 'sharkninja' });
	assert.equal(pay.workMode, 'hybrid');
	assert.deepEqual(pay.locations, [{ city: 'Needham', stateRegion: 'Massachusetts', country: 'United States', countryCode: 'US' }]);
	assert.deepEqual(pay.compensation, { compensationType: 'pay', isPaid: true, minAmount: '26.00', maxAmount: '35.00', currency: 'USD', period: 'hour' });
	assert.equal(pay.compensationText, '$26–$35/hour');

	// "Cambridge, MA USA; San Francisco, CA USA" and "Chattanooga, TN, US" both resolve the state.
	assert.deepEqual(normalizeFreehire({ kind: 'internship', job: jobs[1]! }).locations?.map(l => [l.city, l.stateRegion]),
		[['Cambridge', 'Massachusetts'], ['San Francisco', 'California']]);
	assert.equal(normalizeFreehire({ kind: 'new-grad', job: jobs[2]! }).locations?.[0]?.stateRegion, 'Tennessee');
	const fullName = { ...jobs[0]!, cities: ['Miami', 'Wichita'], location: 'Miami, Florida, United States; Wichita' };
	assert.deepEqual(normalizeFreehire({ kind: 'internship', job: fullName }).locations?.map(l => l.stateRegion), ['Florida', null]);
	const noPay = normalizeFreehire({ kind: 'internship', job: jobs[0]! });
	assert.equal(noPay.compensation, null);
	assert.equal(noPay.compensationText, null);
	assert.equal(noPay.workMode, null);
});

test('drops malformed pay, work mode and company slugs without failing the job', () => {
	const job = jobs[4]!;
	const withPay = (salary: Record<string, unknown>) => normalizeFreehire({ kind: 'internship', job: { ...job, enrichment: { ...(job.enrichment as object), ...salary } } });
	assert.equal(withPay({ salary_min: 40, salary_max: 30 }).compensation, null);
	assert.equal(withPay({ salary_period: 'week' }).compensation, null);
	assert.equal(withPay({ salary_currency: 'dollars' }).compensation, null);
	assert.equal(withPay({ salary_min: '26' }).compensation?.minAmount, null);
	assert.equal(withPay({ salary_max: null, salary_min: 120000, salary_period: 'year' }).compensationText, 'From $120,000/year');

	const odd = normalizeFreehire({ kind: 'internship', job: { ...job, work_mode: 'office', company: 'Acme Labs, Inc.', company_slug: 'Bad Slug!' } });
	assert.equal(odd.workMode, null);
	assert.deepEqual(odd.organization, { name: 'Acme Labs, Inc.', slug: 'acme-labs-inc' });
	assert.equal(normalizeFreehire({ kind: 'internship', job: { ...job, company: ' ' } }).organization, null);
});

test('falls back to country-only locations when cities are missing or span countries', () => {
	const job = jobs[0]!;
	const countriesOnly = [
		{ city: null, stateRegion: null, country: 'United States', countryCode: 'US' },
		{ city: null, stateRegion: null, country: 'Canada', countryCode: 'CA' },
	];
	assert.deepEqual(normalizeFreehire({ kind: 'internship', job: { ...job, cities: [], countries: ['us', 'ca'] } }).locations, countriesOnly);
	assert.deepEqual(normalizeFreehire({ kind: 'internship', job: { ...job, countries: ['us', 'ca'] } }).locations, countriesOnly);
	assert.deepEqual(normalizeFreehire({ kind: 'internship', job: { ...job, cities: [], countries: [] } }).locations, []);
});

test('maps the job category to a seeded field, and other, design, support or missing categories to no field', () => {
	const job = jobs[4]!;
	const withCategory = (category: unknown) => normalizeFreehire({ kind: 'internship', job: { ...job, enrichment: { ...(job.enrichment as object), category } } }).fields;
	assert.deepEqual(normalizeFreehire({ kind: 'internship', job }).fields, [{ slug: 'business', name: 'Business' }]);
	assert.deepEqual(withCategory('healthcare'), [{ slug: 'healthcare', name: 'Healthcare' }]);
	assert.deepEqual(withCategory('ml_ai'), [{ slug: 'data-science', name: 'Data Science' }]);
	assert.deepEqual(withCategory('personal_services'), [{ slug: 'hospitality-and-retail', name: 'Hospitality and Retail' }]);
	assert.deepEqual(withCategory('technical_writing'), [{ slug: 'design', name: 'Design' }]);
	assert.deepEqual(withCategory('creative'), [{ slug: 'design', name: 'Design' }]);
	assert.deepEqual(withCategory('other'), []);
	// Freehire files engineering design jobs under design, and internships with "Support" in the title under support.
	assert.deepEqual(withCategory('design'), []);
	assert.deepEqual(withCategory('support'), []);
	assert.deepEqual(withCategory(undefined), []);
	assert.deepEqual(normalizeFreehire({ kind: 'internship', job: { ...job, enrichment: undefined } }).fields, []);
});

test('finds every degree level a posting names', () => {
	assert.deepEqual(educationLevelsIn('Currently pursuing a BS, MS, or PhD in Robotics or a related field.'), ['Bachelor', 'Master', 'PhD']);
	assert.deepEqual(educationLevelsIn("Working towards a Bachelor's or Master’s degree in Electrical Engineering"), ['Bachelor', 'Master']);
	assert.deepEqual(educationLevelsIn('Possess or pursuing a PhD in Computer Science, Applied Math or Physics'), ['PhD']);
	assert.deepEqual(educationLevelsIn('Graduate of an accredited Doctor of Physical Therapy (DPT) program.'), ['PhD']);
	assert.deepEqual(educationLevelsIn('High school diploma or GED.'), ['High School']);
	assert.deepEqual(educationLevelsIn('Associate’s degree in a related discipline is preferred.'), ['Associate']);
	assert.deepEqual(educationLevelsIn('Graduate of an accredited ADN or BSN nursing program'), ['Associate', 'Bachelor']);
	assert.deepEqual(educationLevelsIn('Current undergraduate students only'), ['Bachelor']);
	assert.deepEqual(educationLevelsIn('Open to college students'), ['Bachelor']);
	// Graduate study with no level named counts for both.
	assert.deepEqual(educationLevelsIn('Open to graduate students.'), ['Master', 'PhD']);
	assert.deepEqual(educationLevelsIn('Open to rising seniors and graduate students.'), ['Bachelor', 'Master', 'PhD']);
	assert.deepEqual(educationLevelsIn('Advanced degree in engineering preferred'), ['Master', 'PhD']);
	// Look-alikes that are not degrees.
	assert.deepEqual(educationLevelsIn('Proficient in MS Office and MS Excel'), []);
	assert.deepEqual(educationLevelsIn('Keep p99 latency under 10 ms. Office in Baltimore, MD, USA. Join our New Graduate Program.'), []);
	assert.deepEqual(educationLevelsIn('Strong communication skills and a passion for learning'), []);
});

test('reads a college class year as Bachelor in a student context, and never a job level', () => {
	for (const text of [
		'We primarily seek rising seniors graduating between August 2027 and June 2028',
		'Current junior or senior preferred',
		'Candidates must have completed 6 semesters or obtained Junior status studying Chemical Engineering',
		'Applicants must be at least college juniors, with a 3.0 GPA',
		'Have you completed your sophomore or junior year?',
		'Open to current juniors.',
		'Eligible candidates should be entering their senior year',
		'Strong performers, particularly graduating seniors, get full-time offers',
		'Upperclassmen preferred',
		'Open to undergrad students',
	]) assert.deepEqual(educationLevelsIn(text), ['Bachelor'], text);
	assert.deepEqual(educationLevelsIn('Open to high school juniors and seniors'), ['High School']);
	assert.deepEqual(educationLevelsIn('Apply during your senior year of high school'), ['High School']);
	for (const text of [
		'Senior Engineer', 'Junior Developer', 'Reports to senior leadership', 'Mentor junior staff',
		'Work with junior and senior engineers', 'Partner with senior and junior in-house counsel',
		'Reports to: Senior Manager, Quality Management', 'Support programs for seniors in our community',
	]) assert.deepEqual(educationLevelsIn(text), [], text);
});

test('reads a phrase with no level as Bachelor only when it names a college or university as the place of study', () => {
	assert.deepEqual(educationLevelsIn('You must be enrolled at an accredited college or university at the time of the internship.'), ['Bachelor']);
	assert.deepEqual(educationLevelsIn('Currently enrolled in or recently graduated from a college or university program.'), ['Bachelor']);
	assert.deepEqual(educationLevelsIn('Pursuing college or university accredited degree program'), ['Bachelor']);
	for (const text of [
		'Currently enrolled in a degree program related to physical sciences', 'Pursuing a degree in physics or engineering',
		'Expected graduation between December 2027 and May 2028', 'Internship Program Class of 2027',
		'Benefits enrollment opens in May, with a college savings plan',
	]) assert.deepEqual(educationLevelsIn(text), [], text);
});

test('reads MS in an address as Mississippi, not as a master’s degree', () => {
	assert.deepEqual(educationLevelsIn('Our office: 100 Main St, Jackson, MS 39201'), []);
	assert.deepEqual(educationLevelsIn('Roles in Jackson, MS, and Gulfport, MS * Houston, TX'), []);
	assert.deepEqual(educationLevelsIn('BS, MS, or PhD'), ['Bachelor', 'Master', 'PhD']);
	assert.deepEqual(educationLevelsIn('Pursuing a BS/MS or an M.S. in Physics'), ['Bachelor', 'Master']);
});

test('stores the levels the text names together with Freehire’s education_level', () => {
	const job = jobs[4]!;
	const levels = (education_level: unknown, requirements?: unknown) => normalizeFreehire({
		kind: 'internship', job: { ...job, enrichment: { ...(job.enrichment as object), education_level, requirements } },
	}).educationLevels;
	const bachelor = [{ text: "Pursuing a Bachelor's degree in Business", priority: 'required' }, null];
	// Text only.
	assert.deepEqual(levels(undefined, bachelor), ['Bachelor']);
	assert.deepEqual(levels('none', bachelor), ['Bachelor']);
	// Value only.
	assert.deepEqual(levels('master'), ['Master']);
	// Both.
	assert.deepEqual(levels('phd', bachelor), ['Bachelor', 'PhD']);
	assert.deepEqual(levels('bachelor', bachelor), ['Bachelor']);
	// Neither, or a value Freehire does not document.
	assert.deepEqual(levels(undefined), []);
	assert.deepEqual(levels('constructor'), []);
	assert.deepEqual(normalizeFreehire({ kind: 'internship', job: { ...job, enrichment: undefined, description: 'MBA candidates welcome' } }).educationLevels, ['Master']);
});
