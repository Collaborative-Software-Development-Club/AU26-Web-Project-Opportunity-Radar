import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dedupeStoredRows, loadOpportunities, recheckFreehire, unlinkDuplicate, type DedupeStore, type OpportunityStore, type RecheckStore,
  type StoredDedupeRow,
} from '../src/pipeline/persist';
import { dedupeKey, type DedupeRow } from '../src/pipeline/dedupe';
import {
  normalizeFreehire, normalizeGrantsGovOpportunity, normalizeScholarships360, type NormalizedOpportunity,
} from '../src/pipeline/normalize';
import type { FreehireJob } from '../src/sources/freehire';
import { readFileSync } from 'node:fs';

// For stores whose test has no keyed rows.
const noDedupe: Pick<OpportunityStore, 'listDedupeRows' | 'applyDuplicateLinks' | 'listActiveExternalIds' | 'close'> = {
  async listDedupeRows() { return []; },
  async applyDuplicateLinks() {},
  async listActiveExternalIds() { return []; },
  async close() { return 0; },
};

test('loadOpportunities is repeatable, preserves first-seen time, and isolates failures', async () => {
  const rows = new Map<string, { id: string; firstSeenAt: Date; verifiedAt: Date }>();
  let nextId = 0;
  const store: OpportunityStore = {
    async ensureOrganization() { throw new Error('grants have no organization'); },
    async upsert(record, now) {
      const existing = rows.get(record.externalId);
      if (existing) {
        existing.verifiedAt = now;
        return { id: existing.id, inserted: false };
      }
      const id = String(++nextId);
      rows.set(record.externalId, { id, firstSeenAt: now, verifiedAt: now });
      return { id, inserted: true };
    },
    async attachCategory(opportunityId) {
      if (opportunityId === '2') throw new Error('simulated category failure');
    },
    async replaceLocations() {},
    async replaceFields() {},
    async replaceEducationLevels() {},
    async setCompensation() {},
    async expireOverdue() { return 0; },
    ...noDedupe,
  };
  const valid = normalizeGrantsGovOpportunity({ id: 'a', title: 'A' });
  const fails = normalizeGrantsGovOpportunity({ id: 'b', title: 'B' });
  const firstSeen = new Date('2026-09-01T00:00:00.000Z');
  const lastSeen = new Date('2026-09-30T00:00:00.000Z');

  const first = await loadOpportunities('grants-gov', [valid, fails], store, firstSeen);
  const second = await loadOpportunities('grants-gov', [valid], store, lastSeen);

  assert.deepEqual(first, { inserted: 1, updated: 0, failed: 1 });
  assert.deepEqual(second, { inserted: 0, updated: 1, failed: 0 });
  assert.equal(rows.size, 2);
  assert.equal(rows.get('a')?.firstSeenAt, firstSeen);
  assert.equal(rows.get('a')?.verifiedAt, lastSeen);
});

test('loadOpportunities expires overdue rows for its source even when there are no records', async () => {
  const expiredSources: string[] = [];
  const store: OpportunityStore = {
    async ensureOrganization() { throw new Error('ensureOrganization should not run'); },
    async upsert() { throw new Error('upsert should not run'); },
    async attachCategory() {},
    async replaceLocations() {},
    async replaceFields() {},
    async replaceEducationLevels() {},
    async setCompensation() {},
    async expireOverdue(sourceName) {
      expiredSources.push(sourceName);
      return 3;
    },
    ...noDedupe,
  };

  const result = await loadOpportunities('scholarships360', [], store);

  assert.deepEqual(expiredSources, ['scholarships360']);
  assert.deepEqual(result, { inserted: 0, updated: 3, failed: 0 });
});

