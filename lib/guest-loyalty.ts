/**
 * Shared loyalty ("fidélisation") and local-church-choice logic for Integration.
 * Keeps Affectations, Invités, Rapports, Bilan mensuel, and the Counselor Follow-up link
 * mathematically synchronized.
 */

export const CHOSEN_LOCAL_CHURCH_TAG = "[CHOISI_NOTRE_EGLISE]";

export function formatChosenLocalChurchQuestion(churchName?: string | null): string {
  const cleaned = typeof churchName === "string" ? churchName.trim() : "";
  if (!cleaned) return "A choisi de faire de notre église son église locale";
  const elide = /^[aeiouyàâäéèêëîïôöùûüœæh]/i.test(cleaned);
  return `A choisi de faire ${elide ? `d’${cleaned}` : `de ${cleaned}`} son église locale`;
}

export function formatChosenLocalChurchShort(churchName?: string | null): string {
  const cleaned = typeof churchName === "string" ? churchName.trim() : "";
  return cleaned ? `A choisi ${cleaned}` : "A choisi notre église";
}

export function hasChosenLocalChurchMarker(commentaireSuivi?: string | null): boolean {
  return typeof commentaireSuivi === "string" && /\[CHOISI_NOTRE_EGLISE\]/i.test(commentaireSuivi);
}

export function stripChosenLocalChurchMarker(commentaireSuivi?: string | null): string {
  if (typeof commentaireSuivi !== "string") return "";
  return commentaireSuivi.replace(/\[CHOISI_NOTRE_EGLISE\]\s*/gi, "").trim();
}

export function hasChosenLocalChurch(guest: {
  choisiNotreEglise?: boolean | null;
  choisi_notre_eglise?: boolean | null;
  commentaireSuivi?: string | null;
  commentaire_suivi?: string | null;
  rawCommentaireSuivi?: string | null;
}): boolean {
  if (guest.choisiNotreEglise === true || guest.choisi_notre_eglise === true) return true;
  return (
    hasChosenLocalChurchMarker(guest.rawCommentaireSuivi) ||
    hasChosenLocalChurchMarker(guest.commentaire_suivi) ||
    hasChosenLocalChurchMarker(guest.commentaireSuivi)
  );
}

type LoyaltyGuest = {
  arrivalDate?: string | null;
  attendance?: Record<string, boolean> | null;
  choisiNotreEglise?: boolean | null;
  suiviTermine?: boolean | null;
  motifRetrait?: string | null;
  statutAffectation?: string | null;
  estRevenuCulte?: boolean | null;
};

const weeks = 8;
const minimumVisits = 2;
const threshold = 45;
export const LOYALTY_RULE = `Choix de notre église, suivi terminé comme fidélisé ou au moins ${threshold} % de présence au culte ou en CDM sur les ${weeks} dernières semaines (minimum ${minimumVisits} présences après l’arrivée dans une même activité).`;
export const LOYALTY_COHORT = "Invités sans église locale déclarée à l’arrivée et invités venus d’une autre église qui ont choisi la nôtre.";

const percent = new Intl.NumberFormat("fr-BE", { style: "percent", maximumFractionDigits: 1 });
export function formatLoyaltyRate(fidelized: number, eligible: number) {
  return eligible > 0 ? percent.format(fidelized / eligible) : "—";
}

// Keep the existing server field name compatible with shared presentations.
export function monthlyLoyalty(summary?: {
  loyaltyEligible?: number;
  withoutLocalChurch: number;
  fidelizedWithoutLocalChurch: number;
}) {
  const eligible = summary?.loyaltyEligible ?? summary?.withoutLocalChurch ?? 0;
  const fidelized = summary?.fidelizedWithoutLocalChurch ?? 0;
  return { eligible, fidelized };
}

// Use the same calendar day on the server and on counselors' devices.
const brusselsDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Brussels" });
export function loyaltyToday() {
  return brusselsDate.format(new Date());
}

export function loyaltyWindow(today = loyaltyToday()) {
  const day = new Date(today + "T00:00:00Z");
  const sundays: string[] = [];
  const thursdays: string[] = [];
  for (let i = 0; i < weeks * 7; i++) {
    if (day.getUTCDay() === 0) sundays.push(day.toISOString().slice(0, 10));
    if (day.getUTCDay() === 4) thursdays.push(day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() - 1);
  }
  return { today, sundays, thursdays };
}

type LoyaltyWindow = ReturnType<typeof loyaltyWindow>;

export function hasReturnedToChurch(guest: LoyaltyGuest, period: LoyaltyWindow) {
  if (guest.estRevenuCulte) return true;
  const arrival = guest.arrivalDate;
  if (!arrival || !guest.attendance) return false;
  return Object.entries(guest.attendance).some(([date, present]) =>
    present === true && date > arrival && date <= period.today &&
    new Date(date + "T00:00:00Z").getUTCDay() === 0
  );
}

export function isGuestFidelized(guest: LoyaltyGuest, period: LoyaltyWindow): boolean {
  if (guest.suiviTermine || guest.motifRetrait === "suivi_termine") return true;
  if (guest.statutAffectation === "sans_suite") return false;
  if (guest.choisiNotreEglise) return true;
  const { arrivalDate, attendance } = guest;
  if (!arrivalDate || !attendance) return false;
  return [period.sundays, period.thursdays].some(dates => {
    const elapsed = dates.filter(date => date > arrivalDate);
    const visits = elapsed.filter(date => attendance[date] === true).length;
    return visits >= minimumVisits && visits * 100 >= threshold * elapsed.length;
  });
}

// The pastoral rate is scoped to the arrival cohort. A guest contributes at most once.
export function evaluateMonthlyLoyaltyGuest(guest: LoyaltyGuest & { localChurch: boolean }, period: LoyaltyWindow) {
  const convertedFromOtherChurch = guest.localChurch && guest.choisiNotreEglise === true;
  const inLoyaltyCohort = !guest.localChurch || convertedFromOtherChurch;
  return {
    inLoyaltyCohort,
    isFidelized: inLoyaltyCohort && isGuestFidelized(guest, period),
    convertedFromOtherChurch,
  };
}
