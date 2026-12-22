"use client";
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { BookOpen, CalendarDays, Church, Coffee, FileText, Globe, House, Link2, ListChecks, LogOut, MoreHorizontal, ShieldCheck, UserRound, Users, Video, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { clearActiveSpace } from "@/lib/client-session";
import { getNavigation, isNavigationActive, roleLabel, type NavItem } from "@/lib/navigation";
import { useWorkspace } from "@/lib/use-workspace";
import { useFeedback } from "@/components/experience/FeedbackProvider";
import styles from "@/components/experience/Experience.module.css";
import PoimenLogo from "@/components/brand/PoimenLogo";

const ICONS = { home: House, people: Users, followup: ListChecks, calendar: CalendarDays, report: FileText, team: Users, outreach: Globe, profile: UserRound, admin: ShieldCheck, church: Church, book: BookOpen, video: Video, link: Link2, coffee: Coffee };
type Props = { mobileOpen?: boolean; onToggleMobile?: () => void };
export default function Sidebar(props: Props) {
  return <Suspense fallback={null}><Navigation {...props} /></Suspense>;
}
function Navigation({ mobileOpen, onToggleMobile }: Props) {
  const workspace = useWorkspace();
  const pathname = usePathname();
  const params = useSearchParams();
  const { notify } = useFeedback();
  const { primary, secondary } = getNavigation(workspace);
  const [moreOpen, setMoreOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const [glide, setGlide] = useState<{ top: number; height: number; visible: boolean }>({ top: 0, height: 0, visible: false });
  const [glideReady, setGlideReady] = useState(false);
  const open = moreOpen || !!mobileOpen;
  const close = () => { setMoreOpen(false); if (mobileOpen) onToggleMobile?.(); };
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => { dialog.close(); document.body.style.overflow = previousOverflow; };
  }, [open]);
  const [uncontactedCount, setUncontactedCount] = useState(0);

  useEffect(() => {
    const handler = (e: any) => {
      setUncontactedCount(e.detail?.count || 0);
    };
    window.addEventListener("poimen:uncontacted-count", handler);
    return () => window.removeEventListener("poimen:uncontacted-count", handler);
  }, []);

  const currentTab = params.get("tab");
  const measureGlide = useCallback(() => {
    const navEl = navRef.current;
    if (!navEl) return;
    const activeEl = navEl.querySelector<HTMLElement>('[aria-current="page"]');
    if (!activeEl) {
      setGlide(prev => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const nextTop = activeEl.offsetTop;
    const nextHeight = activeEl.offsetHeight;
    setGlide(prev =>
      prev.visible && prev.top === nextTop && prev.height === nextHeight
        ? prev
        : { top: nextTop, height: nextHeight, visible: true }
    );
  }, []);

  useLayoutEffect(() => {
    measureGlide();
  }, [measureGlide, pathname, currentTab, primary.length, secondary.length, workspace.active]);

  useEffect(() => {
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setGlideReady(true));
    });
    window.addEventListener("resize", measureGlide);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.removeEventListener("resize", measureGlide);
    };
  }, [measureGlide]);

  if (!workspace.active) return null;
  const active = (item: NavItem) => isNavigationActive(item, pathname, currentTab);
  const links = (items: NavItem[], detailed = false) => items.map(item => {
    const Icon = ICONS[item.icon];
    const isAffectation = item.href === "/dashboard/affectation";
    return <Link key={item.href} href={item.href} className={`${styles.navLink} ${active(item) ? styles.selected : ""}`} aria-current={active(item) ? "page" : undefined} onClick={close}>
      <Icon size={20} />
      <span>
        {item.label}
        {isAffectation && uncontactedCount > 0 && (
          <span className={styles.navCountBadge}>
            {uncontactedCount}
          </span>
        )}
        {detailed && <small>{item.description}</small>}
      </span>
    </Link>;
  });
  const hasProfileInNav = [...primary, ...secondary].some(item => item.href === "/dashboard/profil");
  const isProfileActive = pathname === "/dashboard/profil";
  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      localStorage.setItem("poimen_logging_out", "true");
      clearActiveSpace();
      window.location.href = "/";
    } catch { notify("La déconnexion a échoué. Réessayez."); setSigningOut(false); }
  };
  return <>
    <aside className={`${styles.rail} ${styles.ui}`} aria-label="Navigation principale">
      <Link className={styles.brandLink} href={primary[0]?.href || "/dashboard/affectation"} aria-label="Poimén — accueil de votre espace"><PoimenLogo decorative /></Link>
      <div className={styles.railContext}><Church size={17} /><span>{workspace.churchName}</span></div>
      <nav ref={navRef} className={styles.railNav} data-glide-active={glide.visible ? "true" : "false"}>
        <span
          className={styles.navGlide}
          data-ready={glideReady ? "true" : "false"}
          aria-hidden="true"
          style={{
            opacity: glide.visible ? 1 : 0,
            transform: `translateY(${glide.top}px)`,
            height: `${glide.height}px`,
          }}
        />
        {links(primary)}
        {secondary.length > 0 && <><hr className={styles.navDivider} />{links(secondary)}</>}
      </nav>
      <div className={styles.railAccount}>
        <Link href="/dashboard/profil" className={`${styles.railProfileLink} ${isProfileActive ? styles.railProfileLinkActive : ""}`} aria-current={isProfileActive ? "page" : undefined} title="Mon profil">
          <span className={styles.avatar}>{workspace.name.split(" ").map(part => part[0]).slice(0, 2).join("") || "P"}</span>
          <div><strong>{workspace.name || "Mon compte"}</strong><small>{roleLabel(workspace.role)}</small></div>
        </Link>
        <button type="button" className={styles.iconButton} aria-label="Se déconnecter" disabled={signingOut} onClick={() => void signOut()}><LogOut size={18} /></button>
      </div>
    </aside>
    <nav className={`${styles.bottomNav} ${styles.ui}`} aria-label="Navigation principale mobile">
      {primary.map(item => {
        const Icon = ICONS[item.icon];
        const isAffectation = item.href === "/dashboard/affectation";
        const mobileLabel = item.shortLabel || item.label;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={active(item) && !open ? styles.selected : ""}
            aria-current={active(item) ? "page" : undefined}
            aria-label={item.label}
            title={item.label}
            style={{ position: "relative" }}
          >
            <Icon size={20} aria-hidden="true" />
            {isAffectation && uncontactedCount > 0 && (
              <span className={styles.mobileCountBadge} aria-label={`${uncontactedCount} à contacter`}>
                {uncontactedCount}
              </span>
            )}
            <span className={styles.bottomNavLabel}>{mobileLabel}</span>
          </Link>
        );
      })}
      <button type="button" className={open || secondary.some(active) || (!hasProfileInNav && isProfileActive) ? styles.selected : ""} aria-label="Plus de rubriques" aria-haspopup="dialog" aria-expanded={open} onClick={() => setMoreOpen(true)}><MoreHorizontal size={20} aria-hidden="true" /><span className={styles.bottomNavLabel}>Plus</span></button>
    </nav>
    <dialog ref={dialogRef} className={`${styles.menuDialog} ${styles.ui}`} aria-labelledby="more-title" onCancel={event => { event.preventDefault(); close(); }}>
      <PoimenLogo />
      <div className={styles.sectionHeading}><h2 id="more-title">Menu</h2><button type="button" className={styles.iconButton} aria-label="Fermer le menu" onClick={close} autoFocus><X size={20} /></button></div>
      <nav aria-label="Toutes les rubriques">
        {links(primary, true)}
        <hr />
        {links(secondary, true)}
        {!hasProfileInNav && links([{ label: "Mon profil", href: "/dashboard/profil", icon: "profile", description: "Compte et préférences" }], true)}
      </nav>
      <button type="button" className={styles.secondary} disabled={signingOut} onClick={() => void signOut()}><LogOut size={17} />{signingOut ? "Déconnexion…" : "Se déconnecter"}</button>
    </dialog>
  </>;
}
