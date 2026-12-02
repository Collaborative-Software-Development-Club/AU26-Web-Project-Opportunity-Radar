import * as cheerio from 'cheerio';
import { ATS_BOARDS_SOURCE_NAME, atsBoardPrefix, type AtsName, type AtsPosting, type AtsRecord } from '../sources/ats-boards';
import { FREEHIRE_SOURCE_NAME, type FreehireJob, type FreehireRecord } from '../sources/freehire';
import { GRANTS_GOV_SOURCE_NAME, type GrantsGovSearchHit } from '../sources/grants-gov';
import type { RawOpportunity } from '../sources/types';
import { USAJOBS_SOURCE_NAME, type UsajobsRecord } from '../sources/usajobs';

export type NormalizedOrganization = { name: string; slug: string };
export type NormalizedField = { slug: string; name: string };
export type NormalizedLocation = { city: string | null; stateRegion: string | null; country: string; countryCode: string | null };
export type NormalizedCompensation = {
	compensationType: 'pay';
	isPaid: boolean;
	minAmount: string | null;
	maxAmount: string | null;
	currency: string;
	period: 'hour' | 'day' | 'month' | 'year';
};

// The one shape every source hands to the loader: an opportunities row plus its category and pay text.
// The optional fields are left undefined by sources that cannot supply them, so the loader leaves existing values alone.
export type NormalizedOpportunity = {
	title: string;
	slug: string;
	summary: string | null;
	description: string | null;
	applicationUrl: string;
	sourceUrl: string;
	applicationDeadline: Date | null;
	externalId: string;
	sourceType: 'api' | 'scrape';
	sourceName: string;
	postedAt: Date | null;
	status: 'active' | 'closed' | 'expired';
	category: { slug: string; name: string };
	compensationText: string | null;
	organization?: NormalizedOrganization | null;
	workMode?: 'remote' | 'hybrid' | 'onsite' | null;
	locations?: NormalizedLocation[];
	fields?: NormalizedField[];
	// Names of the seeded education_levels rows.
	educationLevels?: string[];
	compensation?: NormalizedCompensation | null;
};

// Date-only deadlines stay open through the whole day.
function endOfUtcDay(year: number, monthIndex: number, day: number): Date | null {
	const date = new Date(Date.UTC(year, monthIndex, day, 23, 59, 59, 999));
	return date.getUTCMonth() === monthIndex && date.getUTCDate() === day ? date : null;
}

const statusFor = (deadline: Date | null, now: Date): 'active' | 'expired' =>
	deadline && deadline.getTime() < now.getTime() ? 'expired' : 'active';

function parseGrantsGovDate(value: unknown, field: string): Date | null {
	if (value === undefined || value === null || value === '') return null;
	if (typeof value !== 'string') throw new Error(`Grants.gov ${field} must be a date string.`);

	const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
	if (!match) throw new Error(`Grants.gov ${field} has an invalid date: ${value}.`);
	const [, month, day, year] = match;
	const date = endOfUtcDay(Number(year), Number(month) - 1, Number(day));
	if (!date) throw new Error(`Grants.gov ${field} has an invalid calendar date: ${value}.`);
	return date;
}

