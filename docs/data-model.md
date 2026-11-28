# V1 data model

The implemented schema lives in `packages/database/src/schema/`, with generated
SQL migrations in `packages/database/drizzle/`. See the root README for setup and
migration commands.

| Tables | Relationship / purpose |
| --- | --- |
| users | Internal UUID, unique Clerk ID and email |
| organizations → opportunities | One-to-many; organization optional; no delete cascade |
| opportunities → opportunity_compensation | Zero or one compensation row; unique opportunity ID; cascade delete |
| categories / opportunity_categories | Many-to-many opportunity classification |
| locations / opportunity_locations | Many-to-many geographic associations |
| fields / opportunity_fields | Many-to-many academic/professional fields; Freehire ingestion maps `enrichment.category` to one seeded field (`healthcare` → Public Health) and replaces the links each run, with none for `other` or unmapped values |
| education_levels / opportunity_education_levels | Many-to-many education eligibility; no education slug. Freehire ingestion links every level its requirements list and description name (high school/GED → High School, associate/bachelor → Undergraduate, master/doctorate → Graduate), preferred degrees included, and replaces the links each run; `enrichment.education_level` is not used |
| saved_opportunities | User bookmarks; composite user/opportunity primary key |
| user_categories / user_locations / user_fields / user_education_levels | Many-to-many user preferences against the same lookup tables |

All junctions have composite primary keys. Opportunity junctions cascade when the
opportunity is deleted; bookmarks and user preferences cascade when their user is
deleted. Referenced lookup rows
cannot be deleted. Opportunities store source URLs and provenance directly; there
is no separate V1 sources table. Non-null source-name/external-ID pairs are unique.
Compensation is stored only in its own table. Unknown values stay nullable.

Drizzle relations are defined in `src/schema/relations.ts`. `updated_at` has an
insert default only; updates must set it explicitly. Repeatable seeds live in `packages/database/seeds/index.ts`; see README for development fixtures and reference-only mode.

## Duplicate listings

One job can reach the table from several boards, each time as its own row. Ingestion
links the extra rows to one visible row and hides them. It never deletes or merges a
row, so a saved opportunity keeps pointing at the row the user saved.

| Column | Meaning |
| --- | --- |
| `dedupe_key` | SHA-256 of the normalized organization name, title and locations. Null when the row has no organization or no location, and such a row is never matched. Indexed where not null. |
| `duplicate_of_id` | The visible row of the group. Null on a visible row. References `opportunities.id` and becomes null when that row is deleted. |
| `dedupe_exempt` | True once a person has said the row is not a duplicate. Later runs leave the row alone. Defaults to false. |

Rows with an equal key form a group. The match is exact, and a near match is never
linked. The normalization and the alias table are in
`apps/ingestion/src/pipeline/dedupe.ts`. One row
of a group stays visible: an active row first, then the earliest `first_seen_at`, then the
lowest id. If two rows of a group have application URLs on the same board (host plus first
path segment), that board lists them as two jobs, and nothing in the group is linked.

Every ingestion run writes the key of each row it loads, then plans the links again over
all keyed rows. The opportunity list leaves out rows where `duplicate_of_id` is set. Such a
row still opens by id and still shows in a user's saved list. Only ingestion writes the
three columns, and the API does not return them. A key write leaves `updated_at` alone.

The cleanup command recomputes every key and link from the stored rows:

```sh
npm run ingest -w @radar/ingestion -- dedupe            # report only
npm run ingest -w @radar/ingestion -- dedupe --apply    # report and write
```

The report lists the rows it links and unlinks, and each ambiguous group with the id,
title, organization and application URL of every row. It also lists near-misses: rows
with an equal title and locations under different organization names. Read them to find
aliases to add.

To undo a match:

- One row: `npm run ingest -w @radar/ingestion -- dedupe --unlink=<opportunity id>` clears
  the row's link and sets `dedupe_exempt`. Rows hidden behind that row show again as well.
- A wrong rule or alias: fix it in `dedupe.ts`, then run `dedupe --apply`.
- Everything: `UPDATE opportunities SET duplicate_of_id = NULL;`. The next ingestion run or
  `dedupe --apply` links the rows again, so fix the rule first.

Migration `0004` adds the columns. Apply it to a database before code that declares the
columns runs against that database. Drizzle selects every declared column, so the API fails
on a database without them. Code from before the migration keeps working on a migrated one.
