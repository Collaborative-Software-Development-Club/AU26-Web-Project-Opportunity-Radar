# Opportunity sources

For each future source, document its URL, access method (API or scraping), terms and rate limits, source identifier, refresh schedule, field mapping, and deduplication strategy. Preserve the original opportunity URL and retrieval timestamp.

Run a source with `npm run ingest -w @radar/ingestion -- <source> [options]`. Every source normalizes into one `NormalizedOpportunity` shape (`src/pipeline/normalize.ts`) and is written by the shared loader `loadOpportunities` (`src/pipeline/persist.ts`). The loader upserts on `(source_name, external_id)`, keeps `first_seen_at`, refreshes `last_verified_at`, links the source's category, stores pay text in `opportunity_compensation.raw_text`, and marks that source's past-deadline rows `expired`. Date-only deadlines are stored as the end of that day (UTC).

## Grants.gov

- **Source name:** `grants-gov`
- **Access Method:** Grants.gov `search2` API (`POST https://api.grants.gov/v1/api/search2`), posted and forecasted opportunities only.
- **Run:** `npm run ingest -w @radar/ingestion -- grants-gov --keywords=health,education` (or `GRANTS_GOV_KEYWORDS`), or `--no-keyword --max-results=N`.
- **Category:** Grant.
- **Category:** Scholarship.

- **Dedup Strategy:** Grants.gov opportunity ID as `external_id`.

## Scholarships360

- **Source name:** `scholarships360`

- **Run:** `npm run ingest -w @radar/ingestion -- scholarships360`

- **URL:** <https://scholarships360.org/scholarships/top-ohio-scholarships/?sidebar_sort=relevant&current_page=1&filter=college_and_grad>

- **Access Method:** Node's fetch to get HTML content, then Cheerio on the HTML

- **Rate Limit:** 1-second wait for pages after the first, limit of 3 pages.

- **Field Mapping:**

| Field | Source |
| -------------- | -------------- |
| title | `h4 a` text |
| description | `.re-scholarship-card-main .re-text p` text, removed show more dropdown |
| deadline | value of the `.re-scholarship-card-info` box whose name is `Deadline`; `Open Date`/`Expected Open Date` are ignored and `Rolling` means no deadline |
| location | N/A |
| workMode | N/A |
| applicationUrl | `h4 a` href, made absolute |
| compensation | first value of `.re-scholarship-card-info-value` |

- **Dedup Strategy:** SHA-256 hash of scholarships360 plus the scholarships application url lowercased

## Freehire

- **Source name:** `freehire`

- **Run:** `npm run ingest -w @radar/ingestion -- freehire [--posted-within-days=7] [--max-results=N]` (`--max-results` caps each query)

- **URL:** <https://freehire.me/api/v1/agent/jobs/search> (API docs: <https://freehire.me/docs/api>, schema: <https://freehire.me/openapi.yaml>)

- **Access Method:** Freehire's public JSON search API, called with `politeFetch` and no API key. Two title-only queries (`FREEHIRE_QUERIES` in `src/sources/freehire.ts`), one for internships and one for new-grad roles, with `countries=us` and `posted_within_days`. The internship query runs first, so a posting that matches both is filed as an internship. The agent search takes the same query and filters as `/jobs/search` and returns the full description of each hit, and `description_format=text` asks for it as plain text. The client throws if the response lists `meta.ignored_params` or `meta.ignored_values`, because Freehire drops an unknown filter silently and would return the whole catalogue.

- **Rate Limit:** 100 hits per page, at most one request per second per host, stopping at Freehire's 10,000-result depth for each query. Freehire allows 300 requests per minute without a key, and the agent search counts toward the same limit (`llms.txt`). A page of 100 hits with full descriptions is about 0.6 to 0.8 MB.

- **Terms:** see "Terms and robots.txt" below. Without an API plan, the API is for personal and non-commercial use only.

- **Category:** Internship or New Grad, from the query that found the posting.

- **Field Mapping:**