export function normalizeGrantsGovOpportunity(
	record: GrantsGovSearchHit,
	now = new Date(),
): NormalizedOpportunity {
	const externalId = typeof record.id === 'string' ? record.id.trim() : '';
	const title = typeof record.title === 'string' ? record.title.trim() : '';
	if (!externalId) throw new Error('Grants.gov opportunity is missing its ID.');
	if (!title) throw new Error(`Grants.gov opportunity ${externalId} is missing its title.`);

	const applicationDeadline = parseGrantsGovDate(record.closeDate, 'closeDate');
	const rawStatus = typeof record.oppStatus === 'string' ? record.oppStatus.toLowerCase() : '';
	const status = rawStatus === 'closed' || rawStatus === 'archived' ? 'closed' : statusFor(applicationDeadline, now);
	const detailUrl = `https://www.grants.gov/search-results-detail/${encodeURIComponent(externalId)}`;

	return {
		title,
		slug: `grants-gov-${externalId.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}`,
		summary: null,
		description: null,
		applicationUrl: detailUrl,
		sourceUrl: detailUrl,
		applicationDeadline,
		externalId,
		sourceType: 'api',
		sourceName: GRANTS_GOV_SOURCE_NAME,
		postedAt: null,
		status,
		category: { slug: 'grant', name: 'Grant' },
		compensationText: null,
	};
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// Scholarships360 shows deadlines like "Jul 31, 2027"; anything else ("Rolling") has no fixed deadline.
function parseScholarships360Deadline(value: string | undefined): Date | null {
	const match = /^([a-z]{3})[a-z]* (\d{1,2}), (\d{4})$/i.exec(value ?? '');
	if (!match) return null;
	const month = MONTHS.indexOf(match[1]!.toLowerCase());
	return month < 0 ? null : endOfUtcDay(Number(match[3]), month, Number(match[2]));
}

export function normalizeScholarships360(raw: RawOpportunity, now = new Date()): NormalizedOpportunity {
	const applicationDeadline = parseScholarships360Deadline(raw.deadline);
	return {
		title: raw.title.trim(),
		// The external ID is a SHA-256 hex digest, so its prefix is already slug-safe and unique.
		slug: `${raw.sourceName}-${raw.externalId.slice(0, 16)}`,
		summary: null,
		description: raw.description?.trim() || null,
		applicationUrl: raw.applicationUrl,
		sourceUrl: raw.sourceUrl,
		applicationDeadline,
		externalId: raw.externalId,
		sourceType: raw.sourceType,
		sourceName: raw.sourceName,
		postedAt: null,
		status: statusFor(applicationDeadline, now),
		category: { slug: 'scholarship', name: 'Scholarship' },
		compensationText: raw.compensation?.trim() || null,
	};
}

// Devpost shows submission windows like "Oct 20 - Nov 25, 2026", "Dec 30, 2026 - Jan 02, 2027",
// "Nov 04 - 06, 2026", or a single "Nov 04, 2026". The deadline is the end of the window.
function parseDevpostDeadline(value: string | undefined): Date | null {
	if (!value) return null;
	const parts = value.split(/\s+[-–]\s+/);
	const start = parts[0]!.trim();
	const end = parts[parts.length - 1]!.trim();

	const full = /^([a-z]{3})[a-z]* (\d{1,2}), (\d{4})$/i.exec(end);
	if (full) {
		const month = MONTHS.indexOf(full[1]!.toLowerCase());
		return month < 0 ? null : endOfUtcDay(Number(full[3]), month, Number(full[2]));
	}

	// End has no month ("06, 2026"), so borrow the month from the start.
	const dayOnly = /^(\d{1,2}), (\d{4})$/.exec(end);
	const startMonth = /^([a-z]{3})/i.exec(start);
	if (!dayOnly || !startMonth) return null;
	const month = MONTHS.indexOf(startMonth[1]!.toLowerCase());
	return month < 0 ? null : endOfUtcDay(Number(dayOnly[2]), month, Number(dayOnly[1]));
}

export function normalizeDevpost(raw: RawOpportunity, now = new Date()): NormalizedOpportunity {
	const applicationDeadline = parseDevpostDeadline(raw.deadline);
	return {
		title: raw.title.trim(),
		slug: `devpost-${raw.externalId.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}`,
		summary: null,
		description: raw.description?.trim() || null,
		applicationUrl: raw.applicationUrl,
		sourceUrl: raw.sourceUrl,
		applicationDeadline,
		externalId: raw.externalId,
		sourceType: raw.sourceType,
		sourceName: raw.sourceName,
		postedAt: null,
		status: statusFor(applicationDeadline, now),
		category: { slug: 'hackathon', name: 'Hackathon' },
		compensationText: raw.compensation?.trim() || null,
	};
}
const JOB_CATEGORIES = {
	internship: { slug: 'internship', name: 'Internship' },
	'new-grad': { slug: 'new-grad', name: 'New Grad' },
} as const;

// Freehire job categories (enrichment.category) per seeded field. `other`, `design` and `support` get no field: most
// `design` hits are engineering design jobs, and most `support` hits are internships with "Support" in the title.
const FREEHIRE_FIELD_CATEGORIES: Record<string, string> = {
	'Computer Science': 'software_engineering backend frontend fullstack mobile devops sre network_engineering system_administration it_support qa security blockchain architecture developer_relations ai_engineering',
	'Data Science': 'data_engineering data_science data_analytics ml_ai',
	Engineering: 'hardware embedded telecommunications_engineering engineering_design industrial_engineering manufacturing occupational_safety',
	Business: 'product project_management marketing sales business_analysis solutions_engineering customer_success recruiting hr finance operations management administration logistics',
	Healthcare: 'healthcare',
	// No field fits creative, technical_writing or personal_services well; each sits with its nearest group.
	Design: 'creative technical_writing',
	Education: 'education',
	Science: 'science',
	Legal: 'legal',
	'Skilled Trades': 'skilled_trades',
	'Hospitality and Retail': 'hospitality retail personal_services',
	'Social Services': 'social_services',
	'Public Safety': 'public_safety',
};
const FREEHIRE_FIELDS = new Map(Object.entries(FREEHIRE_FIELD_CATEGORIES).flatMap(([name, categories]) =>
	categories.split(' ').map(category => [category, { slug: name.toLowerCase().replaceAll(' ', '-'), name }] as const)));

// Degree words per stored education level: the degree an applicant is pursuing, or has just completed for a new-grad role.
// Words match in any case; abbreviations only as written ("MS", not the "ms" of latency).
// A degree named as preferred or a plus counts too: the levels list every degree a posting names, not only the required one.
// Graduate study with no level named ("graduate student", "advanced degree") is in both Master and PhD.
// A college class-year word counts only in a student context ("rising junior", "junior or senior standing", "current
// juniors"), never as a job level ("Senior Engineer", "junior staff") and never after "high school".
const CLASS_YEAR = String.raw`(?<!high school\s)(?:freshm[ae]n|sophomores?|juniors?|seniors?)`;
// What may follow a class-year word that stands as a noun. A job title ("senior engineers") is not in the list.
const AFTER_CLASS_YEAR = String.raw`(?=\s*(?:[,.;:)/]|$|(?:or|and|in|at|with|who|pursuing|majoring|studying|enrolled|preferred|students?|standing|years?|status)(?![\w-])))`;
const STUDENT_STAGE = new RegExp([
	String.raw`\b(?:rising|graduating)\s+${CLASS_YEAR}\b`,
	String.raw`\b(?:college|university|undergraduate|undergrad|current|incoming|entering)\s+${CLASS_YEAR}\b${AFTER_CLASS_YEAR}`,
	String.raw`\b${CLASS_YEAR}[- ](?:year|standing|status)\b(?!\s+(?:in|of|at)\s+high school)`,
	String.raw`\b${CLASS_YEAR}\s*(?:,|/|&|or|and)\s*(?:or\s+|and\s+)?(?:rising\s+)?${CLASS_YEAR}\b${AFTER_CLASS_YEAR}`,
	String.raw`(?<!high school\s)\b(?:freshm[ae]n|sophomores?|(?:upper|under)[- ]?class(?:man|men))\b`,
	// A phrase with no level counts only when it names a college or university as the place of study.
	String.raw`\b(?:enrolled|enrollment|pursuing)\s+(?:in\s+|at\s+)?(?:or [a-z ]{1,30}? from\s+)?(?:an?\s+|the\s+)?(?:(?:accredited|four[- ]year|4[- ]year)\s+)*(?:college|university)\b`,
].join('|'), 'im');

const DEGREE_PATTERNS: [level: string, ...patterns: RegExp[]][] = [
	['High School', /high school|secondary school diploma/i, /\bGED\b/],
	['Associate', /associate['’]?s?\s+degree|associate of (arts|science|applied)|\b(two|2)-year degree/i, /\bA\.?A\.?S\.?\b|\bADN\b/],
	['Bachelor',
		/\b(four|4)-year degree|bachelor|undergrad|baccalaureate|college (degree|student)|university student/i,
		/\bB\.?S\.?c?\b|\bB\.?A\.?\b(?=\s*(\/|or|in|degree|,))|\bBS(N|EE|ME)\b/,
		STUDENT_STAGE],
	['Master',
		/\bmaster['’]?s\b|\bmasters?\s+(of|in|degree|program|student)|(?<!new )\bgraduate (degree|student|program|school)|advanced degree/i,
		// shortcut: "MS" after a capitalized word and a comma, or before a ZIP code, is read as Mississippi, so "Computer Science, MS" is missed; list the degree words allowed before the comma if postings write it that way.
		/(?<![A-Z][a-z]+,\s*)\bM\.?S\.?c?\b(?!\s*(Office|Excel|Word|Teams|Project|SQL|Access|Outlook|PowerPoint|Dynamics|Azure)|\s+\d{5}\b)|\bMBA\b|\bMS[WN]\b|\bMPH\b|\bM\.?Eng\b/],
	['PhD',
		/doctora|medical school|law school|postdoc|(?<!new )\bgraduate (degree|student|program|school)|advanced degree/i,
		/\bPh\.?\s?D|\bPHD\b|\bPsy\.?D|\bPharm\.?D|\bDNP\b|\bDPT\b|\bM\.D\.|\bMD\b(?=\s*(\/|degree|student|candidate))|\bD\.O\.|\bJ\.?D\.?\b(?=\s*(\/|or|degree|student|candidate))|\bDVM\b/],
];
export const educationLevelsIn = (text: string): string[] =>
	DEGREE_PATTERNS.filter(([, ...patterns]) => patterns.some(pattern => pattern.test(text))).map(([level]) => level);
const FREEHIRE_EDUCATION_LEVELS = new Map([['bachelor', 'Bachelor'], ['master', 'Master'], ['phd', 'PhD']]);

const textOf = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const DESCRIPTION_PREVIEW_LENGTH = 1000;
// The API list returns the description of every row, so only a preview is stored, cut at a word.
const descriptionPreview = (text: string): string =>
	(text.length > DESCRIPTION_PREVIEW_LENGTH ? `${text.slice(0, DESCRIPTION_PREVIEW_LENGTH).replace(/\s+\S*$/, '')}…` : text);
const stringsOf = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map(item => item.trim()) : [];

// Stored locations use full state names ("Ohio"), and the API's location filter matches on them.
const US_STATES: Record<string, string> = {
	AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
	DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
	IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
	MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
	NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
	NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
	PR: 'Puerto Rico', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas',
	UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};
const US_STATE_NAMES = new Map(Object.values(US_STATES).map(name => [name.toLowerCase(), name]));
const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });

// "Austin, TX USA", "Austin, TX, US" and "Austin, Texas, United States" all name the state right after the city.
function usState(display: string, city: string): string | null {
	const escaped = city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const after = new RegExp(`${escaped},\\s*([^,;]+)`).exec(display)?.[1]?.replace(/\s+(USA|US)$/, '').trim() ?? '';
	return US_STATES[after] ?? US_STATE_NAMES.get(after.toLowerCase()) ?? null;
}

// Freehire gives canonical cities and ISO countries; the state only appears in the display string ("Austin, TX USA").
function freehireLocations(job: FreehireRecord['job']): NormalizedLocation[] {
	const codes = stringsOf(job.countries).map(code => code.toUpperCase()).filter(code => /^[A-Z]{2}$/.test(code));
	const country = (code: string) => countryNames.of(code) ?? code;
	const cities = stringsOf(job.cities);
	// shortcut: a multi-country posting doesn't say which city is in which country, so it keeps countries only; match cities via `metros` if non-US searches are added.
	if (!cities.length || codes.length !== 1) return codes.map(code => ({ city: null, stateRegion: null, country: country(code), countryCode: code }));
	const code = codes[0]!;
	const display = textOf(job.location);
	return cities.map(city => ({ city, stateRegion: code === 'US' ? usState(display, city) : null, country: country(code), countryCode: code }));
}

// An application deadline is read only where a deadline phrase stands right before a date with a month and a day:
// "CLOSING DATE: 1/15/2027", "Please apply by December 31, 2026", "Applications will close on 8th February 2027".
// Numeric dates are read month first, as US postings write them.
const MONTH_NAME = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?`;
const DEADLINE = new RegExp(
	String.raw`(?<!priority\s(?:application\s)?)(?:clos(?:ing|e) date|\bcloses:|deadline to apply|deadline\s+for\s+[^.\n:]{1,60}?(?:\s+is|:)|deadline\b|applications?\s+(?:window\s+)?(?:for\s+(?:this|the)\s+\w+\s+)?(?:will\s+)?(?:close|closes|closing|are due|due)|apply\s+(?:by|before|no later than)|(?:accepted|accepting applications(?:\s+for\s+(?:this|the)\s+\w+)?|open)\s+(?:through|until)|posting (?:closes|end date|expiration date)|(?:anticipated|expected|scheduled)\s+to\s+(?:close|expire)|submit\b[^.\n]{0,80}?\b(?:by|until|no later than))`
	+ String.raw`\W*(?:(?:is|on|by|no later than)\b\W*)?(?:[a-z]+day,?\s+)?`
	+ String.raw`(?:(\d{1,2})/(\d{1,2})(?:/(\d{4}|\d{2}))?(?![\d/])|${MONTH_NAME}\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4}))?|(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTH_NAME}(?:,?\s+(\d{4}))?)`,
	'gi');

// The first stated deadline that falls on or after the posting date and at most 12 months after it. A date with no year
// takes the first year that puts it on or after the posting date. Like the other sources, the deadline is the end of that UTC day.
function deadlineIn(text: string, postedAt: Date | null): Date | null {
	if (!postedAt) return null;
	const latest = new Date(postedAt);
	latest.setUTCFullYear(latest.getUTCFullYear() + 1);
	const soon = new Date(postedAt);
	soon.setUTCMonth(soon.getUTCMonth() + 6);
	const monthIndex = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase());
	for (const match of text.matchAll(DEADLINE)) {
		const [month, day, year] = match[1] ? [Number(match[1]) - 1, match[2], match[3]]
			: match[4] ? [monthIndex(match[4]), match[5], match[6]] : [monthIndex(match[8]!), match[7], match[9]];
		const years = year ? [Number(year.length === 2 ? `20${year}` : year)] : [postedAt.getUTCFullYear(), postedAt.getUTCFullYear() + 1];
		for (const candidate of years) {
			const deadline = endOfUtcDay(candidate, month, Number(day));
			if (deadline && deadline >= postedAt && deadline <= (year ? latest : soon)) return deadline;
		}
	}
	return null;
}

const PAY_PERIODS = new Set(['hour', 'day', 'month', 'year']);
// numeric(12, 2) holds up to 10 digits before the point.
const validAmount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1e10;

// Returns structured pay plus display text, or nulls when a value is missing or malformed (the job still loads).
function payOf(min?: unknown, max?: unknown, rawCurrency?: unknown, period?: unknown): { compensation: NormalizedCompensation | null; text: string | null } {
	const none = { compensation: null, text: null };
	const currency = textOf(rawCurrency).toUpperCase();
	const hasMin = validAmount(min);
	const hasMax = validAmount(max);
	if ((!hasMin && !hasMax) || (hasMin && hasMax && min > max)) return none;
	if (!/^[A-Z]{3}$/.test(currency) || typeof period !== 'string' || !PAY_PERIODS.has(period)) return none;

	const money = new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2, minimumFractionDigits: 0 });
	const range = hasMin && hasMax ? (min === max ? money.format(min) : `${money.format(min)}–${money.format(max)}`)
		: hasMin ? `From ${money.format(min)}` : `Up to ${money.format(max as number)}`;
	return {
		compensation: {
			compensationType: 'pay',
			isPaid: true,
			minAmount: hasMin ? min.toFixed(2) : null,
			maxAmount: hasMax ? max.toFixed(2) : null,
			currency,
			period: period as NormalizedCompensation['period'],
		},
		text: `${range}/${period}`,
	};
}

function freehireCompensation(enrichment: unknown): ReturnType<typeof payOf> {
	if (!enrichment || typeof enrichment !== 'object') return payOf();
	const { salary_min: min, salary_max: max, salary_currency: currency, salary_period: period } = enrichment as Record<string, unknown>;
	return payOf(min, max, currency, period);
}

// The slug is the source's own when it is well formed, and otherwise made from the name.
function organizationOf(rawName: unknown, rawSlug?: unknown): NormalizedOrganization | null {
	const name = textOf(rawName).slice(0, 255);
	if (!name) return null;
	const given = textOf(rawSlug).toLowerCase();
	const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(given) ? given : name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
	return slug ? { name, slug: slug.slice(0, 255) } : null;
}

const freehirePostedAt = (job: FreehireJob): Date | null => {
	const posted = typeof job.posted_at === 'string' ? new Date(job.posted_at) : null;
	return posted && !Number.isNaN(posted.getTime()) ? posted : null;
};

const FREEHIRE_UNSEEN_DAYS = 14;

export type FreehireCheck = { close: 'gone' | 'closed' | 'unseen' | null; deadline: Date | null };

export function checkFreehireJob(job: FreehireJob | null, now: Date): FreehireCheck {
	if (!job) return { close: 'gone', deadline: null };
	if (job.closed_at) return { close: 'closed', deadline: null };
	const seen = typeof job.last_seen_at === 'string' ? Date.parse(job.last_seen_at) : NaN;
	if (now.getTime() - seen > FREEHIRE_UNSEEN_DAYS * 86_400_000) return { close: 'unseen', deadline: null };
	return { close: null, deadline: deadlineIn(htmlToText(textOf(job.description)), freehirePostedAt(job)) };
}

export function normalizeFreehire({ kind, job }: FreehireRecord): NormalizedOpportunity {
	const publicSlug = textOf(job.public_slug);
	const title = textOf(job.title);
	const url = textOf(job.url);
	if (!publicSlug) throw new Error('Freehire job is missing its public_slug.');
	if (!title) throw new Error(`Freehire job ${publicSlug} is missing its title.`);
	// The URL is rendered as a link for users, so only http(s) gets through.
	if (!/^https?:$/.test(URL.parse(url)?.protocol ?? '')) throw new Error(`Freehire job ${publicSlug} has an invalid url.`);

	const postedAt = freehirePostedAt(job);
	// The agent search returns the whole posting as plain text. Only a preview is stored; the education levels are matched on the full text.
	const text = textOf(job.description);
	const description = descriptionPreview(text);
	const pay = freehireCompensation(job.enrichment);
	const enrichment = (job.enrichment ?? {}) as { category?: unknown; education_level?: unknown; requirements?: unknown; summary?: unknown };
	const field = FREEHIRE_FIELDS.get(textOf(enrichment.category));
	const requirements = Array.isArray(enrichment.requirements)
		? enrichment.requirements.map(item => textOf((item as { text?: unknown } | null)?.text)) : [];
	const named = educationLevelsIn([text, ...requirements].join('\n'));
	// Freehire's education_level is the highest degree a posting accepts; it joins the levels the text names.
	const accepted = FREEHIRE_EDUCATION_LEVELS.get(textOf(enrichment.education_level));
	const workMode = job.work_mode === 'remote' || job.work_mode === 'hybrid' || job.work_mode === 'onsite' ? job.work_mode : null;

	return {
		title,
		slug: `${FREEHIRE_SOURCE_NAME}-${publicSlug.toLowerCase()}`,
		summary: textOf(enrichment.summary) || null,
		description: description || null,
		applicationUrl: url,
		sourceUrl: `https://freehire.me/jobs/${encodeURIComponent(publicSlug)}`,
		applicationDeadline: deadlineIn(text, postedAt),
		externalId: publicSlug,
		sourceType: 'api',
		sourceName: FREEHIRE_SOURCE_NAME,
		postedAt,
		status: job.closed_at ? 'closed' : 'active',
		category: JOB_CATEGORIES[kind],
		compensationText: pay.text,
		organization: organizationOf(job.company, job.company_slug),
		workMode,
		locations: freehireLocations(job),
		fields: field ? [field] : [],
		educationLevels: accepted && !named.includes(accepted) ? [...named, accepted] : named,
		compensation: pay.compensation,
	};
}

