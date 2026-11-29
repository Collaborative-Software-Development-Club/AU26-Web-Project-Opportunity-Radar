import assert from 'node:assert/strict';
import test from 'node:test';
import {
  boardKey, dedupeKey, organizationKey, planDuplicateLinks, postingIdentity, sameUrlIdentity, type DedupeInput, type DedupeRow,
} from '../src/pipeline/dedupe';

const eindhoven = [{ city: 'Eindhoven', stateRegion: null, country: 'Netherlands', countryCode: 'NL' }];
const austin = [{ city: 'Austin', stateRegion: 'Texas', country: 'United States', countryCode: 'US' }];
const job = (organization: string | null, title: string, locations: DedupeInput['locations'] = austin): DedupeInput => ({
  title,
  organization: organization === null ? null : { name: organization },
  locations,
});

const row = (id: string, overrides: Partial<DedupeRow> = {}): DedupeRow => ({
  id,
  title: 'Software Engineer Intern',
  dedupeKey: 'key-a',
  applicationUrl: `https://board-${id}.example.com/jobs/${id}`,
  status: 'active',
  firstSeenAt: new Date('2026-11-01T00:00:00.000Z'),
  duplicateOfId: null,
  dedupeExempt: false,
  ...overrides,
});

test('matches Philips and Royal Philips with equal title and city', () => {
  const philips = dedupeKey(job('Philips', 'Software Engineer Intern', eindhoven));
  assert.match(philips ?? '', /^[0-9a-f]{64}$/);
  assert.equal(dedupeKey(job('Royal Philips', 'Software Engineer Intern', eindhoven)), philips);
});

test('matches organization names that differ only in case, punctuation, accents and legal ending', () => {
  assert.equal(dedupeKey(job('ACME, Inc', 'Data Analyst')), dedupeKey(job('Acme Inc.', 'Data Analyst')));
  assert.equal(organizationKey('The Nestlé Company'), 'nestle');
  assert.equal(dedupeKey(job('Acme', ' data   ANALYST ')), dedupeKey(job('Acme', 'Data Analyst')));
});

test('keeps titles that differ by one word apart', () => {
  const base = dedupeKey(job('Acme', 'Software Engineer Intern'));
  assert.notEqual(dedupeKey(job('Acme', 'Software Engineer Intern, Backend')), base);
  assert.notEqual(dedupeKey(job('Acme', 'Software Engineer Intern Summer 2027')), dedupeKey(job('Acme', 'Software Engineer Intern Fall 2027')));
});

test('keeps different cities and different companies apart', () => {
  const dallas = [{ city: 'Dallas', stateRegion: 'Texas', country: 'United States', countryCode: 'US' }];
  assert.notEqual(dedupeKey(job('Acme', 'Data Analyst', dallas)), dedupeKey(job('Acme', 'Data Analyst')));
  assert.notEqual(dedupeKey(job('Acme', 'Data Analyst')), dedupeKey(job('Globex', 'Data Analyst')));
  assert.notEqual(organizationKey('Foo Group Inc'), organizationKey('Foo Group'));
});

test('treats locations as a set, whatever their order', () => {
  const both = [...austin, ...eindhoven];
  assert.equal(dedupeKey(job('Acme', 'Data Analyst', both)), dedupeKey(job('Acme', 'Data Analyst', [...both].reverse())));
  assert.notEqual(dedupeKey(job('Acme', 'Data Analyst', both)), dedupeKey(job('Acme', 'Data Analyst')));
});

test('gives no key to a row without an organization or without locations', () => {
  assert.equal(dedupeKey(job(null, 'Title X Family Planning Services Grants')), null);
  assert.equal(dedupeKey(job('', 'Data Analyst')), null);
  assert.equal(dedupeKey(job('Acme', 'Data Analyst', [])), null);
  assert.equal(dedupeKey(job('Acme', '!!!')), null);
});

