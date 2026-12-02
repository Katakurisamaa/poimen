"use client";
import Link from "next/link";
import { ArrowRight, CalendarDays, FileText, Phone, UserPlus, Users } from "lucide-react";
import { getNavigation } from "@/lib/navigation";
import { useWorkspace } from "@/lib/use-workspace";
import styles from "./Experience.module.css";

export type TodayData = { status: "loading" | "ready" | "error"; pending: number; unassigned: number; contacts: { id: string; name: string }[] };
export default function TodayActions({ data, upcoming, onRetry }: { data: TodayData; upcoming?: { title: string; date: string; time: string; actId?: string; type?: string }; onRetry: () => void }) {
  const workspace = useWorkspace();
  const { primary, secondary, canSeeGuests, canSeeMembers } = getNavigation(workspace);
  const hasActivities = primary.some(item => item.href === "/dashboard/activities");
  const hasReports = secondary.some(item => item.href === "/dashboard/reporting");
  const canAssign = canSeeMembers || ["integration_responsable", "integration_second"].includes(workspace.role);
  const canCreateGuest = ["integration_responsable", "integration_second", "integration_conseiller", "conseiller"].includes(workspace.role.toLowerCase().trim());
  const peopleRoute = canSeeGuests ? "/dashboard/invites" : "/dashboard/affectation";
  const activityTarget = upcoming?.actId || upcoming?.type;
  const activityHref = activityTarget ? `/dashboard/activities?activityId=${encodeURIComponent(activityTarget)}` : "/dashboard/activities";

  return <section className={`${styles.today} ${styles.ui}`} aria-labelledby="today-title">
    <header className={styles.sectionHeading}><div><h2 id="today-title">L’essentiel, aujourd’hui.</h2><p>Retrouvez les personnes et les actions qui vous attendent.</p></div></header>
    {data.status === "loading" ? <p className={styles.help} role="status">Chargement de vos priorités…</p> : data.status === "error" ? <div className={styles.actions}><p role="alert">Vos priorités n’ont pas pu être chargées.</p><button type="button" className={styles.secondary} onClick={onRetry}>Réessayer</button></div> : <>
      <div className={styles.priorityGrid}>
        <Link href={`${peopleRoute}?view=contact`} className={styles.priorityRow}>
          <span className={styles.priorityIcon}><Phone size={19} aria-hidden="true" /></span>
          <span className={styles.priorityText}><strong>Contacts à établir</strong><small>{data.pending === 0 ? "Aucun premier contact en attente" : "Suivi des invités"}</small></span>
          <span className={styles.priorityCount}>{data.pending}</span>
          <ArrowRight size={17} aria-hidden="true" />
        </Link>
        {canAssign && <Link href={`${peopleRoute}?view=unassigned`} className={styles.priorityRow}>
          <span className={styles.priorityIcon}><Users size={19} aria-hidden="true" /></span>
          <span className={styles.priorityText}><strong>Invités à affecter</strong><small>{data.unassigned === 0 ? "Chaque invité a un responsable" : "Accompagnement"}</small></span>
          <span className={styles.priorityCount}>{data.unassigned}</span>
          <ArrowRight size={17} aria-hidden="true" />
        </Link>}
        {hasActivities && <Link href={activityHref} className={styles.priorityRow}>
          <span className={styles.priorityIcon}><CalendarDays size={19} aria-hidden="true" /></span>
          <span className={styles.priorityText}><strong>{upcoming?.title || "Votre calendrier"}</strong><small>{upcoming ? `${upcoming.date} · ${upcoming.time || "Horaire à préciser"}` : "Consulter ou préparer les prochaines rencontres"}</small></span>
          <ArrowRight size={17} aria-hidden="true" />
        </Link>}
        {hasReports && <Link href="/dashboard/reporting" className={styles.priorityRow}>
          <span className={styles.priorityIcon}><FileText size={19} aria-hidden="true" /></span>
          <span className={styles.priorityText}><strong>Rapport hebdomadaire</strong><small>Compléter ou exporter le rapport destiné au pasteur</small></span>
          <ArrowRight size={17} aria-hidden="true" />
        </Link>}
      </div>
      {data.contacts.length > 0 && <div className={styles.contactQueue}><span className={styles.kicker}>COMMENCER PAR UNE PERSONNE</span>{data.contacts.map(person => <Link key={person.id} href={`${peopleRoute}?person=${encodeURIComponent(person.id)}`}><span className={styles.avatar}>{person.name.split(" ").map(part => part[0]).slice(0, 2).join("")}</span><span><strong>{person.name}</strong><small>Premier contact à établir</small></span><ArrowRight size={17} /></Link>)}</div>}
    </>}
    <div className={styles.quickActions}>
      {canCreateGuest && <Link href="/dashboard/invites?new=1"><UserPlus size={17} />Ajouter un invité</Link>}
      {!workspace.hasFamily ? (
        <Link href="/dashboard/affectation"><ArrowRight size={17} />Ouvrir le suivi</Link>
      ) : (
        <Link href="/dashboard/bergerie"><ArrowRight size={17} />Voir les membres</Link>
      )}
    </div>
  </section>;
}