const recordOf = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? value as Record<string, unknown> : {});
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const dateOf = (value: unknown): Date | null => {
	const date = typeof value === 'string' || typeof value === 'number' ? new Date(value) : null;
	return date && !Number.isNaN(date.getTime()) ? date : null;
};

// A block end becomes a line break, so "…</p><p>…" does not join two sentences.
const htmlToText = (html: string): string =>
	cheerio.load(html.replace(/<(?:br|\/(?:p|div|li|ul|ol|h[1-6]|tr))\b[^>]*>/gi, '$&\n')).text()
		.replace(/[^\S\n]+/g, ' ').replace(/ ?\n\s*/g, '\n').trim();

const usStateOf = (value: string): string | null => {
	const key = value.replace(/\./g, '');
	return (Object.hasOwn(US_STATES, key) ? US_STATES[key] : US_STATE_NAMES.get(key.toLowerCase())) ?? null;
};
// Country names as Intl spells them, plus the short forms that postings use. Intl.Locale drops retired codes ("SU" for Russia).
const COUNTRY_CODES = new Map([['us', 'US'], ['usa', 'US'], ['united states of america', 'US'], ['uk', 'GB'], ['hong kong', 'HK']]);
for (const first of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
	for (const second of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
		const code = first + second;
		const name = countryNames.of(code);
		if (name && name !== code && new Intl.Locale(`und-${code}`).region === code) COUNTRY_CODES.set(name.toLowerCase(), code);
	}
}
const countryCodeOf = (value: string): string | null => COUNTRY_CODES.get(value.replace(/\./g, '').toLowerCase()) ?? null;

