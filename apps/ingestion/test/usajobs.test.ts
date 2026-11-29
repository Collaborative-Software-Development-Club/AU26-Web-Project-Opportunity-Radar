import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { usajobsCredentials } from '../src/config/env';
import { inUnitedStates, normalizeUsajobs } from '../src/pipeline/normalize';
import { loadOpportunities, type OpportunityStore } from '../src/pipeline/persist';
import { resetPoliteFetchState } from '../src/sources/politeFetch';
import { extractUsajobs, usajobsSearchUrl, type UsajobsItem, type UsajobsRecord } from '../src/sources/usajobs';

// Constructed from the API docs, not a live response (see its _comment).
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
		// The graduates path repeats posting 1, which stays an internship.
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
	assert.deepEqual(records.filter(record => record.item.MatchedObjectId === '1').map(record => record.kind), ['internship']);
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

test('normalizes a student posting into an internship with its deadline, pay, place, field and education', () => {
	const row = normalize({ kind: 'internship', item: student[0]! });
	assert.deepEqual(row, {
		title: 'Student Trainee (Engineering)',
		slug: 'usajobs-900001',
		summary: null,
		description: 'This is a Pathways Internship in naval engineering for current students.\n\nYou will assist engineers with tests of ship systems.\n\n'
			+ "You must be enrolled in a bachelor's degree program in engineering at an accredited college or university.\n\n"
			+ "Current enrollment in a bachelor's degree program is required.",
		applicationUrl: 'https://www.usajobs.gov/GetJob/ViewDetails/900001?PostingChannelID=RESTAPI',
		sourceUrl: 'https://www.usajobs.gov/GetJob/ViewDetails/900001',
		applicationDeadline: new Date('2026-12-15T23:59:59.999Z'),
		externalId: '900001',
		sourceType: 'api',
		sourceName: 'usajobs',
		postedAt: new Date('2026-11-20T00:00:00Z'),
		status: 'active',
		category: { slug: 'internship', name: 'Internship' },
		compensationText: '$18.15–$20.37/hour',
		organization: { name: 'Naval Sea Systems Command', slug: 'naval-sea-systems-command' },
		workMode: null,
		locations: [{ city: 'Philadelphia', stateRegion: 'Pennsylvania', country: 'United States', countryCode: 'US' }],
		fields: [{ slug: 'engineering', name: 'Engineering' }],
		educationLevels: ['Bachelor'],
		compensation: { compensationType: 'pay', isPaid: true, minAmount: '18.15', maxAmount: '20.37', currency: 'USD', period: 'hour' },
	});
});

test('keeps every duty station, including one abroad, and reads a numeric id and a list of duties', () => {
	const row = normalize({ kind: 'internship', item: student[1]! });
	assert.equal(row.externalId, '900002');
	assert.deepEqual(row.locations, [
		{ city: 'Washington', stateRegion: 'District of Columbia', country: 'United States', countryCode: 'US' },
		{ city: 'Denver', stateRegion: 'Colorado', country: 'United States', countryCode: 'US' },
		{ city: 'Kaiserslautern', stateRegion: null, country: 'Germany', countryCode: 'DE' },
	]);
	assert.ok(inUnitedStates(row));
	assert.match(row.description ?? '', /Collect labor data\.\n\nDraft short tables\./);
	// "2026-12-02T23:59:59.9970" is a day too, with no time zone.
	assert.deepEqual(row.applicationDeadline, new Date('2026-12-02T23:59:59.999Z'));
	assert.equal(row.compensationText, '$39,576–$51,446/year');
	// Series group 01 (social science) maps to no field.
	assert.deepEqual(row.fields, []);
	assert.deepEqual(row.educationLevels, ['Bachelor', 'Master', 'PhD']);
});

test('leaves out a posting with no US duty station, and stores no pay without compensation', () => {
	const row = normalize({ kind: 'internship', item: student[2]! });
	assert.equal(inUnitedStates(row), false);
	assert.equal(row.status, 'expired');
	assert.equal(row.compensation, null);
	assert.equal(row.compensationText, null);
	assert.deepEqual(row.fields, [{ slug: 'business', name: 'Business' }]);
});

test('normalizes a recent-graduate posting into New Grad, remote anywhere in the United States', () => {
	const row = normalize({ kind: 'new-grad', item: graduates[0]! });
	assert.deepEqual(row.category, { slug: 'new-grad', name: 'New Grad' });
	assert.equal(row.workMode, 'remote');
	assert.deepEqual(row.locations, [{ city: null, stateRegion: null, country: 'United States', countryCode: 'US' }]);
	assert.deepEqual(row.fields, [{ slug: 'computer-science', name: 'Computer Science' }]);
	assert.deepEqual(row.organization, { name: 'Veterans Health Administration', slug: 'veterans-health-administration' });
	assert.deepEqual(row.educationLevels, ['Bachelor', 'Master']);
});

test('rejects a posting with no id, no title or a URL that is not http(s)', () => {
	const job = student[0]!.MatchedObjectDescriptor as Record<string, unknown>;
	assert.throws(() => normalize({ kind: 'internship', item: { ...student[0]!, MatchedObjectId: '' } }), /missing its MatchedObjectId/);
	assert.throws(() => normalize({ kind: 'internship', item: { ...student[0]!, MatchedObjectDescriptor: { ...job, PositionTitle: ' ' } } }), /900001 is missing its title/);
	assert.throws(() => normalize({ kind: 'internship', item: { ...student[0]!, MatchedObjectDescriptor: { ...job, ApplyURI: ['javascript:alert(1)'] } } }), /invalid url/);
	assert.throws(() => normalize({ kind: 'internship', item: { ...student[0]!, MatchedObjectDescriptor: { ...job, PositionURI: undefined } } }), /invalid url/);
});

test('loadOpportunities links a USAJOBS posting to its agency, place, field, education levels and pay', async () => {
	const calls: unknown[] = [];
	const store: OpportunityStore = {
		async ensureOrganization(organization) { calls.push(['org', organization]); return { id: 'org-1', name: organization.name }; },
		async upsert(record, _now, organizationId) { calls.push(['upsert', record.externalId, record.applicationDeadline?.toISOString(), organizationId]); return { id: 'opp-1', inserted: true }; },
		async attachCategory(id, category) { calls.push(['category', id, category.slug]); },
		async replaceLocations(id, locations) { calls.push(['locations', id, locations.map(place => place.city)]); },
		async replaceFields(id, fields) { calls.push(['fields', id, fields.map(field => field.slug)]); },
		async replaceEducationLevels(id, levels) { calls.push(['education', id, levels]); },
		async setCompensation(id, compensation) { calls.push(['pay', id, compensation.rawText]); },
		async expireOverdue(sourceName) { calls.push(['expire', sourceName]); return 0; },
		async listDedupeRows() { return []; },
		async applyDuplicateLinks() {},
	};

	assert.deepEqual(await loadOpportunities('usajobs', [normalize({ kind: 'internship', item: student[0]! })], store, NOW), { inserted: 1, updated: 0, failed: 0 });
	assert.deepEqual(calls, [
		['org', { name: 'Naval Sea Systems Command', slug: 'naval-sea-systems-command' }],
		['upsert', '900001', '2026-12-15T23:59:59.999Z', 'org-1'],
		['category', 'opp-1', 'internship'],
		['locations', 'opp-1', ['Philadelphia']],
		['fields', 'opp-1', ['engineering']],
		['education', 'opp-1', ['Bachelor']],
		['pay', 'opp-1', '$18.15–$20.37/hour'],
		['expire', 'usajobs'],
	]);
});