test('reads the board as the host plus the first path segment', () => {
  assert.equal(boardKey('https://job-boards.greenhouse.io/lilasciences/jobs/123?gh_src=x'), 'job-boards.greenhouse.io/lilasciences');
  assert.equal(boardKey('https://careers-geosyntec.icims.com/jobs/4521/engineer/job'), 'careers-geosyntec.icims.com/jobs');
  assert.equal(boardKey('https://Example.com'), 'example.com');
  assert.equal(boardKey('not a url'), null);
});

test('links duplicates on different boards to one visible row', () => {
  const plan = planDuplicateLinks([row('b'), row('a'), row('c', { dedupeKey: 'key-b' })]);
  assert.deepEqual(plan, { changes: [{ id: 'b', duplicateOfId: 'a' }], ambiguous: [] });
});

test('links nothing in a group with two rows from one board', () => {
  const board = 'https://job-boards.greenhouse.io/acme/jobs/';
  const plan = planDuplicateLinks([
    row('a', { applicationUrl: `${board}1` }),
    row('b', { applicationUrl: `${board}2` }),
    row('c', { duplicateOfId: 'a' }),
  ]);
  assert.deepEqual(plan.ambiguous, [{ dedupeKey: 'key-a', ids: ['a', 'b', 'c'] }]);
  assert.deepEqual(plan.changes, [{ id: 'c', duplicateOfId: null }]);
});

test('chooses the active row, then the earliest first seen, then the lowest id', () => {
  const early = new Date('2026-10-01T00:00:00.000Z');
  const visibleOf = (rows: DedupeRow[]) => {
    const linked = planDuplicateLinks(rows).changes.map(change => change.duplicateOfId);
    assert.equal(new Set(linked).size, 1);
    return linked[0];
  };
  assert.equal(visibleOf([row('a', { status: 'closed', firstSeenAt: early }), row('b'), row('c', { status: 'expired' })]), 'b');
  assert.equal(visibleOf([row('a'), row('b', { firstSeenAt: early })]), 'b');
  assert.equal(visibleOf([row('b'), row('a'), row('c')]), 'a');
});

test('moves the link when the visible row closes and unlinks rows that lost their key', () => {
  const plan = planDuplicateLinks([
    row('a', { status: 'closed' }),
    row('b', { duplicateOfId: 'a' }),
    row('c', { dedupeKey: null, duplicateOfId: 'a' }),
  ]);
  assert.deepEqual(plan.changes, [
    { id: 'a', duplicateOfId: 'b' },
    { id: 'b', duplicateOfId: null },
    { id: 'c', duplicateOfId: null },
  ]);
});

test('skips an exempt row and plans nothing for links already in place', () => {
  assert.deepEqual(planDuplicateLinks([row('a', { dedupeExempt: true }), row('b')]).changes, []);
  assert.deepEqual(planDuplicateLinks([row('a'), row('b', { dedupeExempt: true }), row('c', { duplicateOfId: 'a' })]), { changes: [], ambiguous: [] });
});

const LEVER = 'https://jobs.lever.co/palantir/7d69cf8a-06fd-4f05-bd84-27149db29c4d';
const ASHBY = 'https://jobs.ashbyhq.com/skydio/79fdda46-4ff5-42c7-b208-55f2084cdb8c';
const ORACLE = 'https://eluq.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites';