// Like Freehire's rows, a location keeps the state only for the United States.
const placeOf = (city: string, state: string | null, code: string): NormalizedLocation =>
	({ city: city || null, stateRegion: code === 'US' ? state : null, country: countryNames.of(code) ?? code, countryCode: code });

// One place from "Austin, TX", "Austin, Texas, United States", "Paris, France", "Remote US", "Remote in the US" or "United States".
// `knownCode` is the country the ATS gives for this place; without one, a US state wins over a country of the same
// name or code ("Atlanta, Georgia", "Gary, IN"). A two-letter code with no city before it is not read as a state:
// "CA-Remote" is remote work in Canada.
// shortcut: two cities in one string ("Boston, New York") read as a city and its state, "Toronto, CA" reads as California,
// and a city with no state or country ("Toronto") gives nothing; use a place-name list if postings need it.
function placeIn(text: string, knownCode = ''): NormalizedLocation | null {
	const parts = text.replace(/\bremote\b(?:\s+in(?:\s+the)?\b)?/gi, '').split(/,| - /).map(part => part.replace(/^[\s(–-]+|[\s)–-]+$/g, '')).filter(Boolean);
	const last = parts.at(-1) ?? '';
	const bareCode = !knownCode && parts.length === 1 && last.length === 2;
	let state = (knownCode || 'US') === 'US' && !bareCode ? usStateOf(last) : null;
	const named = state ? null : countryCodeOf(last);
	if (state || named) parts.pop();
	if (named === 'US' && (state = usStateOf(parts.at(-1) ?? ''))) parts.pop();
	const code = named ?? (state ? 'US' : knownCode);
	// What is left is the city, or the city and its region under a country other than the United States.
	// More than that is a list of places ("San Francisco, Seattle, New York"), which keeps the known country only.
	if (code && parts.length <= (named && named !== 'US' ? 2 : 1)) return placeOf(parts[0] ?? '', state, code);
	return knownCode ? placeOf('', null, knownCode) : null;
}