| Field | Source |
| -------------- | -------------- |
| title | `title` |
| summary | `enrichment.summary`, a few sentences that Freehire's model writes about the posting, trimmed. `null` when Freehire gives none, which is most postings: 38 of the 400 hits fetched on 2026-11-28 had one, at most 390 characters long. The opportunity search (`q`) matches the title and the summary, so a word in the summary also finds the row |
| description | `description`, the full posting as plain text. Ingestion stores only the first 1,000 characters, cut at a word and ending in "…", because the opportunity list returns the description of every row. It reads the full text to find the education levels and does not store it |
| deadline | the date that follows a deadline phrase in the full `description`, for example "CLOSING DATE: 1/15/2027" or "Please apply by December 31, 2026", stored as the end of that day in UTC. `null` when the text states no such date, which is most postings. The structured `application_deadline` is not used (see "Application deadlines" below) |
| location | `cities` and `countries`; state names come from `location`. A posting with more than one country keeps countries only |
| workMode | `work_mode` when it is `remote`, `hybrid` or `onsite` |
| applicationUrl | `url`; the row is skipped when it is not an http(s) URL |
| sourceUrl | `https://freehire.me/jobs/<public_slug>` |
| organization | `company`, with `company_slug` as the slug |
| postedAt | `posted_at` |
| status | `closed` when `closed_at` is set, otherwise `active` |
| compensation | `enrichment.salary_min`, `salary_max`, `salary_currency` and `salary_period` |
| fields | `enrichment.category`, mapped to one seeded field by `FREEHIRE_FIELD_CATEGORIES` in `src/pipeline/normalize.ts` (for example `software_engineering` → Computer Science, `healthcare` → Healthcare, `support` → Customer Support). Each of the 56 documented categories has a field except `other`. Three have no close field: `creative` and `technical_writing` go to Design, and `personal_services` goes to Hospitality and Retail. No category maps to Public Health |
| educationLevels | degree words in the full `description` and in `enrichment.requirements` (`DEGREE_PATTERNS` in `src/pipeline/normalize.ts`), together with `enrichment.education_level`. High school or GED → High School. Associate degree, AAS or ADN → Associate. Bachelor, BS, BA, BSN, undergraduate or college student → Bachelor. Master, MS, MBA, MSW, MSN or MPH → Master. PhD, doctoral or a professional doctorate (MD, JD, PharmD, DNP, DPT, DVM) → PhD. Graduate study with no level named ("graduate student", "advanced degree") gives Master and PhD. A college class year gives Bachelor when it stands in a student context ("rising junior", "junior or senior standing", "current juniors", "sophomore"); a job level ("Senior Engineer", "junior staff") does not match, and a class year after "high school" gives High School only. A phrase with no level gives Bachelor only when it names a college or university as the place of study ("enrolled at an accredited college or university"); "enrolled in a degree program", "pursuing a degree in physics" and a graduation date alone give nothing. Every level a posting names counts, preferred degrees included. `enrichment.education_level` is the highest degree a posting accepts, and its level (`bachelor`, `master` or `phd`) is added to the set; `none` or a missing value adds nothing. "MS" after a capitalized word and a comma, or before a ZIP code, is read as Mississippi |

- **Dedup Strategy:** Freehire's `public_slug` as `external_id`. One run keeps the first hit for each slug across both queries. Freehire already merges postings within its own catalogue, but the same job can still come back under two company names. In the fetch below, "Bank of Montreal" and "BMO" each had a row with the same title, board and posting time, and so did "NielsenIQ" and "Data Impact by NielsenIQ". The loader also runs the cross-board dedupe over the rows of every source. It links rows with the same normalized organization, title and locations to one visible row and hides the others (see "Duplicate listings" in `docs/data-model.md`). The match is exact, and the organization names in each pair above differ, so both rows of each pair stay listed.

### Application deadlines (checked 2026-11-28)

Ticket: "Ingestion: find application deadlines for job listings". On 2026-11-28 at 14:26 UTC we fetched two pages of 100 hits for each query with `fetchFreehirePage` and `posted_within_days=7`. That was 400 hits, all with different slugs. The internship query reported 3,169 matches and the new-grad query 222. No data was written to a database, and no fixture was saved.