test('loadOpportunities links each record to its own category and keeps pay text', async () => {
  const calls: string[] = [];
  const store: OpportunityStore = {
    async ensureOrganization() { throw new Error('these sources have no organization'); },
    async upsert(record) { return { id: record.externalId, inserted: true }; },
    async attachCategory(id, category) { calls.push(`${id}:category:${category.slug}`); },
    async replaceLocations() { throw new Error('these sources have no locations'); },
    async replaceFields() { throw new Error('these sources have no fields'); },
    async replaceEducationLevels() { throw new Error('these sources have no education levels'); },
    async setCompensation(id, compensation) { calls.push(`${id}:pay:${JSON.stringify(compensation)}`); },
    async expireOverdue() { return 0; },
    ...noDedupe,
  };
  const grant = normalizeGrantsGovOpportunity({ id: 'g1', title: 'Grant' });
  const scholarship = normalizeScholarships360({
    sourceType: 'scrape', sourceName: 'scholarships360', sourceUrl: 'https://example.test/list',
    externalId: 'a'.repeat(64), title: 'Scholarship', applicationUrl: 'https://example.test/s', compensation: '$500',
  });

  await loadOpportunities('mixed', [grant, scholarship], store);

  assert.deepEqual(calls, ['g1:category:grant', `${'a'.repeat(64)}:category:scholarship`, `${'a'.repeat(64)}:pay:{"rawText":"$500"}`]);
});

test('loadOpportunities links a Freehire job to its organization, locations, fields, education levels and structured pay', async () => {
  const jobs = JSON.parse(readFileSync(new URL('./fixtures/freehire-jobs.json', import.meta.url), 'utf8')) as FreehireJob[];
  const calls: unknown[] = [];
  const store: OpportunityStore = {
    async ensureOrganization(organization) { calls.push(['org', organization]); return { id: 'org-1', name: organization.name }; },
    async upsert(record, _now, organizationId) { calls.push(['upsert', record.workMode, organizationId]); return { id: 'opp-1', inserted: true }; },
    async attachCategory(id, category) { calls.push(['category', id, category.slug]); },
    async replaceLocations(id, locations) { calls.push(['locations', id, locations]); },
    async replaceFields(id, fields) { calls.push(['fields', id, fields]); },
    async replaceEducationLevels(id, levels) { calls.push(['education', id, levels]); },
    async setCompensation(id, compensation) { calls.push(['pay', id, compensation]); },
    async expireOverdue() { return 0; },
    ...noDedupe,
  };

  // The text names two levels; the fixture's education_level (phd) adds the third.
  const job = { ...jobs[4]!, enrichment: { ...(jobs[4]!.enrichment as object), requirements: [{ text: 'Pursuing a BS or MS in Engineering' }] } };
  await loadOpportunities('freehire', [normalizeFreehire({ kind: 'internship', job })], store);

  assert.deepEqual(calls, [
    ['org', { name: 'SharkNinja', slug: 'sharkninja' }],
    ['upsert', 'hybrid', 'org-1'],
    ['category', 'opp-1', 'internship'],
    ['locations', 'opp-1', [{ city: 'Needham', stateRegion: 'Massachusetts', country: 'United States', countryCode: 'US' }]],
    ['fields', 'opp-1', [{ slug: 'business', name: 'Business' }]],
    ['education', 'opp-1', ['Bachelor', 'Master', 'PhD']],
    ['pay', 'opp-1', {
      compensationType: 'pay', isPaid: true, minAmount: '26.00', maxAmount: '35.00', currency: 'USD', period: 'hour', rawText: '$26–$35/hour',
    }],
  ]);
});

const eindhoven = [{ city: 'Eindhoven', stateRegion: null, country: 'Netherlands', countryCode: 'NL' }];
const BOARDS = { greenhouse: 'https://job-boards.greenhouse.io/philips/jobs/', lever: 'https://jobs.lever.co/philips/' };

