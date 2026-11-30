"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowRightLeft, ChevronDown, Church, Menu, X, ShieldCheck, Users, UserRoundCheck, LogOut, Loader2 } from "lucide-react";
import { useWorkspace } from "@/lib/use-workspace";
import { roleLabel } from "@/lib/navigation";
import { clearActiveSpace, applyUserContext, getActiveContext } from "@/lib/client-session";
import { supabase, getSafeUser } from "@/lib/supabase";
import { type UserContextRecord } from "@/lib/auth-contexts";
import styles from "@/components/experience/Experience.module.css";
import NotificationCenter from "@/components/layout/NotificationCenter";

export default function Header({ onMenuClick }: { bergerieName?: string; onMenuClick?: () => void }) {
  const workspace = useWorkspace();
  const [open, setOpen] = useState(false);
  const [contexts, setContexts] = useState<UserContextRecord[]>([]);
  const [loadingContexts, setLoadingContexts] = useState(false);
  const [switching, setSwitching] = useState<string | null>(null);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingContexts(true);
    (async () => {
      try {
        const user = await getSafeUser();
        if (!user) {
          if (!cancelled) {
            setContexts([]);
            setLoadingContexts(false);
          }
          return;
        }

        const { data } = await supabase
          .from("user_contexts")
          .select("*, churches(name), bergeries(name)")
          .eq("user_id", user.id)
          .eq("active", true)
          .order("context_type", { ascending: true });

        if (!cancelled) {
          setContexts((data as any[]) || []);
          setLoadingContexts(false);
        }
      } catch (err) {
        console.error("Erreur chargement contextes:", err);
        if (!cancelled) setLoadingContexts(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open]);

  if (!workspace.active) return null;
  const title = workspace.isSuperAdmin ? "Administration centrale" : workspace.isCellules ? "Cellules de maison" : workspace.hasFamily ? workspace.familyName : "Intégration & suivi";

  const activeCtx = getActiveContext();
  const otherContexts = contexts.filter(ctx => {
    if (activeCtx?.id && ctx.id) return ctx.id !== activeCtx.id;
    if (ctx.context_type === "super_admin" && workspace.isSuperAdmin) return false;
    if (ctx.context_type === "cellules" && workspace.isCellules) return false;
    if (ctx.context_type === "family" && workspace.hasFamily && ctx.bergerie_id === activeCtx?.bergerie_id) return false;
    if (ctx.context_type === "integration" && !workspace.hasFamily && !workspace.isCellules && !workspace.isSuperAdmin) return false;
    return true;
  });

  const handleSwitchTo = async (ctx: UserContextRecord) => {
    setSwitching(ctx.id || ctx.context_type);
    const targetUrl = await applyUserContext(ctx, supabase);
    setOpen(false);
    window.location.href = targetUrl;
  };

  const handleSignOut = async () => {
    clearActiveSpace();
    localStorage.removeItem("poimen_space_exited");
    await supabase.auth.signOut();
    window.location.href = "/login";
  };

  return <>
    <header className={`${styles.topbar} ${styles.ui}`}>
      <button type="button" className={`${styles.iconButton} ${styles.mobileMenu}`} onClick={onMenuClick} aria-label="Ouvrir la navigation"><Menu size={21} /></button>
      <button type="button" className={styles.contextButton} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} aria-label={`Espace actif : ${title}. Changer d’espace`}>
        <span className={styles.contextIcon}><Church size={19} /></span>
        <span className={styles.contextInfo}>
          <small>{workspace.churchName}</small>
          <strong>{title}</strong>
        </span>
        <ChevronDown size={16} className={styles.contextChevron} />
      </button>
      <div className={styles.headerRight}>
        <NotificationCenter />
        <span className={styles.roleBadge}>{roleLabel(workspace.role)}</span>
      </div>
    </header>
    <dialog ref={ref} className={`${styles.dialog} ${styles.ui}`} aria-labelledby="space-title" onCancel={event => { event.preventDefault(); setOpen(false); }}>
      <div className={styles.sectionHeading}>
        <div>
          <span className={styles.kicker}>VOUS TRAVAILLEZ DANS</span>
          <h2 id="space-title" style={{ marginTop: 4, marginBottom: 2 }}>{title}</h2>
          <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>
            {workspace.churchName} · {roleLabel(workspace.role)}
          </p>
        </div>
        <button type="button" className={styles.iconButton} onClick={() => setOpen(false)} aria-label="Fermer" autoFocus>
          <X size={19} />
        </button>
      </div>

      <div style={{ marginTop: 20 }}>
        {loadingContexts ? (
          <div style={{ padding: "16px 0", textAlign: "center", color: "var(--muted)", fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
            <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} /> Chargement de vos espaces...
          </div>
        ) : otherContexts.length > 0 ? (
          <div>
            <span className={styles.kicker} style={{ display: "block", marginBottom: 10 }}>BASCULER DIRECTEMENT VERS</span>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {otherContexts.map(ctx => {
                const isSuper = ctx.context_type === "super_admin";
                const isCell = ctx.context_type === "cellules";
                const isFam = ctx.context_type === "family";
                const Icon = isSuper ? ShieldCheck : isCell ? Users : isFam ? Church : UserRoundCheck;
                const churchLabel = (ctx as any).churches?.name || workspace.churchName;
                const spaceName = isSuper
                  ? "Administration centrale"
                  : isCell
                    ? "Cellules de maison"
                    : isFam
                      ? ((ctx as any).bergeries?.name || "Famille de disciples")
                      : "Intégration & suivi";
                const isCurrentSwitching = switching === (ctx.id || ctx.context_type);

                return (
                  <button
                    key={ctx.id || `${ctx.context_type}-${ctx.role}-${ctx.bergerie_id || ctx.church_id}`}
                    type="button"
                    onClick={() => void handleSwitchTo(ctx)}
                    disabled={!!switching}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      padding: "12px 14px",
                      borderRadius: 14,
                      border: "1px solid var(--border)",
                      background: "var(--surface-solid)",
                      color: "var(--text)",
                      cursor: switching ? "wait" : "pointer",
                      textAlign: "left",
                      width: "100%"
                    }}
                  >
                    <span style={{
                      width: 38,
                      height: 38,
                      borderRadius: 10,
                      display: "grid",
                      placeItems: "center",
                      background: "var(--gold-glow)",
                      color: "var(--gold)",
                      flex: "0 0 auto"
                    }}>
                      {isCurrentSwitching ? <Loader2 size={18} style={{ animation: "spin 1s linear infinite" }} /> : <Icon size={18} />}
                    </span>
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <strong style={{ display: "block", fontSize: 13, color: "var(--cream)" }}>{spaceName}</strong>
                      <small style={{ display: "block", fontSize: 11, color: "var(--muted)", marginTop: 2 }}>
                        {churchLabel} · {roleLabel(ctx.role)}
                      </small>
                    </span>
                    <ArrowRightLeft size={15} style={{ color: "var(--gold)", flex: "0 0 auto", opacity: 0.8 }} />
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div style={{ padding: "8px 0" }}>
            <p style={{ margin: 0, fontSize: 13, color: "var(--muted)", lineHeight: 1.5 }}>
              Aucun autre espace de travail n’est associé à votre compte. Vous disposez de tous les accès attribués à cette adresse e-mail.
            </p>
          </div>
        )}
      </div>

      <div style={{ marginTop: 22, paddingTop: 16, borderTop: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          style={{
            background: "none",
            border: "none",
            color: "var(--muted)",
            fontSize: 12,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: 0
          }}
        >
          <LogOut size={14} /> Se déconnecter
        </button>

        {otherContexts.length === 0 && (
          <button
            type="button"
            className={styles.secondary}
            onClick={() => void handleSignOut()}
            style={{ fontSize: 12 }}
          >
            Changer de compte
          </button>
        )}
      </div>
    </dialog>
  </>;
}