1. Response fields. The hits had 42 top-level keys: `public_slug`, `source`, `manually_added`, `external_id`, `url`, `apply_url`, `title`, `company`, `company_slug`, `location`, `description`, `countries`, `regions`, `skills`, `cities`, `metros`, `collections`, `perks`, `engagement`, `posted_at`, `created_at`, `updated_at`, `last_seen_at`, `closed_at`, `enrichment`, `enriched_at`, `enrichment_version`, `view_count`, `applied_count`, `upvote_count`, `downvote_count`, `my_vote`, `reality`, `auto_apply_available`, `team`, `apply_questions`, `work_mode`, `is_tech`, `requires_clearance`, `clearance_levels`, `application_deadline` and `equity`. The `enrichment` object had 19: `employment_type`, `seniority`, `experience_years_min`, `category`, `posting_language`, `salary_min`, `salary_max`, `salary_currency`, `salary_period`, `education_level`, `domains`, `company_type`, `company_size`, `requirements`, `summary`, `relocation`, `visa_sponsorship`, `english_level` and `timezone_note`. Only one key matched `deadline|valid|expir|apply_by` at any depth: `application_deadline`, which 3 of the 400 hits (0.75%) carried. The schema describes it as the "source-stated last application day, inclusive", and absent when the source states none. All three hits came from the `jobgether` board, and each date was exactly 360 days after `posted_at` (for example, posted 2026-11-25, deadline 2027-11-20). A fixed offset like this suggests a default expiry set by the board; we did not confirm it. Not checked: whether other boards ever fill the field. `closed_at` was null on all 400 hits.
2. Description text. 13 of the 400 hits (3.25%) have a deadline phrase within 40 characters before a date: 11 El Paso Electric internships (`oracle` board, "CLOSING DATE: 1/15/2027") and the 2 BMO rows above (`workday` board, "Application Deadline:12/03/2026"). None of these 13 had `application_deadline` set. 4 more hits have a deadline phrase with no date after it, for example "Applications will be accepted on an ongoing basis" or an empty "Deadline to Apply Internally:". The description is a preview cut at about 1,000 characters, so a deadline later in the posting is not seen. The search API has a second endpoint, `/api/v1/agent/jobs/search`, that returns full descriptions. Not checked: that endpoint, and the deadline rate across stored rows.
3. Boards. The hits came from 48 `source` values. The three most common were `greenhouse` (82), `workday` (77) and `oracle` (30), followed by `dice` (22), `adp` (19) and `icims` (19). Not checked: whether the original postings on these boards publish a deadline, for example schema.org `validThrough`. No posting page was fetched, because fetching third-party boards is still a team decision.
4. Terms and `robots.txt`: see the next section.

Result: Freehire gives a usable deadline for very few rows. The structured field was on 0.75% of hits, all three with the 360-day offset. The description preview states a deadline for 3.25% of hits, 11 of the 13 from one employer.

Full text, checked the same day. The `/agent/jobs/search` fetch (400 hits, 395 of them also in the fetch above) gives the whole description. 18 hits (4.5%) state a deadline with a date. They are the 11 El Paso Electric internships and the 2 BMO rows above, 2 USA Hockey internships ("submit a cover letter, current resume, and list of references by January 8, 2027"), PQShield ("Applications will close on 8th February 2027"), Applied Materials ("Please apply by December 31, 2026") and one posting that gives a window ("Application Window: November 23, 2026 – January 29, 2027"). The preview showed 13 of the 18. One more posting gives a deadline with no date ("45 days from the posting date"). The structured `application_deadline` was again on 3 hits, all from `jobgether` and each 360 days after `posted_at`.

Ingestion reads the deadline from the text (`freehireDeadline` in `src/pipeline/normalize.ts`). It sets `applicationDeadline` only where a deadline phrase stands directly before a date with a month and a day. The phrases are "closing date", "application deadline", "deadline to apply", "applications close", "applications are due", "apply by", "apply before", "apply no later than", "accepted through", "accepted until", "posting closes", and "submit" followed by "by" or "until" in the same sentence. A numeric date is read month first. A date with no year takes the first year that puts it on or after `posted_at`. The date must fall on or after `posted_at` and at most 12 months after it, and otherwise the deadline stays `null`. The stored time is 23:59:59.999 UTC of that day, as for Grants.gov and Scholarships360. The structured field is not used. Over the 400 hits the rule set 17 deadlines and read each one correctly. It does not read the window form. None of the 17 hits has a `url` in a keyless read, so the loader skips every one of them today (see the last point of the next section).

A deadline changes what users see. The loader marks an active Freehire row `expired` once its deadline has passed (`expireOverdue` in `src/pipeline/persist.ts`), and the opportunity list leaves out a row with a passed deadline unless the request sets `includeExpired`. A date that is read too early would hide a posting that is still open.

### Terms and robots.txt (checked 2026-11-28)

- `robots.txt` allows `/` for every agent, apart from account, discussion and `/api/v1/go/` paths. Its comments ask bots to use the JSON API instead of the HTML pages and to send a `User-Agent` that names the project.
- The terms (<https://freehire.me/terms>, last updated 2026-10-28) forbid "scraping beyond our documented API". The terms do not cover requests to the employers' own boards; those postings "still belong to the employers who published them".
- The terms also say: "Without a plan, the API is for personal and non-commercial use … Showing our postings in a product or service you offer to others, paid or not, needs a plan." Opportunity Radar shows Freehire postings to other users and has no plan. This applies to the source as a whole, not only to deadlines.
- The schema says keyless reads leave `url` empty whenever `apply_url` is set; only the paid plans' `/data/jobs` endpoints serve it. `apply_url` is a Freehire redirect under `/api/v1/go/`, the path that `robots.txt` disallows. In the fetch above, 304 of the 400 hits had an empty `url`. The current normalizer skips those rows as "invalid url", so only 96 of the 400 would load.