test('loadOpportunities writes the dedupe key from the stored organization name and links the planned duplicates', async () => {
  const organizations = new Map<string, string>();
  const rows = new Map<string, DedupeRow>();
  const store: OpportunityStore = {
    // Like the database: the first name stored for a slug stays.
    async ensureOrganization({ name, slug }) {
      if (!organizations.has(slug)) organizations.set(slug, name);
      return { id: slug, name: organizations.get(slug)! };
    },
    async upsert(record, now, _organizationId, key) {
      const id = record.externalId;
      rows.set(id, {
        id, title: record.title, dedupeKey: key, applicationUrl: record.applicationUrl, status: record.status, firstSeenAt: now,
        duplicateOfId: null, dedupeExempt: false,
      });
      return { id, inserted: true };
    },
    async attachCategory() {},
    async replaceLocations() {},
    async setCompensation() {},
    async expireOverdue() { return 0; },
    async listDedupeRows() { return [...rows.values()]; },
    async applyDuplicateLinks(changes) {
      for (const { id, duplicateOfId } of changes) rows.get(id)!.duplicateOfId = duplicateOfId;
    },
    async replaceFields() {},
    async replaceEducationLevels() {},
    async listActiveExternalIds() { return []; },
    async close() { return 0; },
  };
  const posting = (externalId: string, name: string, slug: string, board: keyof typeof BOARDS, title = 'Software Engineer Intern'): NormalizedOpportunity => ({
    ...normalizeGrantsGovOpportunity({ id: externalId, title }),
    applicationUrl: `${BOARDS[board]}${externalId}`, organization: { name, slug }, locations: eindhoven,
  });

  const counts = await loadOpportunities('freehire', [
    posting('a', 'Philips', 'philips', 'greenhouse'),
    posting('b', 'Royal Philips', 'royal-philips', 'lever'),
    posting('c', 'Philips Careers Portal', 'philips', 'lever', 'Data Analyst Intern'),
    normalizeGrantsGovOpportunity({ id: 'grant', title: 'Software Engineer Intern' }),
  ], store);

  assert.match(rows.get('a')!.dedupeKey ?? '', /^[0-9a-f]{64}$/);
  assert.equal(rows.get('b')!.dedupeKey, rows.get('a')!.dedupeKey);
  assert.equal(rows.get('c')!.dedupeKey, dedupeKey({ title: 'Data Analyst Intern', organization: { name: 'Philips' }, locations: eindhoven }));
  assert.equal(rows.get('grant')!.dedupeKey, null);
  assert.deepEqual([...rows.values()].map(row => [row.id, row.duplicateOfId]), [['a', null], ['b', 'a'], ['c', null], ['grant', null]]);
  // The link counts as an update, like an expired row.
  assert.deepEqual(counts, { inserted: 4, updated: 1, failed: 0 });
});

