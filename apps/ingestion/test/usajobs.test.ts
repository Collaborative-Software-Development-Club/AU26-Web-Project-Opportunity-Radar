import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { usajobsCredentials } from '../src/config/env';
import { inUnitedStates, normalizeUsajobs } from '../src/pipeline/normalize';
import { loadOpportunities, type OpportunityStore } from '../src/pipeline/persist';
import { resetPoliteFetchState } from '../src/sources/politeFetch';
import { entryGrade, extractUsajobs, usajobsSearchUrl, type UsajobsItem, type UsajobsRecord } from '../src/sources/usajobs';

// Real postings cut from the live responses (see its _comment).
const fixture = JSON.parse(readFileSync(new URL('./fixtures/usajobs-search.json', import.meta.url), 'utf8')) as Record<string, { SearchResult: { SearchResultItems: UsajobsItem[] } }>;
const student = fixture.student!.SearchResult.SearchResultItems;
const graduates = fixture.graduates!.SearchResult.SearchResultItems;
const NOW = new Date('2026-11-28T12:00:00Z');
const credentials = { apiKey: 'test-key', userAgent: 'tester@example.com' };
const normalize = (record: UsajobsRecord) => normalizeUsajobs(record, NOW);

// Answers each URL with its body and records the URL and headers of every request.
function fakeApi(responses: Map<string, unknown>) {
	const requests: { url: string; headers: Headers }[] = [];
	const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
		requests.push({ url: String(input), headers: new Headers(init?.headers) });
		const body = responses.get(String(input));
		return body === undefined ? new Response('', { status: 404 }) : new Response(JSON.stringify(body));
	}) as typeof fetch;
	resetPoliteFetchState();
	return { requests, fetchOptions: { fetchImpl, sleepImpl: async () => {} } };
}

const page = (items: unknown[], total: number) => ({ SearchResult: { SearchResultCountAll: total, SearchResultItems: items } });
const items = (from: number, count: number) => Array.from({ length: count }, (_, i) => ({ MatchedObjectId: String(from + i) }));

test('fails with a clear message when the key or the user agent is missing', () => {
	const saved = { key: process.env.USAJOBS_API_KEY, agent: process.env.USAJOBS_USER_AGENT };
	try {
		process.env.USAJOBS_API_KEY = ' ';
		delete process.env.USAJOBS_USER_AGENT;
		assert.throws(usajobsCredentials, /^Error: USAJOBS_API_KEY and USAJOBS_USER_AGENT are required for usajobs\./);
		process.env.USAJOBS_API_KEY = 'key';
		assert.throws(usajobsCredentials, /^Error: USAJOBS_USER_AGENT is required/);
		process.env.USAJOBS_USER_AGENT = 'someone@example.com';
		assert.deepEqual(usajobsCredentials(), { apiKey: 'key', userAgent: 'someone@example.com' });
	} finally {
		for (const [name, value] of [['USAJOBS_API_KEY', saved.key], ['USAJOBS_USER_AGENT', saved.agent]] as const) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	}
});

test('pages through each hiring path with the three required headers, and keeps a posting both paths return once', async () => {
	const api = fakeApi(new Map([
		[usajobsSearchUrl('student', 1), page(items(1, 500), 501)],
		[usajobsSearchUrl('student', 2), page(items(501, 1), 501)],
		// The graduates path repeats posting 1, which has no internship offering type and so becomes a job for graduates.
		[usajobsSearchUrl('graduates', 1), page([{ MatchedObjectId: '1' }, ...items(1001, 2)], 3)],
	]));
	const { records } = await extractUsajobs({ credentials, fetchOptions: api.fetchOptions });

	assert.equal(usajobsSearchUrl('student', 2), 'https://data.usajobs.gov/api/Search?HiringPath=student&Fields=Full&ResultsPerPage=500&Page=2');
	assert.deepEqual(api.requests.map(request => request.url), [
		usajobsSearchUrl('student', 1), usajobsSearchUrl('student', 2), usajobsSearchUrl('graduates', 1),
	]);
	for (const { headers } of api.requests) {
		assert.equal(headers.get('host'), 'data.usajobs.gov');
		assert.equal(headers.get('user-agent'), credentials.userAgent);
		assert.equal(headers.get('authorization-key'), credentials.apiKey);
	}
	assert.equal(records.length, 503);
	assert.deepEqual(records.filter(record => record.item.MatchedObjectId === '1').map(record => record.kind), ['new-grad']);
	assert.deepEqual(records.slice(-2).map(record => [record.kind, record.item.MatchedObjectId]), [['new-grad', '1001'], ['new-grad', '1002']]);
});

