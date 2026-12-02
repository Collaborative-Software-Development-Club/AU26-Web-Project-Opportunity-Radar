# Opportunity sources

For each future source, document its URL, access method (API or scraping), terms and rate limits, source identifier, refresh schedule, field mapping, and deduplication strategy. Preserve the original opportunity URL and retrieval timestamp.

Run a source with `npm run ingest -w @radar/ingestion -- <source> [options]`. Every source normalizes into one `NormalizedOpportunity` shape (`src/pipeline/normalize.ts`) and is written by the shared loader `loadOpportunities` (`src/pipeline/persist.ts`). The loader upserts on `(source_name, external_id)`, keeps `first_seen_at`, refreshes `last_verified_at`, links the source's category, stores pay text in `opportunity_compensation.raw_text`, and marks that source's past-deadline rows `expired`. Date-only deadlines are stored as the end of that day (UTC).

## Grants.gov

- **Source name:** `grants-gov`
- **Access Method:** Grants.gov `search2` API (`POST https://api.grants.gov/v1/api/search2`), posted and forecasted opportunities that list individuals as eligible applicants (applicant type 21) only.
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

## Devpost

- **Source name:** `devpost`

- **Run:** `npm run ingest -w @radar/ingestion -- devpost`

- **URL:** <https://devpost.com/api/hackathons?page=1&status[]=upcoming&status[]=open&order_by=deadline>