test('the dedupe command reports a dry run, applies on request, and --unlink exempts a row for good', async () => {
  const stored = (id: string, organization: string, board: string, title = 'Software Engineer Intern'): StoredDedupeRow => ({
    id, title, organization: { name: organization }, locations: eindhoven, applicationUrl: `https://${board}/${id}`,
    dedupeKey: null, status: 'active', firstSeenAt: new Date('2026-11-01T00:00:00.000Z'), duplicateOfId: null, dedupeExempt: false,
  });
  const rows = [
    stored('a', 'Philips', 'job-boards.greenhouse.io/philips'),
    stored('b', 'Royal Philips', 'jobs.lever.co/philips'),
    stored('c', 'Signify', 'jobs.lever.co/signify'),
    stored('d', 'Acme', 'jobs.lever.co/acme', 'Data Analyst'),
    stored('e', 'Acme Inc.', 'jobs.lever.co/acme', 'Data Analyst'),
  ];
  const find = (id: string) => rows.find(row => row.id === id)!;
  // Mirrors the database store.
  const store: DedupeStore = {
    async listStoredRows() { return rows.map(row => ({ ...row })); },
    async setDedupeKeys(changes) { for (const change of changes) find(change.id).dedupeKey = change.dedupeKey; },
    async applyDuplicateLinks(changes) { for (const change of changes) find(change.id).duplicateOfId = change.duplicateOfId; },
    async exemptFromDedupe(id) {
      const row = rows.find(candidate => candidate.id === id);
      if (!row) return false;
      Object.assign(row, { duplicateOfId: null, dedupeExempt: true });
      for (const other of rows) if (other.duplicateOfId === id) other.duplicateOfId = null;
      return true;
    },
  };
  const described = (id: string) => ({ id, title: find(id).title, organization: find(id).organization!.name, applicationUrl: find(id).applicationUrl });

  const dryRun = await dedupeStoredRows(false, store);
  assert.deepEqual(dryRun, {
    applied: false,
    rows: 5,
    keysChanged: 5,
    linked: [{ ...described('b'), duplicateOf: described('a') }],
    unlinked: [],
    // Two rows on one board: a person needs every row's details to judge them.
    ambiguous: [[described('d'), described('e')]],
    nearMisses: [{ title: 'Software Engineer Intern', organizations: ['Royal Philips', 'Signify'] }],
  });
  assert.ok(rows.every(row => row.dedupeKey === null && row.duplicateOfId === null), 'a dry run writes nothing');

  assert.deepEqual((await dedupeStoredRows(true, store)).linked, dryRun.linked);
  assert.equal(find('b').duplicateOfId, 'a');
  const again = await dedupeStoredRows(true, store);
  assert.deepEqual([again.keysChanged, again.linked, again.unlinked], [0, [], []]);

  await unlinkDuplicate('b', store);
  assert.deepEqual([find('b').duplicateOfId, find('b').dedupeExempt], [null, true]);
  assert.deepEqual((await dedupeStoredRows(true, store)).linked, []);
  assert.equal(find('b').duplicateOfId, null);
  await assert.rejects(unlinkDuplicate('missing', store), /No opportunity has the id missing/);
});

test('recheckFreehire only reports without apply, and with it closes, fills deadlines and expires', async () => {
  const now = new Date('2026-12-02T00:00:00Z');
  const calls: string[] = [];
  const store: RecheckStore = {
    async listActiveExternalIds(source) { calls.push(`list ${source}`); return ['open', 'dated', 'closed', 'gone', 'stale', 'broken']; },
    async close(_source, ids) { calls.push(`close ${ids.join(',')}`); return ids.length; },
    async setDeadlines(_source, deadlines) {
      calls.push(`deadlines ${deadlines.map(({ externalId, applicationDeadline }) => `${externalId}=${applicationDeadline.toISOString()}`).join(',')}`);
    },
    async expireOverdue() { calls.push('expire'); return 0; },
  };
  const seen = '2026-12-01T00:00:00Z';
  const jobs: Record<string, FreehireJob | null> = {
    open: { last_seen_at: seen, posted_at: '2026-11-20T00:00:00Z', description: '<p>Applications are reviewed on a rolling basis.</p>' },
    dated: { last_seen_at: seen, posted_at: '2026-11-20T00:00:00Z', description: '<p>Apply by December 15, 2026.</p>' },
    closed: { closed_at: '2026-11-25T00:00:00Z', last_seen_at: seen },
    gone: null,
    stale: { last_seen_at: '2026-11-10T00:00:00Z' },
  };
  const fetchJob = async (slug: string) => {
    if (slug === 'broken') throw new Error('HTTP 500 Internal Server Error');
    return jobs[slug] ?? null;
  };

  const dryRun = await recheckFreehire(fetchJob, false, store, now);
  assert.deepEqual(dryRun, {
    applied: false,
    checked: 6,
    failed: 1,
    toClose: { goneFromFreehire: 1, closedOnFreehire: 1, notSeenFor14Days: 1 },
    deadlinesFound: 1,
    closed: 0,
    expired: 0,
  });
  assert.deepEqual(calls, ['list freehire']);

  calls.length = 0;
  assert.equal((await recheckFreehire(fetchJob, true, store, now)).closed, 3);
  assert.deepEqual(calls, ['list freehire', 'close gone,closed,stale', 'deadlines dated=2026-12-15T23:59:59.999Z', 'expire']);
});