test('stops at --max-results for each path and at the 10,000 rows a query can return', async () => {
	const capped = fakeApi(new Map([
		[usajobsSearchUrl('student', 1), page(items(1, 500), 900)],
		[usajobsSearchUrl('graduates', 1), page(items(2001, 500), 900)],
	]));
	const { records } = await extractUsajobs({ credentials, maxResults: 2, fetchOptions: capped.fetchOptions });
	assert.deepEqual(records.map(record => record.item.MatchedObjectId), ['1', '2', '2001', '2002']);
	assert.equal(capped.requests.length, 2);

	const deep = fakeApi(new Map([
		...Array.from({ length: 20 }, (_, i) => [usajobsSearchUrl('student', i + 1), page(items(i * 500, 500), 25_000)] as const),
		[usajobsSearchUrl('graduates', 1), page([], 0)],
	]));
	await extractUsajobs({ credentials, fetchOptions: deep.fetchOptions });
	assert.equal(deep.requests.length, 21);
});

test('rejects a response that is not a search result', async () => {
	const api = fakeApi(new Map([[usajobsSearchUrl('student', 1), { Errors: ['bad'] }]]));
	await assert.rejects(extractUsajobs({ credentials, fetchOptions: api.fetchOptions }), /USAJOBS search response was invalid/);
});

const byId = (id: string) => [...student, ...graduates].find(item => item.MatchedObjectId === id)!;

test('reads both paths of the real responses, drops a GS-13 job and files a posting of both paths by its offering type', async () => {
	const api = fakeApi(new Map([
		[usajobsSearchUrl('student', 1), fixture.student],
		[usajobsSearchUrl('graduates', 1), fixture.graduates],
	]));
	const { records } = await extractUsajobs({ credentials, fetchOptions: api.fetchOptions });
	assert.deepEqual(records.map(record => [record.item.MatchedObjectId, record.kind]), [
		['893042500', 'internship'],
		['889003500', 'internship'],
		['869474800', 'internship'],
		// In both paths: a law clerk appointment (offering type 15318) is a job for graduates, an internship type (15328) stays one.
		['886646400', 'new-grad'],
		['887073900', 'internship'],
		['889011200', 'new-grad'],
		['864894100', 'new-grad'],
		// 891816600, "Dentist (Pediatric)" at GS-13, is not an entry role.
	]);
	assert.equal(entryGrade(byId('891816600')), false);
	// A volunteer post has grade "0" and an FAA pay band has the letter "G"; both stay.
	assert.ok(entryGrade(byId('889003500')) && entryGrade(byId('864894100')));
});

test('keeps a law clerk program at GS-12 and still drops other titles at GS-12', () => {
	const atGrade = (PositionTitle: string, LowGrade: string) =>
		entryGrade({ MatchedObjectDescriptor: { PositionTitle, UserArea: { Details: { LowGrade } } } });
	// The titles of 886748600 and 886648400 in the live sample.
	assert.equal(atGrade('Honors Program Law Clerk (LL.M. Students)', '12'), true);
	assert.equal(atGrade('Honors Program Law Clerk (Non-Tax) (LL.M. Students)', '12'), true);
	assert.equal(atGrade('Supervisory Facility Operations Specialist', '12'), false);
	assert.equal(atGrade('Health Care Education Specialist', '12'), false);
});

test('normalizes a real student posting into an internship with its deadline, pay, places, field and work mode', () => {
	const row = normalize({ kind: 'internship', item: byId('893042500') });
	assert.deepEqual({ ...row, description: row.description?.slice(0, 60) }, {
		title: 'Student Trainee (Data Scientist) Pathways Intern',
		slug: 'usajobs-893042500',
		summary: null,
		description: 'The Office of Inspector General (OIG), works within the U. S',
		// The API writes "https://www.usajobs.gov:443/job/893042500" in both keys.
		applicationUrl: 'https://www.usajobs.gov/job/893042500',
		sourceUrl: 'https://www.usajobs.gov/job/893042500',
		// "2026-12-15T23:59:59.9970" and "2026-11-16T00:00:00.0000" have no time zone, so only the day is read.
		applicationDeadline: new Date('2026-12-15T23:59:59.999Z'),
		externalId: '893042500',
		sourceType: 'api',
		sourceName: 'usajobs',
		postedAt: new Date('2026-11-16T00:00:00Z'),
		status: 'active',
		category: { slug: 'internship', name: 'Internship' },
		compensationText: '$57,150–$75,059/year',
		organization: { name: 'Office of Inspector General', slug: 'office-of-inspector-general' },
		workMode: 'onsite',
		locations: [
			{ city: 'Washington', stateRegion: 'District of Columbia', country: 'United States', countryCode: 'US' },
			{ city: 'Woburn', stateRegion: 'Massachusetts', country: 'United States', countryCode: 'US' },
		],
		fields: [{ slug: 'data-science', name: 'Data Science' }],
		educationLevels: [],
		compensation: { compensationType: 'pay', isPaid: true, minAmount: '57150.00', maxAmount: '75059.00', currency: 'USD', period: 'year' },
	});
	// MajorDuties is a list of paragraphs.
	assert.match(row.description ?? '', /\n\n/);
});