const uniquePlaces = (places: (NormalizedLocation | null)[]): NormalizedLocation[] =>
	[...new Map(places.filter(place => place !== null).map(place => [JSON.stringify(place), place])).values()];

const WORK_MODES = new Set(['remote', 'hybrid', 'onsite']);
// Lever writes "on-site" or "onsite", and Ashby "OnSite".
const workModeOf = (value: unknown): NormalizedOpportunity['workMode'] => {
	const mode = textOf(value).toLowerCase().replace('-', '');
	return WORK_MODES.has(mode) ? mode as NormalizedOpportunity['workMode'] : null;
};
// Lever's interval is "per-year-salary" or "per-hour-wage", and Ashby's is "1 YEAR" or "1 HOUR". Any other interval gives no pay.
const payPeriodOf = (interval: unknown): string | undefined => /^(?:per-|1 )(hour|day|month|year)\b/i.exec(textOf(interval))?.[1]!.toLowerCase();

// What the three APIs call the same things. `text` is the whole posting as plain text.
type AtsParts = {
	url: unknown;
	text: string;
	postedAt: Date | null;
	deadline: Date | null;
	employer: unknown;
	locations: (NormalizedLocation | null)[];
	workMode: NormalizedOpportunity['workMode'];
	pay: ReturnType<typeof payOf>;
};

