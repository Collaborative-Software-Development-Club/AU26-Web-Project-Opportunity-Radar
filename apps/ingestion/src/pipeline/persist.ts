import { and, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import {
	dedupeKey, locationKey, organizationKey, planDuplicateLinks, titleKey,
	type DedupeInput, type DedupeRow, type DuplicateLinkChange,
} from './dedupe';
import { checkFreehireJob, type NormalizedCompensation, type NormalizedField, type NormalizedLocation, type NormalizedOpportunity, type NormalizedOrganization } from './normalize';
import { FREEHIRE_SOURCE_NAME, type FreehireJob } from '../sources/freehire';

// `closed` is set only for a source that says which boards it read completely.
export type LoadCounts = { inserted: number; updated: number; failed: number; closed?: number };

export type CompensationWrite = Partial<NormalizedCompensation> & { rawText: string | null };

export type OpportunityStore = {
	// Returns the stored name too: the dedupe key uses it, so the loader and the dedupe command compute the same key.
	ensureOrganization(organization: NormalizedOrganization): Promise<{ id: string; name: string }>;
	upsert(opportunity: NormalizedOpportunity, now: Date, organizationId: string | undefined, dedupeKey: string | null): Promise<{ id: string; inserted: boolean }>;
	attachCategory(opportunityId: string, category: NormalizedOpportunity['category']): Promise<void>;
	replaceLocations(opportunityId: string, locations: NormalizedLocation[]): Promise<void>;
	replaceFields(opportunityId: string, fields: NormalizedField[]): Promise<void>;
	replaceEducationLevels(opportunityId: string, levelNames: string[]): Promise<void>;
	setCompensation(opportunityId: string, compensation: CompensationWrite, now: Date): Promise<void>;
	expireOverdue(sourceName: string, now: Date): Promise<number>;
	listActiveExternalIds(sourceName: string): Promise<string[]>;
	// Marks the active rows with these external ids closed and returns how many it changed.
	close(sourceName: string, externalIds: string[], now: Date): Promise<number>;
	// Every row that has a dedupe key or a link.
	listDedupeRows(): Promise<DedupeRow[]>;
	applyDuplicateLinks(changes: DuplicateLinkChange[]): Promise<void>;
};

// A row with the stored parts of its key. Only the dedupe command reads these.
export type StoredDedupeRow = DedupeRow & Required<DedupeInput>;

export type DedupeStore = Pick<OpportunityStore, 'applyDuplicateLinks'> & {
	listStoredRows(): Promise<StoredDedupeRow[]>;
	setDedupeKeys(changes: { id: string; dedupeKey: string | null }[]): Promise<void>;
	// False when no row has the id.
	exemptFromDedupe(id: string): Promise<boolean>;
};

export type RecheckStore = Pick<OpportunityStore, 'listActiveExternalIds' | 'close' | 'expireOverdue'> & {
	setDeadlines(sourceName: string, deadlines: { externalId: string; applicationDeadline: Date }[], now: Date): Promise<void>;
};

async function createDatabaseStore(): Promise<OpportunityStore & DedupeStore & RecheckStore> {
	const {
		db, categories, educationLevels, fields, locations, opportunityCategories, opportunityCompensation, opportunityEducationLevels,
		opportunityFields, opportunityLocations, opportunities, organizations,
	} = await import('@radar/database');
	// shortcut: one statement per row in a single transaction, fine for a few thousand rows; split it if Neon rejects the request size.
	const batch = async (statements: BatchItem<'pg'>[]) => {
		if (statements.length) await db.batch(statements as [BatchItem<'pg'>, ...BatchItem<'pg'>[]]);
	};
	return {
		async ensureOrganization({ name, slug }) {
			const columns = { id: organizations.id, name: organizations.name };
			const find = async () => (await db.select(columns).from(organizations)
				.where(eq(organizations.slug, slug)).limit(1))[0];
			const row = await find()
				?? (await db.insert(organizations).values({ name, slug }).onConflictDoNothing({ target: organizations.slug })
					.returning(columns))[0]
				?? await find();
			if (!row) throw new Error(`Could not ensure the ${slug} organization row.`);
			return row;
		},

		async upsert({
			category: _category, compensationText: _compensationText, organization: _organization, locations: _locations,
			fields: _fields, educationLevels: _educationLevels, compensation: _compensation, ...opportunity
		}, now, organizationId, key) {
			const existing = await db.select({ id: opportunities.id }).from(opportunities)
				.where(and(
					eq(opportunities.sourceName, opportunity.sourceName),
					eq(opportunities.externalId, opportunity.externalId),
				)).limit(1);

			const [row] = await db.insert(opportunities).values({
				...opportunity,
				organizationId,
				dedupeKey: key,
				firstSeenAt: now,
				lastVerifiedAt: now,
				updatedAt: now,
			}).onConflictDoUpdate({
				target: [opportunities.sourceName, opportunities.externalId],
				targetWhere: sql`${opportunities.sourceName} IS NOT NULL AND ${opportunities.externalId} IS NOT NULL`,
				set: {
					title: opportunity.title,
					slug: opportunity.slug,
					summary: opportunity.summary,
					description: opportunity.description,
					applicationUrl: opportunity.applicationUrl,
					sourceUrl: opportunity.sourceUrl,
					applicationDeadline: opportunity.applicationDeadline,
					sourceType: opportunity.sourceType,
					postedAt: opportunity.postedAt,
					status: opportunity.status,
					dedupeKey: key,
					// Only sources that supply these overwrite them; undefined keeps what is stored.
					...(organizationId === undefined ? {} : { organizationId }),
					...(opportunity.workMode === undefined ? {} : { workMode: opportunity.workMode }),
					lastVerifiedAt: now,
					updatedAt: now,
				},
			}).returning({ id: opportunities.id });

			if (!row) throw new Error('Database did not return the persisted opportunity.');
			return { id: row.id, inserted: existing.length === 0 };
		},

		async attachCategory(opportunityId, { slug, name }) {
			const findId = async () => (await db.select({ id: categories.id }).from(categories)
				.where(eq(categories.slug, slug)).limit(1))[0]?.id;
			// Look up before inserting: a conflicting INSERT still burns a smallserial id, so inserting per record ran ids into the thousands.
			// The second lookup covers another run creating the category between our lookup and insert.
			const categoryId = await findId()
				?? (await db.insert(categories).values({ name, slug })
					.onConflictDoNothing({ target: categories.slug })
					.returning({ id: categories.id }))[0]?.id
				?? await findId();
			if (categoryId === undefined) throw new Error(`Could not ensure the ${slug} category lookup row.`);

			await db.insert(opportunityCategories).values({ opportunityId, categoryId }).onConflictDoNothing();
		},

		async replaceLocations(opportunityId, wanted) {
			const ids = new Set<string>();
			for (const location of wanted) {
				const match = (column: typeof locations.city | typeof locations.stateRegion | typeof locations.countryCode, value: string | null) =>
					value === null ? isNull(column) : eq(column, value);
				// shortcut: locations has no unique key, so two concurrent runs could each insert the same place; add one if ingest runs in parallel.
				const existing = (await db.select({ id: locations.id }).from(locations).where(and(
					match(locations.city, location.city),
					match(locations.stateRegion, location.stateRegion),
					match(locations.countryCode, location.countryCode),
					eq(locations.country, location.country),
				)).limit(1))[0]?.id;
				ids.add(existing ?? (await db.insert(locations).values(location).returning({ id: locations.id }))[0]!.id);
			}
			// Replace rather than append, so a posting that drops a city stops matching it.
			await db.delete(opportunityLocations).where(eq(opportunityLocations.opportunityId, opportunityId));
			if (ids.size) {
				await db.insert(opportunityLocations).values([...ids].map(locationId => ({ opportunityId, locationId })))
					.onConflictDoNothing();
			}
		},

		async replaceFields(opportunityId, wanted) {
			const ids = new Set<number>();
			for (const { slug, name } of wanted) {
				const findId = async () => (await db.select({ id: fields.id }).from(fields).where(eq(fields.slug, slug)).limit(1))[0]?.id;
				const id = await findId()
					?? (await db.insert(fields).values({ name, slug }).onConflictDoNothing().returning({ id: fields.id }))[0]?.id
					?? await findId();
				if (id === undefined) throw new Error(`Could not ensure the ${slug} field lookup row.`);
				ids.add(id);
			}
			await db.delete(opportunityFields).where(eq(opportunityFields.opportunityId, opportunityId));
			if (ids.size) await db.insert(opportunityFields).values([...ids].map(fieldId => ({ opportunityId, fieldId })));
		},

		async replaceEducationLevels(opportunityId, names) {
			const ids = new Set<number>();
			for (const name of names) {
				// education_levels has no slug, so the row is found by its unique name.
				const findId = async () => (await db.select({ id: educationLevels.id }).from(educationLevels)
					.where(eq(educationLevels.name, name)).limit(1))[0]?.id;
				const id = await findId()
					?? (await db.insert(educationLevels).values({ name }).onConflictDoNothing().returning({ id: educationLevels.id }))[0]?.id
					?? await findId();
				if (id === undefined) throw new Error(`Could not ensure the ${name} education level lookup row.`);
				ids.add(id);
			}
			await db.delete(opportunityEducationLevels).where(eq(opportunityEducationLevels.opportunityId, opportunityId));
			if (ids.size) {
				await db.insert(opportunityEducationLevels).values([...ids].map(educationLevelId => ({ opportunityId, educationLevelId })));
			}
		},

		async setCompensation(opportunityId, compensation, now) {
			await db.insert(opportunityCompensation).values({ opportunityId, ...compensation })
				.onConflictDoUpdate({ target: opportunityCompensation.opportunityId, set: { ...compensation, updatedAt: now } });
		},

		async expireOverdue(sourceName, now) {
			const rows = await db.update(opportunities).set({ status: 'expired', updatedAt: now })
				.where(and(
					eq(opportunities.sourceName, sourceName),
					eq(opportunities.status, 'active'),
					lt(opportunities.applicationDeadline, now),
				)).returning({ id: opportunities.id });
			return rows.length;
		},

		async listActiveExternalIds(sourceName) {
			const rows = await db.select({ externalId: opportunities.externalId }).from(opportunities)
				.where(and(eq(opportunities.sourceName, sourceName), eq(opportunities.status, 'active'), isNotNull(opportunities.externalId)));
			return rows.map(row => row.externalId!);
		},

		async close(sourceName, externalIds, now) {
			// shortcut: one statement with every id, fine for the few thousand rows of one source; split it if Postgres rejects the parameter count.
			const rows = await db.update(opportunities).set({ status: 'closed', updatedAt: now })
				.where(and(
					eq(opportunities.sourceName, sourceName),
					eq(opportunities.status, 'active'),
					inArray(opportunities.externalId, externalIds),
				)).returning({ id: opportunities.id });
			return rows.length;
		},

		async listDedupeRows() {
			const rows = await db.select({
				id: opportunities.id, title: opportunities.title, dedupeKey: opportunities.dedupeKey,
				applicationUrl: opportunities.applicationUrl, status: opportunities.status, firstSeenAt: opportunities.firstSeenAt,
				duplicateOfId: opportunities.duplicateOfId, dedupeExempt: opportunities.dedupeExempt,
			}).from(opportunities).where(or(isNotNull(opportunities.dedupeKey), isNotNull(opportunities.duplicateOfId)));
			return rows as DedupeRow[];
		},

		async applyDuplicateLinks(changes) {
			await batch(changes.map(({ id, duplicateOfId }) =>
				db.update(opportunities).set({ duplicateOfId, updatedAt: new Date() }).where(eq(opportunities.id, id))));
		},

		async setDeadlines(sourceName, deadlines, now) {
			await batch(deadlines.map(({ externalId, applicationDeadline }) =>
				db.update(opportunities).set({ applicationDeadline, updatedAt: now }).where(and(
					eq(opportunities.sourceName, sourceName),
					eq(opportunities.externalId, externalId),
					isNull(opportunities.applicationDeadline),
				))));
		},

		async listStoredRows() {
			const rows = await db.query.opportunities.findMany({
				columns: {
					id: true, title: true, dedupeKey: true, applicationUrl: true, status: true, firstSeenAt: true,
					duplicateOfId: true, dedupeExempt: true,
				},
				with: { organization: { columns: { name: true } }, locations: { with: { location: true } } },
			});
			return rows.map(({ locations: links, ...row }) => ({ ...row, locations: links.map(link => link.location) })) as StoredDedupeRow[];
		},

		async setDedupeKeys(changes) {
			// The key is not part of the posting, so updated_at stays as it is.
			await batch(changes.map(({ id, dedupeKey: key }) =>
				db.update(opportunities).set({ dedupeKey: key }).where(eq(opportunities.id, id))));
		},

		async exemptFromDedupe(id) {
			const updatedAt = new Date();
			const [exempted] = await db.batch([
				db.update(opportunities).set({ duplicateOfId: null, dedupeExempt: true, updatedAt })
					.where(eq(opportunities.id, id)).returning({ id: opportunities.id }),
				// Rows hidden behind this one show again; the next run links them to each other.
				db.update(opportunities).set({ duplicateOfId: null, updatedAt }).where(eq(opportunities.duplicateOfId, id)),
			]);
			return exempted.length > 0;
		},
	};
}

// Shared by every source: upsert on (sourceName, externalId), link organization/category/locations/fields/education levels, keep pay, expire overdue rows,
// then link cross-board duplicates.
// completeBoards holds the external-id prefix ("<ats>:<token>:") of each board the run read completely. An active row of
// such a board that is not in `records` is closed: its posting left the board, or the source no longer keeps it.
export async function loadOpportunities(
	sourceName: string,
	records: NormalizedOpportunity[],
	store?: OpportunityStore,
	now = new Date(),
	onFailure?: (record: NormalizedOpportunity | null, error: unknown) => void,
	completeBoards?: Iterable<string>,
): Promise<LoadCounts> {
	const persistence = store ?? await createDatabaseStore();
	const counts: LoadCounts = { inserted: 0, updated: 0, failed: 0 };

	for (const record of records) {
		try {
			const organization = record.organization ? await persistence.ensureOrganization(record.organization) : undefined;
			const key = dedupeKey({ title: record.title, organization, locations: record.locations });
			const result = await persistence.upsert(record, now, organization?.id, key);
			await persistence.attachCategory(result.id, record.category);
			if (record.locations) await persistence.replaceLocations(result.id, record.locations);
			if (record.fields) await persistence.replaceFields(result.id, record.fields);
			if (record.educationLevels) await persistence.replaceEducationLevels(result.id, record.educationLevels);
			if (record.compensation || record.compensationText) {
				await persistence.setCompensation(result.id, { ...record.compensation, rawText: record.compensationText }, now);
			}
			if (result.inserted) counts.inserted += 1;
			else counts.updated += 1;
		} catch (error) {
			counts.failed += 1;
			onFailure?.(record, error);
		}
	}

	try {
		counts.updated += await persistence.expireOverdue(sourceName, now);
	} catch (error) {
		counts.failed += 1;
		onFailure?.(null, error);
	}

	if (completeBoards) {
		try {
			const boards = new Set(completeBoards);
			// A record that failed to load is still listed, so every record counts, loaded or not.
			const listed = new Set(records.map(record => record.externalId));
			// A posting id has no colon, so the board of a row is its external id up to the last colon.
			const gone = (await persistence.listActiveExternalIds(sourceName))
				.filter(id => !listed.has(id) && boards.has(id.slice(0, id.lastIndexOf(':') + 1)));
			counts.closed = gone.length ? await persistence.close(sourceName, gone, now) : 0;
		} catch (error) {
			counts.failed += 1;
			onFailure?.(null, error);
		}
	}

	try {
		// Every keyed row is planned, not only this source's: the duplicate of a row sits on another board.
		// This runs after the closing step, so a group whose visible row closed shows another active row at once.
		const { changes } = planDuplicateLinks(await persistence.listDedupeRows());
		await persistence.applyDuplicateLinks(changes);
		counts.updated += changes.length;
	} catch (error) {
		counts.failed += 1;
		onFailure?.(null, error);
	}

	return counts;
}

const describe = (row: StoredDedupeRow) => ({
	id: row.id, title: row.title, organization: row.organization?.name ?? null, applicationUrl: row.applicationUrl,
});

// The repeatable cleanup behind the dedupe command: recomputes every key and link from the stored rows.
// It writes only when apply is true, and the report is the same either way.
export async function dedupeStoredRows(apply: boolean, store?: DedupeStore) {
	const persistence = store ?? await createDatabaseStore();
	const stored = await persistence.listStoredRows();
	const rows = stored.map(row => ({ ...row, dedupeKey: dedupeKey(row) }));
	const byId = new Map(rows.map(row => [row.id, row]));
	const keys = rows.filter((row, index) => row.dedupeKey !== stored[index]!.dedupeKey)
		.map(row => ({ id: row.id, dedupeKey: row.dedupeKey }));
	const { changes, ambiguous } = planDuplicateLinks(rows);

	// Near-misses: equal title and locations under different organization keys. A person reads them to find a missing alias.
	const jobs = new Map<string, { title: string; organizations: Map<string, string> }>();
	for (const row of rows) {
		if (!row.dedupeKey || !row.organization) continue;
		const job = JSON.stringify([titleKey(row.title), locationKey(row.locations)]);
		const entry = jobs.get(job) ?? { title: row.title, organizations: new Map<string, string>() };
		jobs.set(job, entry);
		entry.organizations.set(organizationKey(row.organization.name), row.organization.name);
	}

	if (apply) {
		await persistence.setDedupeKeys(keys);
		await persistence.applyDuplicateLinks(changes);
	}

	return {
		applied: apply,
		rows: rows.length,
		keysChanged: keys.length,
		linked: changes.filter(change => change.duplicateOfId !== null)
			.map(change => ({ ...describe(byId.get(change.id)!), duplicateOf: describe(byId.get(change.duplicateOfId!)!) })),
		unlinked: changes.filter(change => change.duplicateOfId === null).map(change => describe(byId.get(change.id)!)),
		ambiguous: ambiguous.map(group => group.ids.map(id => describe(byId.get(id)!))),
		nearMisses: [...jobs.values()].filter(job => job.organizations.size > 1)
			.map(job => ({ title: job.title, organizations: [...job.organizations.values()] })),
	};
}

export async function recheckFreehire(
	fetchJob: (slug: string) => Promise<FreehireJob | null>,
	apply: boolean,
	store?: RecheckStore,
	now = new Date(),
) {
	const persistence = store ?? await createDatabaseStore();
	const slugs = await persistence.listActiveExternalIds(FREEHIRE_SOURCE_NAME);
	const toClose = { gone: [] as string[], closed: [] as string[], unseen: [] as string[] };
	const deadlines: { externalId: string; applicationDeadline: Date }[] = [];
	let failed = 0;
	for (const slug of slugs) {
		let check;
		try {
			check = checkFreehireJob(await fetchJob(slug), now);
		} catch {
			failed++;
			continue;
		}
		if (check.close) toClose[check.close].push(slug);
		else if (check.deadline) deadlines.push({ externalId: slug, applicationDeadline: check.deadline });
	}

	let closed = 0;
	let expired = 0;
	if (apply) {
		const ids = [...toClose.gone, ...toClose.closed, ...toClose.unseen];
		if (ids.length) closed = await persistence.close(FREEHIRE_SOURCE_NAME, ids, now);
		await persistence.setDeadlines(FREEHIRE_SOURCE_NAME, deadlines, now);
		expired = await persistence.expireOverdue(FREEHIRE_SOURCE_NAME, now);
	}
	return {
		applied: apply,
		checked: slugs.length,
		failed,
		toClose: { goneFromFreehire: toClose.gone.length, closedOnFreehire: toClose.closed.length, notSeenFor14Days: toClose.unseen.length },
		deadlinesFound: deadlines.length,
		closed,
		expired,
	};
}

// Undoes one wrong match: the row becomes visible and later runs leave it alone.
export async function unlinkDuplicate(id: string, store?: DedupeStore): Promise<void> {
	const persistence = store ?? await createDatabaseStore();
	if (!await persistence.exemptFromDedupe(id)) throw new Error(`No opportunity has the id ${id}.`);
}