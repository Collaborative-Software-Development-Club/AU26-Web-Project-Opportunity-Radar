// The one role check of the job sources (Freehire and the ATS boards): a posting loads only as an internship or co-op,
// or as an entry-level, new-graduate or early-career role.
export type StudentRole = 'internship' | 'new-grad';

// A student word that only describes a staff job is no signal: "Intern Experience", "Internship Program Manager",
// "Early Career Recruiting". The same word after a dash or a comma is a team, so "New Grad - Recruiting Coordinator" stays.
// "Entry level" always names the level of the job itself, so "Entry Level Recruiter" stays too.
const STAFF_JOB = String.raw`(?!\s+(?:experience|recruit\w*|talent|coordinator|program(?:me)?s?\s+(?:manager|lead|coordinator|director)))`;
// "Graduate" alone counts only before a role word, with up to three words between ("Graduate Deep Learning Researcher").
// A job about graduates or a graduate school has no such word or has a school word first: "Graduate Program Manager",
// "Graduate Recruiter", "Graduate Admissions Coordinator", "Graduate School Advisor", "Graduate Student Researcher".
// shortcut: the role words are a short list of common ones; add a word when a real new-grad title is left out.
const GRADUATE_ROLES = 'engineer|developer|programmer|analyst|researcher|scientist|consultant|designer|architect|accountant|trader|trainee|nurse';
const GRADUATE_ROLE = String.raw`(?<!post[- ])\bgraduate\s+(?:(?!school|students?|stud(?:y|ies)|program|admissions?|education)[\w&/+.'-]+\s+){0,3}(?:${GRADUATE_ROLES})s?\b`;
// Whole words only: "Internal Tools Engineer" and "International Sales" are not internships.
const INTERNSHIP = new RegExp(String.raw`\b(?:intern|interns|internship|internships|co-?op)\b${STAFF_JOB}`, 'i');
// "Early-Mid Career" and "Early to Mid Career" are not entry roles, and they do not match.
const NEW_GRAD = new RegExp(String.raw`(?:\b(?:new|university|college|recent)[- ]grad(?:uate)?s?|\bearly[- ]careers?)\b${STAFF_JOB}|\bentry[- ]level\b|${GRADUATE_ROLE}`, 'i');

// `label` is the type the source itself gives the posting, such as Lever's commitment "Internship".
// Internship is checked first, so a title with both signals is an internship ("New Grad - Engineering (internship)").
// A level in the title ("Engineer II - New Grad", "Senior Engineer - PhD Early Career") does not drop a posting: the samples
// show these are entry roles.
export function studentRole(title: unknown, label?: unknown): StudentRole | null {
	if (typeof title !== 'string') return null;
	if (INTERNSHIP.test(title) || (typeof label === 'string' && INTERNSHIP.test(label))) return 'internship';
	return NEW_GRAD.test(title) ? 'new-grad' : null;
}
