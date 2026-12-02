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
| fields / opportunity_fields | Many-to-many academic/professional fields. The seed creates 15: Computer Science, Engineering, Business, Data Science, Public Health, Healthcare, Design, Education, Science, Legal, Skilled Trades, Hospitality and Retail, Customer Support, Social Services and Public Safety. Freehire ingestion maps `enrichment.category` to one of them and replaces the links each run, with none for `other`, `design`, `support` or an unknown value. No Freehire category maps to Public Health or Customer Support. It finds a field by slug and inserts a missing one, so a database seeded with only the first five gets the other ten as postings arrive |
| education_levels / opportunity_education_levels | Many-to-many education eligibility; no education slug. The levels are High School, Associate, Bachelor, Master and PhD (see "Education levels" below). Freehire ingestion links every level the posting text names, preferred degrees included, and the level of `enrichment.education_level`, and replaces the links each run. A college class year in a student context ("rising junior") counts as Bachelor |
| saved_opportunities | User bookmarks; composite user/opportunity primary key |
| applied_opportunities | Opportunities a user said they applied to; composite user/opportunity primary key. `status` is one of `applied`, `online_assessment`, `phone_screen`, `interview`, `offer`, `accepted`, `attended`, `awarded` or `rejected` (default `applied`, checked by the API); `status_changed_at` is the time of the last status change |
| user_categories / user_locations / user_fields / user_education_levels | Many-to-many user preferences against the same lookup tables |

All junctions have composite primary keys. Opportunity junctions cascade when the
opportunity is deleted; bookmarks and user preferences cascade when their user is
deleted. Referenced lookup rows
cannot be deleted. Opportunities store source URLs and provenance directly; there
is no separate V1 sources table. Non-null source-name/external-ID pairs are unique.
Compensation is stored only in its own table. Unknown values stay nullable.

Drizzle relations are defined in `src/schema/relations.ts`. `updated_at` has an
insert default only; updates must set it explicitly. Repeatable seeds live in `packages/database/seeds/index.ts`; see README for development fixtures and reference-only mode.

## Education levels

`education_levels` holds High School, Associate, Bachelor, Master and PhD, with
`sort_order` 1 to 5. On an opportunity, a level is the degree an applicant is pursuing, or
has just completed for a new-grad role. PhD also stands for the professional doctorates
such as MD, JD, PharmD and DPT. The recommended sort matches a user's levels against the
levels of each opportunity, so a user's level is the degree that user is pursuing.

Before migration `0005` the levels were High School, Undergraduate and Graduate. The
migration renames Undergraduate to Bachelor and Graduate to Master, so both rows keep
their ids and links. It adds Associate and PhD, and every opportunity and user linked to
the old Graduate also gets PhD. On a database without the old names the migration changes
nothing, and the seed creates the five rows.

Apply `0005` before the seed or an ingestion run from this code reaches a database that
holds the old names. If one of them creates Bachelor or Master first, the migration stops
on the unique name and rolls back. A seed from before the migration would insert
Undergraduate and Graduate again.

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
lowest id.

Some application URLs name the posting itself, and `postingIdentity` in the same file reads
that identity from the URL. Keyed rows with an equal identity and an equal normalized title
are one posting. They link to one visible row even when their keys differ, so one job under
two organization names shows once. The identity is computed from `application_url` on every
run, and no column stores it.

| URL form | Identity |
| --- | --- |
| `jobs.lever.co/<site>/<id>`, with or without `/apply` | host, site and id |
| `jobs.ashbyhq.com/<board>/<id>`, with or without `/application` | host, board and id |
| `job-boards.greenhouse.io/<board>/jobs/<id>` and `boards.greenhouse.io/<board>/jobs/<id>` | board and id, the same on both hosts |
| `<host>/hcmUI/CandidateExperience/<language>/sites/<site>/job/<number>` (Oracle Recruiting Cloud) | host and job number |
| an employer page with `gh_jid=<id>` in the query | the page's host without `www.`, and the id |

The query string, a trailing slash and letter case make no difference to these forms.
Any other URL is its own identity when it carries a posting id (`sameUrlIdentity`). The
`utm_*` parameters, the fragment, a trailing slash and the case of the host are dropped,
and the rest of the path and query stays. So two rows with one Paylocity URL
(`/Recruiting/Jobs/Details/<id>`) and one title are one posting under any two organization
names. A URL with no path, or with no digit in its path or query (`https://acme.com/careers`),
has no identity. Nor does a URL that rows with two titles share, because it is a careers
page of several jobs. A careers page with a digit in its URL and only one title still links
that title's rows when their cities differ. An employer page with `gh_jid` names no Greenhouse board, so its identity
differs from the one the same posting has on a Greenhouse host. Those two rows still link
through the key. Rows with one identity and two titles are not merged, because two titles
suggest the identity is wrong. A row with no key is never matched, whatever its URL.

A posting with rows under two keys joins the two groups into one. If two postings of a
group have application URLs on the same board (host plus first path segment), that board
lists them as two jobs and the group is ambiguous. The rows of each posting still link to
one visible row, and nothing links from one posting to another.

Every ingestion run writes the key of each row it loads, then plans the links again over
all keyed rows. The opportunity list leaves out rows where `duplicate_of_id` is set. Such a
row still opens by id and still shows in a user's saved list. Only ingestion writes the
three columns, and the API does not return them. A key write leaves `updated_at` alone.

A row can stop being active between two runs: its deadline passes, or the `ats-boards` run
closes it because its posting left the board (see "Refresh" under "ATS boards" in
`docs/sources.md`). The run that changes the status plans the links afterwards. An active
row of the group becomes the visible one, and the closed row links to it.

The cleanup command recomputes every key and link from the stored rows:

```sh
npm run ingest -w @radar/ingestion -- dedupe            # report only
npm run ingest -w @radar/ingestion -- dedupe --apply    # report and write
```

The report lists the rows it links and unlinks, and each ambiguous group with the id,
title, organization and application URL of every row that stays visible. It also lists
near-misses: rows with an equal title and locations under different organization names.
Read them to find aliases to add. A near-miss can be a pair that the posting identity has
already linked.

To undo a match:

- One row: `npm run ingest -w @radar/ingestion -- dedupe --unlink=<opportunity id>` clears
  the row's link and sets `dedupe_exempt`. Rows hidden behind that row show again as well.
- A wrong rule or alias: fix it in `dedupe.ts`, then run `dedupe --apply`.
- Everything: `UPDATE opportunities SET duplicate_of_id = NULL;`. The next ingestion run or
  `dedupe --apply` links the rows again, so fix the rule first.

Migration `0004` adds the columns. Apply it to a database before code that declares the
columns runs against that database. Drizzle selects every declared column, so the API fails
on a database without them. Code from before the migration keeps working on a migrated one.
