import assert from 'node:assert/strict';
import test from 'node:test';
import { boardKey, dedupeKey, organizationKey, planDuplicateLinks, type DedupeInput, type DedupeRow } from '../src/pipeline/dedupe';

const eindhoven = [{ city: 'Eindhoven', stateRegion: null, country: 'Netherlands', countryCode: 'NL' }];
const austin = [{ city: 'Austin', stateRegion: 'Texas', country: 'United States', countryCode: 'US' }];
const job = (organization: string | null, title: string, locations: DedupeInput['locations'] = austin): DedupeInput => ({
  title,
  organization: organization === null ? null : { name: organization },
  locations,
});

const row = (id: string, overrides: Partial<DedupeRow> = {}): DedupeRow => ({
  id,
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