test('reads remote, telework and "Anywhere in the U.S.", and keeps a stipend as text', () => {
	const remote = normalize({ kind: 'internship', item: byId('869474800') });
	assert.equal(remote.workMode, 'remote');
	assert.deepEqual(remote.locations, [{ city: null, stateRegion: null, country: 'United States', countryCode: 'US' }]);
	assert.equal(remote.compensationText, '$21.36–$24.04/hour');

	assert.equal(normalize({ kind: 'new-grad', item: byId('889011200') }).workMode, 'hybrid');

	const surf = normalize({ kind: 'internship', item: byId('889003500') });
	assert.equal(surf.compensation, null);
	assert.equal(surf.compensationText, 'Student Stipend Paid');
	assert.deepEqual(surf.educationLevels, ['Bachelor', 'Master', 'PhD']);
});

test('counts a territory as the United States, keeps a station abroad, and leaves out a posting with none at home', () => {
	const row = normalize({ kind: 'new-grad', item: byId('864894100') });
	assert.deepEqual(row.locations, [
		{ city: 'Saint Thomas', stateRegion: null, country: 'United States', countryCode: 'US' },
		{ city: 'Pago Pago', stateRegion: null, country: 'United States', countryCode: 'US' },
		{ city: null, stateRegion: null, country: 'Belgium', countryCode: 'BE' },
	]);
	assert.ok(inUnitedStates(row));
	assert.deepEqual(row.fields, [{ slug: 'engineering', name: 'Engineering' }]);

	const job = byId('864894100').MatchedObjectDescriptor as { PositionLocation: unknown[] };
	const abroad = normalize({ kind: 'new-grad', item: { ...byId('864894100'), MatchedObjectDescriptor: { ...job, PositionLocation: job.PositionLocation.slice(2) } } });
	assert.equal(inUnitedStates(abroad), false);
});

test('stores no structured pay without compensation, and maps a series group with no field to none', () => {
	const job = byId('889011200').MatchedObjectDescriptor as Record<string, unknown>;
	const unpaid = normalize({ kind: 'new-grad', item: { ...byId('889011200'), MatchedObjectDescriptor: {
		...job, PositionRemuneration: [{ MinimumRange: '0', MaximumRange: '0', RateIntervalCode: 'WC', Description: 'Without Compensation' }],
	} } });
	assert.equal(unpaid.compensation, null);
	assert.equal(unpaid.compensationText, 'Without Compensation');
	// Series 0110 (Economist) is in group 01, social science.
	assert.deepEqual(unpaid.fields, []);
});

test('rejects a posting with no id, no title or a URL that is not http(s)', () => {
	const item = byId('893042500');
	const job = item.MatchedObjectDescriptor as Record<string, unknown>;
	assert.throws(() => normalize({ kind: 'internship', item: { ...item, MatchedObjectId: '' } }), /missing its MatchedObjectId/);
	assert.throws(() => normalize({ kind: 'internship', item: { ...item, MatchedObjectDescriptor: { ...job, PositionTitle: ' ' } } }), /893042500 is missing its title/);
	assert.throws(() => normalize({ kind: 'internship', item: { ...item, MatchedObjectDescriptor: { ...job, ApplyURI: ['javascript:alert(1)'] } } }), /invalid url/);
	assert.throws(() => normalize({ kind: 'internship', item: { ...item, MatchedObjectDescriptor: { ...job, PositionURI: undefined } } }), /invalid url/);
});

test('loadOpportunities links a USAJOBS posting to its agency, place, field, education levels and pay', async () => {
	const calls: unknown[] = [];
	const store: OpportunityStore = {
		async ensureOrganization(organization) { calls.push(['org', organization]); return { id: 'org-1', name: organization.name }; },
		async upsert(record, _now, organizationId) { calls.push(['upsert', record.externalId, record.applicationDeadline?.toISOString(), record.workMode, organizationId]); return { id: 'opp-1', inserted: true }; },
		async attachCategory(id, category) { calls.push(['category', id, category.slug]); },
		async replaceLocations(id, locations) { calls.push(['locations', id, locations.map(place => place.city)]); },
		async replaceFields(id, fields) { calls.push(['fields', id, fields.map(field => field.slug)]); },
		async replaceEducationLevels(id, levels) { calls.push(['education', id, levels]); },
		async setCompensation(id, compensation) { calls.push(['pay', id, compensation.rawText]); },
		async expireOverdue(sourceName) { calls.push(['expire', sourceName]); return 0; },
		async listActiveExternalIds() { return []; },
		async close() { return 0; },
		async listDedupeRows() { return []; },
		async applyDuplicateLinks() {},
	};

	assert.deepEqual(await loadOpportunities('usajobs', [normalize({ kind: 'new-grad', item: byId('887073900') })], store, NOW), { inserted: 1, updated: 0, failed: 0 });
	assert.deepEqual(calls, [
		['org', { name: 'Air Force Civilian Career Training', slug: 'air-force-civilian-career-training' }],
		['upsert', '887073900', '2027-09-30T23:59:59.999Z', 'onsite', 'org-1'],
		['category', 'opp-1', 'new-grad'],
		['locations', 'opp-1', ['Maxwell AFB', 'Davis Monthan AFB', 'Edwards AFB']],
		['fields', 'opp-1', ['computer-science']],
		['education', 'opp-1', ['Bachelor']],
		['pay', 'opp-1', '$57,331–$93,549/year'],
		['expire', 'usajobs'],
	]);
});