test('reads one posting identity from the Lever, Ashby, Greenhouse and Oracle URL forms', () => {
  const lever = 'jobs.lever.co/palantir/7d69cf8a-06fd-4f05-bd84-27149db29c4d';
  assert.equal(postingIdentity(LEVER), lever);
  assert.equal(postingIdentity(`${LEVER}/apply?utm_source=freehire.me`), lever);
  assert.equal(postingIdentity('HTTPS://Jobs.Lever.co/Palantir/7D69CF8A-06FD-4F05-BD84-27149DB29C4D/'), lever);

  const ashby = 'jobs.ashbyhq.com/skydio/79fdda46-4ff5-42c7-b208-55f2084cdb8c';
  assert.equal(postingIdentity(`${ASHBY}?utm_source=freehire.me`), ashby);
  assert.equal(postingIdentity(`${ASHBY}/application`), ashby);

  const greenhouse = 'greenhouse.io/stripe/8194291';
  assert.equal(postingIdentity('https://job-boards.greenhouse.io/stripe/jobs/8194291?gh_src=x'), greenhouse);
  assert.equal(postingIdentity('https://boards.greenhouse.io/stripe/jobs/8194291/'), greenhouse);

  const oracle = 'eluq.fa.us2.oraclecloud.com/hcmui/246817';
  assert.equal(postingIdentity(`${ORACLE}/jobsearch/job/246817?utm_source=freehire.me`), oracle);
  assert.equal(postingIdentity(`${ORACLE}/CX_1/job/246817`), oracle);
  assert.notEqual(postingIdentity(`${ORACLE}/CX_1/job/246541`), oracle);
  // One job number on two hosts is not one posting.
  assert.notEqual(postingIdentity('https://iawmqy.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/careers/job/246817'), oracle);
});

test('reads a Greenhouse posting on an employer page from gh_jid and the site', () => {
  const stripe = 'stripe.com?gh_jid=8194291';
  assert.equal(postingIdentity('https://stripe.com/jobs/search?gh_jid=8194291'), stripe);
  assert.equal(postingIdentity('https://www.stripe.com/jobs/listing/data-analyst/8194291?utm_source=freehire.me&gh_jid=8194291'), stripe);
  // The page names no board, so it is not tied to the posting on the Greenhouse host.
  assert.notEqual(postingIdentity('https://job-boards.greenhouse.io/stripe/jobs/8194291'), stripe);
  assert.equal(postingIdentity('https://stripe.com/jobs/search?gh_jid=abc'), null);
});

test('gives no posting identity to a URL with no known form', () => {
  for (const url of [
    'https://jobs.lever.co/palantir',
    'https://jobs.lever.co/palantir/not-a-posting-id',
    'https://jobs.ashbyhq.com/skydio/form/79fdda46-4ff5-42c7-b208-55f2084cdb8c',
    'https://job-boards.greenhouse.io/stripe',
    'https://careers-geosyntec.icims.com/jobs/4521/engineer/job',
    'https://xjobs.brassring.com/TGnewUI/Search/home/HomeWithPreLoad?partnerid=26144&siteid=5496&PageType=JobDetails&jobid=771478',
    'https://recruiting2.ultipro.com/pap1001/JobBoard/7297d137-c573-4bf4-8ab4-09ad7dac6ec8/OpportunityDetail?opportunityId=21c3e8e0-04ef-43b9-90b7-72f5764479c7',
    'not a url',
  ]) assert.equal(postingIdentity(url), null, url);
});

test('links a Freehire row and an ats-boards row of one posting, although they are on one board', () => {
  const early = new Date('2026-10-01T00:00:00.000Z');
  const plan = planDuplicateLinks([
    row('ashby-ats', { applicationUrl: ASHBY }),
    row('ashby-freehire', { applicationUrl: `${ASHBY}?utm_source=freehire.me`, title: 'Software Engineer Intern – Summer 2027', firstSeenAt: early }),
    row('ashby-ats-2', { title: 'Software Engineer Intern - Summer 2027', applicationUrl: ASHBY }),
    row('lever-ats', { dedupeKey: 'key-b', applicationUrl: LEVER }),
    row('lever-freehire', { dedupeKey: 'key-b', applicationUrl: `${LEVER}/apply?utm_source=freehire.me` }),
  ]);
  assert.deepEqual(plan, {
    changes: [
      // The Ashby row with another title is not this posting. It has the same key and the same board, so it is ambiguous.
      { id: 'ashby-ats-2', duplicateOfId: 'ashby-freehire' },
      { id: 'lever-freehire', duplicateOfId: 'lever-ats' },
    ],
    ambiguous: [{ dedupeKey: 'key-a', ids: ['ashby-ats', 'ashby-freehire'] }],
  });
});