const ATS_PARTS: Record<AtsName, (posting: AtsPosting) => AtsParts> = {
	greenhouse(posting) {
		const place = textOf(recordOf(posting.location).name);
		// The posting's own location comes first. The offices are the fallback, because they can list more places than the posting does.
		// An office with no address is read from its name ("US", "Remote - USA").
		const named = place.split(';').map(part => placeIn(part));
		return {
			url: posting.absolute_url,
			// Greenhouse escapes its HTML ("&lt;p&gt;"), so the first pass gives the HTML back.
			text: htmlToText(cheerio.load(textOf(posting.content)).text()),
			postedAt: dateOf(posting.first_published),
			deadline: dateOf(posting.application_deadline),
			// The name the employer gave the board, which can be a label such as "Akuna Capital On-Campus Interviews".
			employer: posting.company_name,
			locations: named.some(Boolean) ? named : listOf(posting.offices).map(office => placeIn(textOf(recordOf(office).location) || textOf(recordOf(office).name))),
			// Greenhouse has no work mode key, and the list response has no pay.
			workMode: /\bremote\b/i.test(place) ? 'remote' : null,
			pay: payOf(),
		};
	},
	lever(posting) {
		const categories = recordOf(posting.categories);
		const primary = textOf(categories.location);
		const places = stringsOf(categories.allLocations);
		const salary = recordOf(posting.salaryRange);
		return {
			url: posting.hostedUrl,
			// The requirement lists are apart from the description, and they are where a posting names its degree.
			text: [
				textOf(posting.descriptionPlain),
				...listOf(posting.lists).map(item => `${textOf(recordOf(item).text)}\n${htmlToText(textOf(recordOf(item).content))}`),
				textOf(posting.additionalPlain),
			].filter(Boolean).join('\n\n'),
			postedAt: dateOf(posting.createdAt),
			deadline: null,
			employer: undefined,
			// `country` is the country of the primary location only.
			locations: (places.length ? places : [primary]).map(place => placeIn(place, place === primary ? textOf(posting.country).toUpperCase() : '')),
			workMode: workModeOf(posting.workplaceType),
			pay: payOf(salary.min, salary.max, salary.currency, payPeriodOf(salary.interval)),
		};
	},
	ashby(posting) {
		const place = (address: unknown, name: unknown) => {
			const { addressLocality, addressRegion, addressCountry } = recordOf(recordOf(address).postalAddress ?? address);
			const state = usStateOf(textOf(addressRegion));
			const code = countryCodeOf(textOf(addressCountry)) ?? (state ? 'US' : null);
			return code ? placeOf(textOf(addressLocality), state, code) : placeIn(textOf(name));
		};
		const compensation = recordOf(posting.compensation);
		const salary = recordOf(listOf(compensation.summaryComponents).find(part => recordOf(part).compensationType === 'Salary'));
		const pay = payOf(salary.minValue, salary.maxValue, salary.currencyCode, payPeriodOf(salary.interval));
		return {
			url: posting.jobUrl,
			text: textOf(posting.descriptionPlain),
			postedAt: dateOf(posting.publishedAt),
			deadline: null,
			employer: undefined,
			locations: [
				place(posting.address, posting.location),
				...listOf(posting.secondaryLocations).map(second => place(recordOf(second).address, recordOf(second).location)),
			],
			workMode: workModeOf(posting.workplaceType),
			// Without a salary part that can be stored as numbers, the employer's own summary is kept as text.
			pay: pay.text ? pay : { compensation: null, text: textOf(compensation.scrapeableCompensationSalarySummary) || null },
		};
	},
};

