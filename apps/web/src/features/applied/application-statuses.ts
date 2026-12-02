import { APPLICATION_STATUSES, type ApplicationStatus, type OpportunityView } from "@radar/contracts";

const JOB: ApplicationStatus[] = ["applied", "online_assessment", "phone_screen", "interview", "offer", "rejected"];
const EVENT: ApplicationStatus[] = ["applied", "accepted", "attended", "rejected"];
const AWARD: ApplicationStatus[] = ["applied", "interview", "awarded", "rejected"];

const SETS: Record<string, ApplicationStatus[]> = {
  hackathon: EVENT,
  volunteer: EVENT,
  "career-fair": EVENT,
  scholarship: AWARD,
  grant: AWARD,
  fellowship: AWARD,
};

const LABELS: Record<ApplicationStatus, string> = {
  applied: "Applied",
  online_assessment: "Online assessment",
  phone_screen: "Phone screen",
  interview: "Interview",
  offer: "Offer",
  accepted: "Accepted",
  attended: "Attended",
  awarded: "Awarded",
  rejected: "Rejected",
};

const setsOf = (opportunity: OpportunityView) =>
  opportunity.categories.length ? opportunity.categories.map(({ slug }) => SETS[slug] ?? JOB) : [JOB];

export function statusOptions(opportunity: OpportunityView, current: ApplicationStatus) {
  const sets = setsOf(opportunity);
  return APPLICATION_STATUSES.filter((status) => status === current || sets.some((set) => set.includes(status)));
}

export function statusLabel(opportunity: OpportunityView, status: ApplicationStatus) {
  return status === "applied" && setsOf(opportunity).every((set) => set === EVENT) ? "Registered" : LABELS[status];
}

const PROGRESS = "bg-[#EEE8F7] text-[#7653A6]";
const SUCCESS = "bg-[#E4F3F1] text-[#147A78]";

export const STATUS_COLORS: Record<ApplicationStatus, string> = {
  applied: "",
  online_assessment: PROGRESS,
  phone_screen: PROGRESS,
  interview: PROGRESS,
  offer: SUCCESS,
  accepted: SUCCESS,
  attended: SUCCESS,
  awarded: SUCCESS,
  rejected: "bg-[#F8E8EF] text-[#A34165]",
};