test('still links a Greenhouse posting to its copy on the employer page through the key', () => {
  const plan = planDuplicateLinks([
    row('freehire', { applicationUrl: 'https://job-boards.greenhouse.io/stripe/jobs/8194291?utm_source=freehire.me' }),
    row('ats', { applicationUrl: 'https://stripe.com/jobs/search?gh_jid=8194291' }),
    row('ats-again', { applicationUrl: 'https://www.stripe.com/jobs/search?gh_jid=8194291' }),
  ]);
  assert.deepEqual(plan, { changes: [{ id: 'freehire', duplicateOfId: 'ats' }, { id: 'ats-again', duplicateOfId: 'ats' }], ambiguous: [] });
});

test('links the rows of one Oracle posting under different organization names, and its copy on another board', () => {
  const title = 'PHARMACY/PHARMACIST INTERN STORE 364';
  const plan = planDuplicateLinks([
    row('kroger', { title, dedupeKey: 'key-kroger', applicationUrl: `${ORACLE}/jobsearch/job/246817?utm_source=freehire.me` }),
    row('kroger-co', { title, dedupeKey: 'key-kroger-co', applicationUrl: `${ORACLE}/CX_1/job/246817?utm_source=freehire.me` }),
    row('phenom', { title, dedupeKey: 'key-kroger-co', applicationUrl: 'https://kroger.phenompro.com/us/en/job/KROGUS246817' }),
    // Another job number is another posting, and its key matches no row here.
    row('other', { title: 'GRADUATE INTERN PHARMACIST', dedupeKey: 'key-other', applicationUrl: `${ORACLE}/CX_1/job/246541` }),
  ]);
  assert.deepEqual(plan, {
    changes: [{ id: 'kroger-co', duplicateOfId: 'kroger' }, { id: 'phenom', duplicateOfId: 'kroger' }],
    ambiguous: [],
  });
});

test('keeps two jobs on one board with one title and different ids ambiguous, and links each to its own copy', () => {
  const board = 'https://jobs.lever.co/acme';
  const [first, second] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
  const plan = planDuplicateLinks([
    row('a', { applicationUrl: `${board}/${first}` }),
    row('b', { applicationUrl: `${board}/${second}` }),
    row('a-freehire', { applicationUrl: `${board}/${first}/apply` }),
    row('b-freehire', { applicationUrl: `${board}/${second}/apply`, firstSeenAt: new Date('2026-10-01T00:00:00.000Z') }),
    row('elsewhere', { duplicateOfId: 'a' }),
  ]);
  assert.deepEqual(plan.ambiguous, [{ dedupeKey: 'key-a', ids: ['a', 'b-freehire', 'elsewhere'] }]);
  assert.deepEqual(plan.changes, [
    { id: 'b', duplicateOfId: 'b-freehire' },
    { id: 'a-freehire', duplicateOfId: 'a' },
    { id: 'elsewhere', duplicateOfId: null },
  ]);
});

test('does not merge one posting identity under two titles, or a row without a key', () => {
  const plan = planDuplicateLinks([
    row('a', { applicationUrl: LEVER }),
    row('b', { title: 'Data Analyst Intern', dedupeKey: 'key-b', applicationUrl: LEVER }),
    row('c', { dedupeKey: null, applicationUrl: LEVER }),
    row('d', { dedupeExempt: true, applicationUrl: LEVER }),
  ]);
  assert.deepEqual(plan, { changes: [], ambiguous: [] });
});