// The ATS boards are loaded for the United States only. A posting with no location that reads as a US place is left out:
// "Remote" with no country, a city with no state ("Toronto"), and a posting with no location at all.
export const inUnitedStates = (opportunity: NormalizedOpportunity): boolean =>
	opportunity.locations?.some(place => place.countryCode === 'US') ?? false;

export function normalizeAtsPosting({ board, kind, posting }: AtsRecord, now = new Date()): NormalizedOpportunity {
	const id = typeof posting.id === 'number' ? String(posting.id) : textOf(posting.id);
	const externalId = `${atsBoardPrefix(board)}${id}`;
	const title = textOf(board.ats === 'lever' ? posting.text : posting.title);
	if (!id) throw new Error(`A ${board.ats} posting on the board ${board.token} is missing its id.`);
	if (!title) throw new Error(`The posting ${externalId} is missing its title.`);

	const parts = ATS_PARTS[board.ats](posting);
	const url = textOf(parts.url);
	// The URL is rendered as a link for users, so only http(s) gets through.
	if (!/^https?:$/.test(URL.parse(url)?.protocol ?? '')) throw new Error(`The posting ${externalId} has an invalid url.`);
	// A deadline that the ATS states wins over one read from the text. The board still lists the posting, so a date in the
	// text that has passed is not its deadline: an old posting that is reused each year says "apply by January 15" with no year.
	const stated = deadlineIn(parts.text, parts.postedAt);
	const applicationDeadline = parts.deadline ?? (stated && stated >= now ? stated : null);

	return {
		title,
		slug: `${ATS_BOARDS_SOURCE_NAME}-${externalId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
		summary: null,
		description: descriptionPreview(parts.text) || null,
		// The posting page on the employer's own board is both the page to apply from and the source.
		applicationUrl: url,
		sourceUrl: url,
		applicationDeadline,
		externalId,
		sourceType: 'api',
		sourceName: ATS_BOARDS_SOURCE_NAME,
		postedAt: parts.postedAt,
		status: statusFor(applicationDeadline, now),
		category: JOB_CATEGORIES[kind],
		compensationText: parts.pay.text,
		// Lever and Ashby give no employer name, so theirs comes from the board list.
		organization: organizationOf(textOf(parts.employer) || board.employer),
		workMode: parts.workMode,
		locations: uniquePlaces(parts.locations),
		// `fields` stays unset: a department or team name is the employer's own label, with no clear map to the seeded fields.
		educationLevels: educationLevelsIn(`${title}\n${parts.text}`),
		compensation: parts.pay.compensation,
	};
}

// OPM occupational series (USAJOBS JobCategory codes) by group, the first two digits. Only a group whose series all
// sit in one seeded field is listed; the others ("01" social science, "10" arts and information, "21" transportation) get no field.
const USAJOBS_SERIES_GROUPS: Record<string, string> = {
	'02': 'Business', '03': 'Business', '05': 'Business', '11': 'Business', '20': 'Business', '04': 'Science', '13': 'Science',
	'06': 'Healthcare', '08': 'Engineering', '09': 'Legal', '12': 'Legal', '15': 'Data Science', '17': 'Education',
	'18': 'Public Safety', '22': 'Computer Science',
};
// Series 1550 is Computer Science within the math group, 0185 is Social Work, and 2500 and up are the trade and labor jobs of the wage system.
const seriesField = (code: string): string | undefined => (!/^\d{4}$/.test(code) ? undefined
	: code === '1550' ? 'Computer Science' : code === '0185' ? 'Social Services' : Number(code) >= 2500 ? 'Skilled Trades'
		: USAJOBS_SERIES_GROUPS[code.slice(0, 2)]);
const USAJOBS_PAY_PERIODS: Record<string, string> = { PA: 'year', PM: 'month', PD: 'day', PH: 'hour' };
// The API gives amounts as strings ("92108"), and its dates have no time zone ("2027-01-13T23:59:59.9970"), so only the day is read.
const usajobsDay = (value: unknown): [number, number, number] | null => {
	const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(textOf(value));
	return day ? [Number(day[1]), Number(day[2]) - 1, Number(day[3])] : null;
};
const amountOf = (value: unknown): unknown => (typeof value === 'string' && value.trim() ? Number(value) : value);

// One PositionLocation: CountryCode and CountrySubDivisionCode are names ("United States", "California"), and CityName
// repeats them ("Point Loma Complex, San Diego, California"), so the city is the last part that is neither.
function usajobsPlace(value: unknown): NormalizedLocation | null {
	const { CountryCode, CountrySubDivisionCode, CityName } = recordOf(value);
	const country = textOf(CountryCode);
	const region = textOf(CountrySubDivisionCode);
	const code = countryCodeOf(country);
	if (!code) return null;
	const city = textOf(CityName).split(',').map(part => part.trim()).filter(part => part && part !== region && part !== country).at(-1) ?? '';
	// shortcut: "Anywhere in the U.S. (remote job)" is the only place label known to name no city; add others when real rows show them.
	return placeOf(/\banywhere\b/i.test(city) ? '' : city, usStateOf(region), code);
}

export function normalizeUsajobs({ kind, item }: UsajobsRecord, now = new Date()): NormalizedOpportunity {
	// MatchedObjectId is the control number, the id of one announcement. PositionID is the agency's announcement number.
	const externalId = typeof item.MatchedObjectId === 'number' ? String(item.MatchedObjectId) : textOf(item.MatchedObjectId);
	const job = recordOf(item.MatchedObjectDescriptor);
	const details = recordOf(recordOf(job.UserArea).Details);
	const title = textOf(job.PositionTitle);
	if (!externalId) throw new Error('A USAJOBS posting is missing its MatchedObjectId.');
	if (!title) throw new Error(`The USAJOBS posting ${externalId} is missing its title.`);

	// PositionURI is the announcement on usajobs.gov, where the applicant starts. ApplyURI held the same URL in every posting of
	// the sample. href drops the ":443" that both carry.
	const [sourceUrl, applicationUrl] = [textOf(job.PositionURI), stringsOf(job.ApplyURI)[0] ?? textOf(job.PositionURI)].map((raw) => {
		const url = URL.parse(raw);
		// The URLs are rendered as links for users, so only http(s) gets through.
		if (!url || !/^https?:$/.test(url.protocol)) throw new Error(`The USAJOBS posting ${externalId} has an invalid url.`);
		return url.href;
	}) as [string, string];

	// The closing day is stored as the end of that UTC day, like the other sources.
	const close = usajobsDay(job.ApplicationCloseDate);
	const applicationDeadline = close ? endOfUtcDay(...close) : null;
	const posted = usajobsDay(job.PublicationStartDate);
	const qualifications = stringsOf([job.QualificationSummary, details.Education].flat()).join('\n\n');
	// MajorDuties is a list of paragraphs (text in the docs).
	const text = stringsOf([details.JobSummary, details.MajorDuties, job.QualificationSummary, details.Education].flat()).join('\n\n');
	const pay = recordOf(listOf(job.PositionRemuneration)[0]);
	const { compensation, text: payText } = payOf(amountOf(pay.MinimumRange), amountOf(pay.MaximumRange), 'USD',
		USAJOBS_PAY_PERIODS[textOf(pay.RateIntervalCode)]);
	// Without a period ("WC" Without Compensation, "ST" Student Stipend Paid) the API's own words are kept as text.
	const compensationText = payText ?? (textOf(pay.Description) || null);
	const fields = [...new Set(listOf(job.JobCategory).map(category => seriesField(textOf(recordOf(category).Code))).filter(Boolean))] as string[];

	return {
		title,
		slug: `${USAJOBS_SOURCE_NAME}-${externalId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
		summary: null,
		description: descriptionPreview(text) || null,
		applicationUrl,
		sourceUrl,
		applicationDeadline,
		externalId,
		sourceType: 'api',
		sourceName: USAJOBS_SOURCE_NAME,
		postedAt: posted ? new Date(Date.UTC(...posted)) : null,
		status: statusFor(applicationDeadline, now),
		category: JOB_CATEGORIES[kind],
		compensationText,
		// The hiring agency ("Veterans Health Administration"), not the department above it ("Department of Veterans Affairs").
		organization: organizationOf(textOf(job.OrganizationName) || job.DepartmentName),
		// Every posting in the sample has both keys. Telework is some days at home and the rest at the duty station.
		workMode: details.RemoteIndicator === true ? 'remote' : details.TeleworkEligible === true ? 'hybrid'
			: details.RemoteIndicator === false && details.TeleworkEligible === false ? 'onsite' : null,
		locations: uniquePlaces(listOf(job.PositionLocation).map(usajobsPlace)),
		fields: fields.map(name => ({ slug: name.toLowerCase().replaceAll(' ', '-'), name })),
		educationLevels: educationLevelsIn(qualifications),
		compensation,
	};
}