- **Access Method:** Node's fetch to get JSON from Devpost's public hackathons API (not the HTML page at <https://devpost.com/hackathons>), then `JSON.parse`. Cheerio is only used to strip the HTML wrapper from the prize amount.

- **Rate Limit:** 1-second wait for pages after the first, limit of 20 pages. Paging stops early when Devpost returns an empty page. A response that isn't Devpost's JSON throws, so a blocked run fails instead of looking empty.

- **Field Mapping:**

| Field | Source |
| title | `title`, trimmed |
| description | `organization_name` ("Hosted by ..."), `displayed_location.location`, "Invite only" when `invite_only` is true, and `themes[].name` ("Themes: ..."), joined with ` · ` |
| deadline | `submission_period_dates` passed through as raw text (e.g. `Oct 20 - Nov 25, 2026`); normalization uses the end of the window as the deadline |
| location | N/A (only appears in the description text) |
| workMode | N/A |
| applicationUrl | `url` |
| compensation | `prize_amount` with the HTML stripped, plus ` in prizes`; left empty when the amount has no non-zero digit |

- **Filtering:** Hackathons with `open_state` of `ended` are skipped, as are records missing an `id`, `title`, or `url`. Duplicates across pages are collapsed by ID.

- **Dedup Strategy:** Devpost's hackathon `id` as a string, so repeated runs update existing rows instead of inserting new ones

## Freehire

- **Source name:** `freehire`

- **Run:** `npm run ingest -w @radar/ingestion -- freehire [--posted-within-days=7] [--max-results=N]` (`--max-results` caps each query)

- **Re-check:** `npm run ingest -w @radar/ingestion -- freehire-recheck [--apply]`. A run only fetches recent postings, so this command reads every active Freehire row again through `GET https://freehire.me/api/v1/jobs/{slug}`. It closes a row when Freehire returns 404, when `closed_at` is set, or when `last_seen_at` is more than 14 days old. For a row that stays open, it reads a deadline from the description and stores it if the row has none. Without `--apply` it only prints the counts. At one request per second, 3,800 rows take about an hour.

- **URL:** <https://freehire.me/api/v1/agent/jobs/search> (API docs: <https://freehire.me/docs/api>, schema: <https://freehire.me/openapi.yaml>)

- **Access Method:** Freehire's public JSON search API, called with `politeFetch` and no API key. Two title-only queries (`FREEHIRE_QUERIES` in `src/sources/freehire.ts`), one for internships and one for new-grad roles, with `countries=us` and `posted_within_days`. The queries only find the hits. The role check that the ATS boards also use (`studentRole` in `src/sources/student-role.ts`, described under "ATS boards" below) reads each title, and a hit loads only when its title names an internship or co-op, or an entry-level, new-graduate or early-career role. A hit that fails the check is left out and is not counted as a failure. The agent search takes the same query and filters as `/jobs/search` and returns the full description of each hit, and `description_format=text` asks for it as plain text. The client throws if the response lists `meta.ignored_params` or `meta.ignored_values`, because Freehire drops an unknown filter silently and would return the whole catalogue.

- **Rate Limit:** 100 hits per page, at most one request per second per host, stopping at Freehire's 10,000-result depth for each query. Freehire allows 300 requests per minute without a key, and the agent search counts toward the same limit (`llms.txt`). A page of 100 hits with full descriptions is about 0.6 to 0.8 MB.

- **Terms:** see "Terms and robots.txt" below. Without an API plan, the API is for personal and non-commercial use only.

- **Category:** Internship or New Grad, from the title and not from the query that found the hit. A title with both signals is an internship, so "New Grad - Engineering (internship)" from the new-grad query is filed as Internship. A hit whose title gives no category does not load.

- **Field Mapping:**

| Field | Source |
| -------------- | -------------- |
| title | `title` |
| summary | `enrichment.summary`, a few sentences that Freehire's model writes about the posting, trimmed. `null` when Freehire gives none, which is most postings: 38 of the 400 hits fetched on 2026-11-28 had one, at most 390 characters long. The opportunity search (`q`) matches the title, the summary and the organization name, so a word in the summary also finds the row |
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
| fields | `enrichment.category`, mapped to one seeded field by `FREEHIRE_FIELD_CATEGORIES` in `src/pipeline/normalize.ts` (for example `software_engineering` → Computer Science, `healthcare` → Healthcare). Each of the 56 documented categories has a field except `other`, `design` and `support`. Freehire files many engineering design jobs under `design` and many internships with "Support" in the title under `support`: in a sample of 400 hits, 6 of the 7 `design` hits were engineering design jobs, and 1 or 2 of the 9 `support` hits were customer support. Three have no close field: `creative` and `technical_writing` go to Design, and `personal_services` goes to Hospitality and Retail. No category maps to Public Health or Customer Support. In that sample, 191 of 400 hits get a field (207 when `design` and `support` had one) |
| educationLevels | degree words in the full `description` and in `enrichment.requirements` (`DEGREE_PATTERNS` in `src/pipeline/normalize.ts`), together with `enrichment.education_level`. High school or GED → High School. Associate degree, AAS or ADN → Associate. Bachelor, BS, BA, BSN, undergraduate or college student → Bachelor. Master, MS, MBA, MSW, MSN or MPH → Master. PhD, doctoral or a professional doctorate (MD, JD, PharmD, DNP, DPT, DVM) → PhD. Graduate study with no level named ("graduate student", "advanced degree") gives Master and PhD. A college class year gives Bachelor when it stands in a student context ("rising junior", "junior or senior standing", "current juniors", "sophomore"); a job level ("Senior Engineer", "junior staff") does not match, and a class year after "high school" gives High School only. A phrase with no level gives Bachelor only when it names a college or university as the place of study ("enrolled at an accredited college or university"); "enrolled in a degree program", "pursuing a degree in physics" and a graduation date alone give nothing. Every level a posting names counts, preferred degrees included. `enrichment.education_level` is the highest degree a posting accepts, and its level (`bachelor`, `master` or `phd`) is added to the set; `none` or a missing value adds nothing. "MS" after a capitalized word and a comma, or before a ZIP code, is read as Mississippi |

- **Dedup Strategy:** Freehire's `public_slug` as `external_id`. One run keeps the first hit for each slug across both queries. Freehire already merges postings within its own catalogue, but the same job can still come back under two company names. In the fetch below, "Bank of Montreal" and "BMO" each had a row with the same title, board and posting time, and so did "NielsenIQ" and "Data Impact by NielsenIQ". The loader also runs the cross-board dedupe over the rows of every source. It links rows with the same normalized organization, title and locations to one visible row and hides the others (see "Duplicate listings" in `docs/data-model.md`). It also links rows whose application URLs name one posting, whatever the organization names: one Oracle job number on two career sites of one host, or one Paylocity URL with one title under two names. The key match is exact, and the organization names in each pair above differ, so both rows of each pair stay listed unless their URLs name one posting.

### Role check (checked 2026-11-28)

Freehire matches the quoted words of a query loosely, so the two queries also return staff jobs about students and roles past entry level. The check ran over 400 saved hits, 200 from each query. It keeps 394, 200 as Internship and 194 as New Grad, and leaves out 6:

| Query | Title | Why |
| -------------- | -------------- | -------------- |
| internship | Internship Coordinator | a staff job that names students |
| internship | Internship Program Manager | a staff job that names students |
| new grad | Early Career Recruiter | a staff job that names students |
| new grad | Early Career Talent Advisor (Campus/University Recruiter) | a staff job that names students |
| new grad | Early-Mid Career R&D S&E, Electrical Engineer - Model-Based Design, Onsite | "Early-Mid Career" is not entry level |
| new grad | Rotorcraft Flight Dynamics Modeling and Simulation Engineer (Early to Mid Career) | "Early to Mid Career" is not entry level |

Two hits from the new-grad query are filed as Internship because their titles say so: "New Grad - Engineering (internship)" and "Marsh Risk Early Career Program, Summer Intern 2027, Risk Consulting, Central Market". No hit from the internship query changes category. "Graduate Deep Learning Researcher - New York" loads as New Grad through the "Graduate" rule. 97 of the 400 hits have an employer URL in a keyless read, and 96 of the 394 kept hits do.

Kept titles that are open to doubt: "Co-op Dishwasher", where the co-op is the employer, a food co-operative; "Co-op Assembly" (3 hits), which does not say whether it is a student placement; "Intern Therapist" (2 hits), a licensing term for a therapist who has graduated; and three ads worded like "Recent College graduate trainer wanted full time".

### Application deadlines (checked 2026-11-28)

Ticket: "Ingestion: find application deadlines for job listings". On 2026-11-28 at 14:26 UTC we fetched two pages of 100 hits for each query with `fetchFreehirePage` and `posted_within_days=7`. That was 400 hits, all with different slugs. The internship query reported 3,169 matches and the new-grad query 222. No data was written to a database, and no fixture was saved.

1. Response fields. The hits had 42 top-level keys: `public_slug`, `source`, `manually_added`, `external_id`, `url`, `apply_url`, `title`, `company`, `company_slug`, `location`, `description`, `countries`, `regions`, `skills`, `cities`, `metros`, `collections`, `perks`, `engagement`, `posted_at`, `created_at`, `updated_at`, `last_seen_at`, `closed_at`, `enrichment`, `enriched_at`, `enrichment_version`, `view_count`, `applied_count`, `upvote_count`, `downvote_count`, `my_vote`, `reality`, `auto_apply_available`, `team`, `apply_questions`, `work_mode`, `is_tech`, `requires_clearance`, `clearance_levels`, `application_deadline` and `equity`. The `enrichment` object had 19: `employment_type`, `seniority`, `experience_years_min`, `category`, `posting_language`, `salary_min`, `salary_max`, `salary_currency`, `salary_period`, `education_level`, `domains`, `company_type`, `company_size`, `requirements`, `summary`, `relocation`, `visa_sponsorship`, `english_level` and `timezone_note`. Only one key matched `deadline|valid|expir|apply_by` at any depth: `application_deadline`, which 3 of the 400 hits (0.75%) carried. The schema describes it as the "source-stated last application day, inclusive", and absent when the source states none. All three hits came from the `jobgether` board, and each date was exactly 360 days after `posted_at` (for example, posted 2026-11-25, deadline 2027-11-20). A fixed offset like this suggests a default expiry set by the board; we did not confirm it. Not checked: whether other boards ever fill the field. `closed_at` was null on all 400 hits.
2. Description text. 13 of the 400 hits (3.25%) have a deadline phrase within 40 characters before a date: 11 El Paso Electric internships (`oracle` board, "CLOSING DATE: 1/15/2027") and the 2 BMO rows above (`workday` board, "Application Deadline:12/03/2026"). None of these 13 had `application_deadline` set. 4 more hits have a deadline phrase with no date after it, for example "Applications will be accepted on an ongoing basis" or an empty "Deadline to Apply Internally:". The description is a preview cut at about 1,000 characters, so a deadline later in the posting is not seen. The search API has a second endpoint, `/api/v1/agent/jobs/search`, that returns full descriptions. Not checked: that endpoint, and the deadline rate across stored rows.
3. Boards. The hits came from 48 `source` values. The three most common were `greenhouse` (82), `workday` (77) and `oracle` (30), followed by `dice` (22), `adp` (19) and `icims` (19). Not checked: whether the original postings on these boards publish a deadline, for example schema.org `validThrough`. No posting page was fetched, because fetching third-party boards is still a team decision.
4. Terms and `robots.txt`: see the next section.

Result: Freehire gives a usable deadline for very few rows. The structured field was on 0.75% of hits, all three with the 360-day offset. The description preview states a deadline for 3.25% of hits, 11 of the 13 from one employer.

Full text, checked the same day. The `/agent/jobs/search` fetch (400 hits, 395 of them also in the fetch above) gives the whole description. 18 hits (4.5%) state a deadline with a date. They are the 11 El Paso Electric internships and the 2 BMO rows above, 2 USA Hockey internships ("submit a cover letter, current resume, and list of references by January 8, 2027"), PQShield ("Applications will close on 8th February 2027"), Applied Materials ("Please apply by December 31, 2026") and one posting that gives a window ("Application Window: November 23, 2026 – January 29, 2027"). The preview showed 13 of the 18. One more posting gives a deadline with no date ("45 days from the posting date"). The structured `application_deadline` was again on 3 hits, all from `jobgether` and each 360 days after `posted_at`.

Ingestion reads the deadline from the text (`deadlineIn` in `src/pipeline/normalize.ts`). It sets `applicationDeadline` only where a deadline phrase stands directly before a date with a month and a day. The phrases are "closing date", "close date", "Closes:", "deadline", "deadline to apply", "deadline for" with up to 60 characters and then "is" or a colon, "applications close" (also "application window closes" and "applications for this position will close"), "applications are due" (also followed by "by" or "no later than"), "apply by", "apply before", "apply no later than", "accepted through", "accepted until", "accepting applications through", "open until", "open through", "posting closes", "posting end date", "posting expiration date", "anticipated, expected or scheduled to close" or "to expire", and "submit" followed by "by", "until" or "no later than" in the same sentence. A priority deadline is skipped: the ACLU postings that give one say they keep reviewing applications on a rolling basis after it. A numeric date is read month first, and a month with only a year ("May 2028") is not read as a day. A date with no year takes the first year that puts it on or after `posted_at`, and it must fall at most 6 months after `posted_at`. A date with a year must fall on or after `posted_at` and at most 12 months after it. Otherwise the deadline stays `null`. The stored time is 23:59:59.999 UTC of that day, as for Grants.gov and Scholarships360. The structured field is not used. Over the 400 hits the rule set 17 deadlines and read each one correctly. It does not read the window form. None of the 17 hits has a `url` in a keyless read, so the loader skips every one of them today (see the last point of the next section).

A deadline changes what users see. The loader marks an active Freehire row `expired` once its deadline has passed (`expireOverdue` in `src/pipeline/persist.ts`), and the opportunity list leaves out a row with a passed deadline unless the request sets `includeExpired`. A date that is read too early would hide a posting that is still open.

### Terms and robots.txt (checked 2026-11-28)

- `robots.txt` allows `/` for every agent, apart from account, discussion and `/api/v1/go/` paths. Its comments ask bots to use the JSON API instead of the HTML pages and to send a `User-Agent` that names the project.
- The terms (<https://freehire.me/terms>, last updated 2026-10-28) forbid "scraping beyond our documented API". The terms do not cover requests to the employers' own boards; those postings "still belong to the employers who published them".
- The terms also say: "Without a plan, the API is for personal and non-commercial use … Showing our postings in a product or service you offer to others, paid or not, needs a plan." Opportunity Radar shows Freehire postings to other users and has no plan. This applies to the source as a whole, not only to deadlines.
- The schema says keyless reads leave `url` empty whenever `apply_url` is set; only the paid plans' `/data/jobs` endpoints serve it. `apply_url` is a Freehire redirect under `/api/v1/go/`, the path that `robots.txt` disallows. In the fetch above, 304 of the 400 hits had an empty `url`. The current normalizer skips those rows as "invalid url", so only 96 of the 400 would load.

## ATS boards

- **Source name:** `ats-boards`

- **Run:** `npm run ingest -w @radar/ingestion -- ats-boards [--ats=greenhouse|lever|ashby] [--board=<board token>] [--max-results=N]`. With no option the run reads every board in the list. `--ats` and `--board` narrow the list for a test run. `--max-results` caps the student roles the whole run reads, before the United States filter, and the run requests no further board once it reaches the cap. In the summary line, `fetched` is that count of student roles, so `inserted` and `updated` together can be lower. `closed` is the number of stored rows the run closed (see Refresh).

- **URL:** the public job-board API of three applicant tracking systems (ATS). One request returns every published posting of one employer board, with the full description.

| ATS | Request | Docs |
| -------------- | -------------- | -------------- |
| Greenhouse | `GET https://boards-api.greenhouse.io/v1/boards/<token>/jobs?content=true` | <https://developers.greenhouse.io/job-board.html> |
| Lever | `GET https://api.lever.co/v0/postings/<token>?mode=json` | <https://github.com/lever/postings-api> |
| Ashby | `GET https://api.ashbyhq.com/posting-api/job-board/<token>?includeCompensation=true` | <https://developers.ashbyhq.com/docs/public-job-posting-api> |

- **Access Method:** `politeFetch` with no API key and the shared `User-Agent`. The source reads the boards in `src/sources/ats-boards.json` in turn (`extractAtsBoards` in `src/sources/ats-boards.ts`) and keeps the student roles. Ashby marks a posting that is reachable only by direct link with `isListed: false`, and the source skips it.

- **Board list:** `src/sources/ats-boards.json` holds 785 boards: 324 on Greenhouse, 109 on Lever and 352 on Ashby. Each entry has an employer name, the ATS and the board token, which is the first path segment of the board's URL (`jobs.lever.co/<token>`). The first list comes from the SimplifyJobs lists `Summer2027-Internships` and `New-Grad-Positions` as read on 2026-11-28. Every active, visible row whose employer URL is on `job-boards.greenhouse.io`, `boards.greenhouse.io`, `jobs.lever.co` or `jobs.ashbyhq.com` gave one board, and we did not cut the list. We took only the token and the employer name of each board. No Simplify title, description or row is in this repository, because those lists have no licence. Four kinds of row gave no board: 79 on the Greenhouse hosts for the EU and ANZ, 16 on `jobs.eu.lever.co`, 35 Greenhouse embed links that name a posting and no board, and 337 that show a Greenhouse posting on the employer's own site, where the URL names no token. Nobody updates the list automatically, so a board that closes fails on every run until someone removes it. On 2026-11-28 we compared the 18 Lever and Ashby entries whose name and token share no word with the name on the board's page. Two names changed: `matchgroup` was "Tinder" and is now "Match Group", and `pocket` was "Open Vision Engineering" and is now "Pocket". The board `salesdemo-jr`, listed as "Parkdepot", is gone: it is a Lever sales demo with template postings, and its page never names Parkdepot. The other 15 entries keep their names. Each is the name on the page or a longer or shorter form of it, such as "Eastern Research Group" for "ERG", and the token is an abbreviation or an old name, such as `economicmodeling` for Lightcast.

- **Rate Limit:** one request per board per run, at most one request per second to one host, a 60-second timeout, and one retry at most (on HTTP 429, a 5xx status or a network error). A board that still fails is logged and counted in `failed`, and the run goes on. A full run sends 785 requests and takes at least 13 minutes. A response held between 0.08 MB and 46 MB in the check below. Greenhouse says "Requests may be rate limited for security and traffic reasons" and gives no number. Lever's docs give a limit only for application POSTs. Ashby's docs give none.

- **Terms:** Lever's docs say "all job postings in the published state are publicly viewable. These jobs may be scraped by third parties." The Greenhouse and Ashby docs state no rule on display by third parties. Ashby's say "If you host your own careers page, you can use this data to populate it." Not checked: the general terms of Greenhouse and Ashby.

- **Category:** Internship or New Grad. The source keeps a posting only when it carries a student signal, and files a posting with both signals as an internship. Freehire uses the same check on its titles (`studentRole` in `src/sources/student-role.ts`); only the ATS boards also read the type the ATS gives a posting.
  - Internship: the title has the word `intern`, `interns`, `internship`, `internships`, `co-op` or `coop`, or Lever's `categories.commitment` has one of them ("Internship", "Intern", "Internship/Co-op"), or Ashby's `employmentType` is `Intern`.
  - New Grad: the title has `new grad`, `university grad`, `college grad` or `recent grad` (also with `graduate`, a plural or a hyphen), `early career` or `early careers`, or `entry level` or `entry-level`.
  - The match is on whole words in any case, so "Internal Tools Engineer", "International Sales" and "Backend Engineer, Internationalisation" do not match.
  - A student word is no signal when a staff word follows it directly: `experience`, a word that starts with `recruit`, `talent`, `coordinator`, or `program` and then `manager`, `lead`, `coordinator` or `director`. This drops "Program Manager, Intern Experience", "Head of Early Career Recruiting", "Internship Program Manager" and "Internship Coordinator". "University Recruiter" and "Campus Recruiting Coordinator" have no student signal at all. The role stays when the student word ends it or a dash or comma comes first: "Recruiting Intern", "MBA Program Manager Intern", "New Grad - Recruiting Coordinator", "Technical Recruiter - New Grad", "2027 Early Career Technical Program Manager". `entry level` is exempt, because it names the level of the job itself ("Entry Level Recruiter"). An "Early Career Recruiter" can be either kind of job, and the rule drops it.
  - A level in the title does not drop a posting. The titles in the check and in 400 Freehire hits that pair a level with a new-grad word are entry roles: "Engineer II, Software - Perception - New Grad", "Software Engineer II New College Grad- Master's", "[2027] Senior Machine Learning Engineer - PhD Early Career".
  - `graduate` with none of the words above counts only before a role word, with up to three words between: "Graduate Deep Learning Researcher", "Graduate Software Engineer", "Graduate Analyst". The role words are `engineer`, `developer`, `programmer`, `analyst`, `researcher`, `scientist`, `consultant`, `designer`, `architect`, `accountant`, `trader`, `trainee` and `nurse`, and the list grows when a real new-grad title is left out. A job about graduates has no such word ("Graduate Program Manager", "Graduate Recruiter", "Graduate Admissions Coordinator", "Graduate School Advisor", "Graduate Research Assistant"). A school word between the two also stops the match (`school`, `student`, `studies`, `program`, `admissions`, `education`), as in "Graduate School Data Analyst" and "Graduate Student Researcher". "Post-Graduate" does not count.
  - Not matched: "Junior", "Student Worker", "Early-Mid Career", "Early to Mid Career", and "Graduate" after the role ("Software Engineer, Graduate").

- **Country:** United States only. The loader takes a posting only when at least one of its normalized locations is in the United States (`inUnitedStates` in `src/pipeline/normalize.ts`), and the source has no option for other countries. A posting is left out when it has no location, when its locations are all in other countries, and when no location reads as a place: a city with no state or country ("Toronto", "Bucharest") or a list of such cities.
  - "Remote" with no country is not taken as the United States. Lever gives a `country` for the primary location, so a Lever "Remote" follows that country. Ashby gives an address, so "Remote" follows `addressCountry`, and the location name is read only when the posting has no address. Greenhouse gives only names: "Remote US", "US-Remote" and "Remote in the US" are in the United States, "Remote Canada" is not, and "Remote" alone falls back to the offices and is left out when they name no place either.
  - A two-letter code with no city before it is not read as a state. "CA-Remote" on a Greenhouse board is remote work in Canada.
  - Known wrong reads: "Toronto, CA" reads as California and is kept, and a comma list that names the country only in one part ("San Francisco, Seattle, Remote in the US") is left out unless an office names the United States.

- **Field Mapping** (`normalizeAtsPosting` in `src/pipeline/normalize.ts`):

| Field | Greenhouse | Lever | Ashby |
| -------------- | -------------- | -------------- | -------------- |
| title | `title` | `text` | `title` |
| description | `content`, HTML with its tags escaped, turned into plain text | `descriptionPlain`, then each of `lists` (name and items), then `additionalPlain` | `descriptionPlain` |
| applicationUrl and sourceUrl | `absolute_url` | `hostedUrl` | `jobUrl` |
| postedAt | `first_published` | `createdAt` (milliseconds) | `publishedAt` |
| deadline | `application_deadline` when set, otherwise the text | the text | the text |
| organization | `company_name`, or the board list's employer when it is empty | the board list's employer | the board list's employer |
| location | `location.name`, with the parts between `;` read one by one. When no part reads as a place, each `offices[].location`, or the office's `name` when it has no location ("US", "Remote - USA") | each of `categories.allLocations`; `country` gives the country of the primary one | `address.postalAddress` and each `secondaryLocations[].address` |
| workMode | `remote` when `location.name` has the word, otherwise `null` | `workplaceType` | `workplaceType` |
| compensation | none in the list response | `salaryRange` | the `Salary` part of `compensation.summaryComponents`, or `scrapeableCompensationSalarySummary` as text only |

  - `summary` is `null`, and `status` is `active` unless the deadline has passed.
  - `description` holds the same 1,000-character preview as a Freehire row. The education levels are read from the title and the full text with the same rule (`educationLevelsIn`).
  - `deadline` from the text uses the Freehire rule (`deadlineIn`). The source drops a date that has already passed. The board still lists the posting, and an old posting that is reused each year says "apply by January 15" with no year.
  - `applicationUrl` is the posting page on the employer's own board. The source skips a posting whose URL is not http(s), or that has no id or title.
  - `postedAt` can be years old. Lever gives the day the posting was created, and employers reuse a posting from one year to the next: 41 of the 145 Lever rows in the check below were more than a year old.
  - `organization` for Lever and Ashby is the employer name in the board list, because those APIs name no employer. The name was Simplify's `company_name` for that board, and the entries that named another company than the board's page now carry the page's name (see "Board list"). Greenhouse's `company_name` is the label the employer gave the board, for example "Akuna Capital On-Campus Interviews".
  - `location` keeps the state only for the United States, as Freehire rows do. A place is read from "Austin, TX", "Austin, Texas, United States", "Paris, France", "Remote US", "Remote in the US" or "United States". A two-letter code or a name that is both a US state and a country reads as the state ("Atlanta, Georgia", "Gary, IN"), unless Lever's `country` says otherwise. A city with no state or country ("Toronto") and a list of cities in one string ("San Francisco, Seattle, New York") give no location, apart from the country that Lever names. "Boston, New York" would read as a city in New York state.
  - `compensation` needs an amount, a three-letter currency and a period of an hour, a day, a month or a year (Lever `per-hour-wage`, Ashby `1 HOUR`). The source stores the numbers as the employer entered them, and one Ashby posting in the check gave an hourly rate with a yearly period (`$35–$75/year`). Greenhouse gives `pay_input_ranges` only on the request for one posting, which this source does not send.
  - `fields` stays unset. The department and team are the employer's own labels ("5112 General University", "Delta", "R&D"), with no clear map to the seeded fields.

- **Dedup Strategy:** `<ats>:<board token>:<posting id>` as `external_id`, for example `greenhouse:stripe:8194291` or `lever:palantir:7d69cf8a-06fd-4f05-bd84-27149db29c4d`. A posting on two boards of one employer has two ids and stays two rows. The loader then runs the cross-board dedupe (see "Duplicate listings" in `docs/data-model.md`). Freehire's `url` is the same employer posting URL, so an ATS row and a Freehire row of one Lever or Ashby job carry one posting identity (`postingIdentity` in `src/pipeline/dedupe.ts`). The rule links them although both sit on one board. A Freehire URL can end in `/apply` or carry `utm_source`, and the identity ignores both. The two rows need the same normalized title. A Greenhouse posting that Freehire has under `job-boards.greenhouse.io/<token>` and this source under the employer's own site (`gh_jid=<id>`) has two identities. Those rows link through the key, which needs the organization name, the title and the locations to normalize to the same text, and a test pins that for one job. Two postings on one board with one title, one place and different ids stay two visible rows and show under `ambiguous` in the `dedupe` report.

- **Refresh:** no schedule yet. Each run closes the stored rows that left a board. After the run reads a board, an active `ats-boards` row of that board (its `external_id` starts with `<ats>:<token>:`) that the run does not load gets the status `closed`. Freehire and Grants.gov rows have the same status when their source says a posting is no longer open, and `expired` stays the status for a passed deadline.
  - The run closes nothing on a board whose request failed, that returned no postings, that `--max-results` stopped before its last posting, or that has a posting the normalizer rejected. A response that was cut is invalid JSON and counts as a failed request. A run with `--ats` or `--board` closes rows only on the boards it read.
  - A posting that the board still lists is closed as well when the role check or the United States filter no longer keeps it. The stored rows then match what the source loads today, also after a change to either rule.
  - A closed row becomes `active` again when a later run loads its posting, because the upsert writes the status of the record.
  - When the closed row was the visible row of a duplicate group, the same run makes an active row of the group visible. A Freehire copy of the posting then shows until Freehire closes it too.

### Coverage (checked 2026-11-28)

The fetcher and the normalizer ran over 15 board responses: the three saved samples (Stripe on Greenhouse, Palantir on Lever, Skydio on Ashby) and one live response from each of 12 boards in the list, four for each ATS, fetched once on 2026-11-28 with at least 1.5 seconds between requests. All 12 returned HTTP 200 in the documented shape. The check wrote nothing to a database, and no live response is in the repository.

| | Greenhouse (5 boards) | Lever (5 boards) | Ashby (5 boards) | All |
| -------------- | -------------- | -------------- | -------------- | -------------- |
| postings read | 3,691 | 1,537 | 1,170 | 6,398 |
| student roles | 143 | 197 | 94 | 434 |
| left out: other country | 25 | 52 | 4 | 81 |
| left out: no place read | 3 | 0 | 0 | 3 |
| kept, in the United States | 115 | 145 | 90 | 350 |
| internship / new grad | 82 / 33 | 107 / 38 | 66 / 24 | 255 / 95 |
| deadline | 0 | 0 | 0 | 0 |
| pay | 0 | 10 (6.9%) | 25 (27.8%) | 35 (10%) |
| work mode | 0 | 145 (100%) | 73 (81.1%) | 218 (62.3%) |
| a US location with a city and a state | 113 (98.3%) | 132 (91%) | 90 (100%) | 335 (95.7%) |
| education levels | 103 (89.6%) | 91 (62.8%) | 71 (78.9%) | 265 (75.7%) |

The rows from "internship / new grad" down count the 350 kept rows. Every kept row had a title, a description, a posting URL, a posting date and an organization, and none failed to normalize. No posting set Greenhouse's `application_deadline`, and no text gave a deadline.

No student role had an empty location or a "Remote" with no country. The 3 with no place read were Stripe roles in Bucharest and Barcelona, whose offices are named "RO-Bucharest" and "ES-Barcelona". Across all 6,398 postings, 247 gave no place. None of them names a place in the United States except one "Toronto or Chicago". The 15 kept rows with no city and state are 13 Veeva rows written as "Massachusetts - Boston", which keep the country that Lever gives, and 2 Stripe rows that list cities under the office "US".

The role check dropped 2 of the 400 rows that the first rule kept ("Program Manager, Intern Experience" and "Head of Early Career Recruiting") and added 36 with `entry level` in the title: 35 Veeva consulting roles and "Technical Recruiter (Entry Level)". The "Graduate" rule adds none of the 6,398 postings: the only title with the word is "Software Development Engineer - New Graduate", which the check already kept. Freehire now runs the same check (see "Role check" in the Freehire section).

## USAJOBS

- **Source name:** `usajobs`

- **Run:** `npm run ingest -w @radar/ingestion -- usajobs [--max-results=N]`. One run reads the hiring path for students and then the one for recent graduates. `--max-results` caps the postings the run keeps from each path, before the United States filter. In the summary line, `fetched` counts the postings of both paths that pass the grade limit, with a posting that both paths return counted once.

- **URL:** `GET https://data.usajobs.gov/api/Search?HiringPath=<student|graduates>&Fields=Full&ResultsPerPage=500&Page=<n>`. Docs: <https://developer.usajobs.gov/api-reference/get-api-search>. The Search API returns only announcements that are open now.

- **Access Method:** `politeFetch` with the three headers the API requires: `Host: data.usajobs.gov`, `User-Agent` set to the email address the key was issued to, and `Authorization-Key` set to the key. The key and the address come from `USAJOBS_API_KEY` and `USAJOBS_USER_AGENT` in the repository-root `.env` (see `.env.example`). The command stops with an error that names the missing variable when one of them is empty. Neither value goes into a log line or into the repository.

- **Rate Limit:** the docs allow up to 500 rows per page and 10,000 rows per query, and they give no request rate. The source asks for 500 rows per page and stops a path at its last page or at 10,000 rows. It sends at most one request per second and retries once on HTTP 429, a 5xx status or a network error. A full run was two requests on 2026-11-28, because each path had fewer than 500 postings. With `Fields=Full`, the `student` response was 2.9 MB for 125 postings.

- **Terms:** the USAJOBS API Terms of Service (<https://developer.usajobs.gov/APIRequest/>) say: "Public Data may be copied, stored, reformatted, adapted, analyzed, published, redistributed, and used for lawful commercial or noncommercial purposes. Prior OPM approval is not required." The same terms forbid us to "falsely represent that a product or service is operated, sponsored, approved, or endorsed by OPM or another federal agency," or to use an official seal or logo. The app must never suggest that OPM endorses it. OPM also asks users to name USAJOBS as the source, to link to the official announcement, to show the date the data was retrieved, and to say that an unofficial product is not operated or endorsed by OPM. Applicants must apply as the announcement says, so the app links to the announcement and takes no application itself.

- **Category:** Internship or New Grad, from the hiring path. A posting that only the `student` path returns is an internship, and one that only the `graduates` path returns is New Grad. A posting that both paths return (59 of 163 in the check) is an internship when its `PositionOfferingType` code is 15328, and New Grad otherwise. The code list `GET https://data.usajobs.gov/api/codelist/positionofferingtypes` names 15328 "Internships" (checked 2026-11-28). It answered with the three headers of the Search API, and a request without them got HTTP 403. The 15328 postings in the check were internships by their own words too ("This is a Pathways Indefinite Internship position", SURF, a Scholarship for Service internship). The others were permanent jobs (15317, "Permanent") and law clerk appointments (15318, "Temporary").
  - Grade limit: the source leaves out a posting whose `UserArea.Details.LowGrade` is 12 or more. Both paths also return supervisory and clinical jobs at GS-12 and GS-13 ("Supervisory Supply Management Specialist", "Dentist (Pediatric)", "VCS - Canteen Chief"). A volunteer post has grade `0` and a pay band has a letter (`G`), and both stay. A title with "law clerk" in it stays at any grade, because the honors programs for LL.M. students start at GS-12 ("Honors Program Law Clerk (LL.M. Students)").
  - The shared role check (`studentRole`) does not run on this source. It would drop 134 of the 155 rows the source keeps, because federal titles rarely carry a student word ("Computer Scientist", "Logistics Management Specialist", "STUDENT TRAINEE"). The hiring path already marks each posting as one for students or recent graduates.

- **Country:** United States only, with the rule of the ATS boards (`inUnitedStates`). A posting loads when at least one of its duty stations is in the United States, and it keeps its stations abroad too. USAJOBS gives `CountryCode: "United States"` for Puerto Rico, Guam, the U.S. Virgin Islands, American Samoa and the Northern Mariana Islands, so they count as the United States. Puerto Rico keeps its name as the state, and the other territories have no state. No posting in the check had only stations abroad.

- **Field Mapping** (`normalizeUsajobs` in `src/pipeline/normalize.ts`; every key is under `MatchedObjectDescriptor` unless the table says otherwise):

| Field | Source |
| -------------- | -------------- |
| externalId | `MatchedObjectId`, the control number of the announcement |
| title | `PositionTitle` |
| description | `UserArea.Details.JobSummary`, each of `UserArea.Details.MajorDuties`, `QualificationSummary` and `UserArea.Details.Education`, joined |
| applicationUrl and sourceUrl | `PositionURI` (`ApplyURI` held the same URL) |
| applicationDeadline | the day of `ApplicationCloseDate` |
| postedAt | the day of `PublicationStartDate` |
| organization | `OrganizationName`, or `DepartmentName` when it is empty |
| location | each entry of `PositionLocation` |
| workMode | `UserArea.Details.RemoteIndicator` and `UserArea.Details.TeleworkEligible` |
| compensation | the first `PositionRemuneration` entry |
| fields | the occupational series in `JobCategory[].Code` |
| educationLevels | `QualificationSummary` and `UserArea.Details.Education` |

  - `summary` is `null`. `status` is `active` unless the deadline has passed.
  - `description` holds the same 1,000-character preview as the other job sources.
  - `applicationUrl` and `sourceUrl` are the announcement page on usajobs.gov. The API writes it as `https://www.usajobs.gov:443/job/<id>`, and the source stores it without the `:443`. The docs show an `ApplyURI` with `PostingChannelID=RESTAPI`, but in the check it was the same URL as `PositionURI` in every posting. The source skips a posting whose URL is not http(s), or that has no id or title.
  - `applicationDeadline` and `postedAt`: the API writes dates with no time zone ("2027-01-13T23:59:59.9970"), so the source reads only the day. The deadline is the end of that day in UTC, as for the other sources, and `postedAt` is the start of it. The announcements say they close at 11:59 PM Eastern Time ("must be submitted by 11:59 PM (ET)"), so the stored deadline is a few hours earlier than the real one.
  - `organization` is the hiring agency ("Veterans Health Administration"), not the department above it ("Department of Veterans Affairs"). A department holds thousands of postings, and the agency is the name the announcement shows.
  - `location`: `CountryCode` and `CountrySubDivisionCode` are names ("United States", "California"). The city is the last part of `CityName` that is not the state or the country: "Pentagon, Arlington, Virginia" gives Arlington. When `PositionLocationDisplay` says "Multiple Locations" (135 of 222 postings in the check), the source does not read that label. It keeps every entry of `PositionLocation` as its own location. One FAA posting lists 1,176 stations. "Anywhere in the U.S. (remote job), United States" gives the United States with no city. Known wrong reads: "Saipan, Mariana Island, Northern Mariana Islands" gives the city "Mariana Island", and "Pearl Harbor Naval Base, Oahu, Hawaii" gives "Oahu".
  - `workMode`: `remote` when `RemoteIndicator` is `true`, `hybrid` when `TeleworkEligible` is `true` (some days at home, the rest at the duty station), and `onsite` when both are `false`. Every posting in the check had both keys. A posting without them gets no work mode.
  - `compensation`: `MinimumRange` and `MaximumRange` in US dollars, with `RateIntervalCode` `PA` as a year, `PM` as a month, `PD` as a day and `PH` as an hour. Two other codes came up in the check: `WC` "Without Compensation" (14 volunteer posts) and `ST` "Student Stipend Paid" (2 SURF fellowships). For those, the source stores the `Description` text and no amounts.
  - `fields`: the first two digits of the series name its OPM group. A group maps to a seeded field only when all its series sit in that field: 02, 03, 05, 11 and 20 to Business, 04 and 13 to Science, 06 to Healthcare, 08 to Engineering, 09 and 12 to Legal, 15 to Data Science, 17 to Education, 18 to Public Safety, and 22 to Computer Science. Series 1550 is Computer Science, 0185 is Social Services, and 2500 and up (the trade and labor jobs of the Federal Wage System) are Skilled Trades. The other groups give no field, for example 00 (miscellaneous), 01 (social science, which holds economists) and 10 (information and arts). A Pathways student trainee series ends in 99 and is in its group ("0899" is Engineering).
  - `educationLevels` use the shared rule (`educationLevelsIn`). A federal qualification text gives the education for each grade of the posting, for example "To qualify for a GS-07: Completion of 1 full year of graduate level education, or bachelor's degree with Superior academic Achievement", so most rows get several levels.

- **Dedup Strategy:** `MatchedObjectId` as `external_id`. A posting that both hiring paths return loads once. The loader then runs the cross-source dedupe (see "Duplicate listings" in `docs/data-model.md`).

- **Refresh:** no schedule yet. The source has no closing step like the one of the ATS boards. Every posting has a closing date, and the loader marks a row `expired` when that date has passed. An announcement that an agency cancels before its closing date stays `active` until that date.

### Coverage (checked 2026-11-28)

The fetcher and the normalizer ran over one live response from each hiring path, read on 2026-11-28 with two requests. The counts below are from a second run over the same responses, after the law clerk exemption. The check wrote nothing to a database, and no live response is in the repository. The test fixture (`test/fixtures/usajobs-search.json`) holds 8 of these postings, cut to the keys the source reads.

| | Count |
| -------------- | -------------- |
| `student` path (`SearchResultCountAll`) | 125 |
| `graduates` path (`SearchResultCountAll`) | 97 |
| unique postings / in both paths | 163 / 59 |
| left out: grade 12 or more | 8 |
| left out: no duty station in the United States | 0 |
| kept, in the United States | 155 |
| internship / new grad | 104 / 51 |
| deadline | 155 (100%) |
| pay with amounts / pay as text only | 139 (89.7%) / 16 |
| work mode: onsite / hybrid / remote | 121 / 32 / 2 |
| a location / a US location | 155 (100%) / 155 (100%) |
| a US location with a city and a state | 152 (98%) |
| education levels | 141 (91.0%) |
| field | 127 (81.9%) |

The rows from "internship / new grad" down count the 155 kept rows. Every kept row had a title, a description, a posting date and an organization, and none failed to normalize. The 155 rows hold 2,743 locations.