test('reads the URL itself as the identity when it carries an id, without utm_*, fragment, trailing slash or host case', () => {
  const paylocity = 'recruiting.paylocity.com/Recruiting/Jobs/Details/2969291';
  assert.equal(sameUrlIdentity('https://recruiting.paylocity.com/Recruiting/Jobs/Details/2969291'), paylocity);
  assert.equal(sameUrlIdentity('https://Recruiting.Paylocity.com/Recruiting/Jobs/Details/2969291/?utm_source=freehire.me&UTM_medium=x#apply'), paylocity);
  // Another query parameter is part of the posting: BrassRing names the job in jobid.
  const brassring = 'https://xjobs.brassring.com/TGnewUI/Search/home/HomeWithPreLoad?partnerid=26144&siteid=5496&PageType=JobDetails&jobid=';
  assert.notEqual(sameUrlIdentity(`${brassring}771478`), sameUrlIdentity(`${brassring}771598`));
  // The path keeps its case.
  assert.notEqual(sameUrlIdentity('https://recruiting.paylocity.com/recruiting/jobs/details/2969291'), paylocity);
  for (const url of ['https://acme.com', 'https://acme.com/?page=2', 'https://acme.com/?utm_source=freehire.me', 'https://acme.com/careers/', 'https://acme.com/jobs?utm_campaign=2027', 'not a url']) {
    assert.equal(sameUrlIdentity(url), null, url);
  }
});

// Two rows of one posting under two organization names, as Freehire stores them: two keys, one URL, one board.
const linksAcrossNames = (url: string, title = 'Accounting Intern') => assert.deepEqual(planDuplicateLinks([
  row('a', { title, dedupeKey: 'key-a', applicationUrl: `${url}?utm_source=freehire.me` }),
  row('b', { title, dedupeKey: 'key-b', applicationUrl: url }),
]), { changes: [{ id: 'b', duplicateOfId: 'a' }], ambiguous: [] });

test('links one Paylocity posting under two organization names by its URL', () => {
  linksAcrossNames('https://recruiting.paylocity.com/Recruiting/Jobs/Details/2969291');
});

test('links one Hireology posting under two organization names by its URL', () => {
  linksAcrossNames('https://careers.hireology.com/acmeautogroup/1234567/description');
});

test('links one Pinpoint posting under two organization names by its URL', () => {
  linksAcrossNames('https://acme.pinpointhq.com/en/postings/6f1c2b9e-3d4a-4b5c-8e7f-0a1b2c3d4e5f');
});

test('links one Roche posting stored with and without a trailing slash, which made it ambiguous', () => {
  const url = 'https://careers.roche.com/global/en/job/ROCHGLOBAL202610126493EXTERNALENGLOBAL';
  assert.deepEqual(planDuplicateLinks([
    row('slash', { title: 'Intern - Site Services/Admin assistant/Event Management', applicationUrl: `${url}/?utm_source=freehire.me` }),
    row('plain', { title: 'Intern- [Site Services/Admin assistant/ Event Management]', applicationUrl: `${url}?utm_source=freehire.me` }),
  ]), { changes: [{ id: 'slash', duplicateOfId: 'plain' }], ambiguous: [] });
});

test('keeps one title in two cities on a generic careers URL apart', () => {
  // One organization and title, so the keys differ only by the city.
  for (const url of ['https://acme.com/careers', 'https://acme.com/']) {
    assert.deepEqual(planDuplicateLinks([
      row('austin', { dedupeKey: 'key-austin', applicationUrl: url }),
      row('denver', { dedupeKey: 'key-denver', applicationUrl: url }),
    ]), { changes: [], ambiguous: [] }, url);
  }
  // A page with a digit that rows with two titles share is a careers page too.
  const page = 'https://acme.com/careers/2027-internships';
  assert.deepEqual(planDuplicateLinks([
    row('austin', { dedupeKey: 'key-austin', applicationUrl: page }),
    row('denver', { dedupeKey: 'key-denver', applicationUrl: page }),
    row('cashier', { title: 'Cashier Intern', dedupeKey: 'key-cashier', applicationUrl: page }),
  ]), { changes: [], ambiguous: [] });
});
