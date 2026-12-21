"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { Users, UserPlus, Trash2, Mail, ShieldAlert, Loader2, CheckCircle2, Clock3, Plus, X, Pencil } from "lucide-react";
import { supabase, getSafeSession, getFreshAccessToken } from "@/lib/supabase";
import { createIntegrationTeamMember, deactivateIntegrationTeamMember, listIntegrationTeam, updateIntegrationTeamMember, setCounselorDispatchPermission } from "@/app/actions/auth";
import { getActiveContext, getActiveUserInfo } from "@/lib/client-session";
import { contextToUserInfo } from "@/lib/auth-contexts";
import { useFeedback } from "@/components/experience/FeedbackProvider";
import CustomSelect from "@/components/ui/CustomSelect";
import IntegrationSubNav from "@/components/integration/IntegrationSubNav";
import PoimenLoader from "@/components/brand/PoimenLoader";
import styles from "./Equipe.module.css";

const NEW_ROLE_OPTIONS = [
  { value: "integration_conseiller", label: "Conseiller Intégration" },
  { value: "integration_second", label: "Second Intégration" },
  { value: "integration_observation", label: "Conseiller en observation" }
];

const EDIT_ROLE_OPTIONS = [
  { value: "integration_conseiller", label: "Conseiller Intégration" },
  { value: "integration_second", label: "Second Intégration" },
  { value: "integration_responsable", label: "Responsable Intégration" },
  { value: "integration_observation", label: "Conseiller en observation" }
];

export default function IntegrationTeamPage() {
  const { notify, confirm } = useFeedback();
  const [userInfo, setUserInfo] = useState<any>(null);
  const [church, setChurch] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [team, setTeam] = useState<any[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [editingMember, setEditingMember] = useState<any>(null);
  const [editForm, setEditForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    accessCode: "",
    role: "integration_conseiller",
    canDispatchAll: false
  });
  
  const [newCounselor, setNewCounselor] = useState({
    firstName: "",
    lastName: "",
    email: "",
    accessCode: "",
    role: "integration_conseiller"
  });

  useEffect(() => {
    init();
  }, []);

  useEffect(() => {
    if (isAdding || isEditing) {
      document.documentElement.classList.add("no-scroll");
      document.body.classList.add("no-scroll");
    } else {
      document.documentElement.classList.remove("no-scroll");
      document.body.classList.remove("no-scroll");
    }
    return () => {
      document.documentElement.classList.remove("no-scroll");
      document.body.classList.remove("no-scroll");
    };
  }, [isAdding, isEditing]);

  const handleStartEdit = (member: any) => {
    const names = (member.name || "").split(" ");
    const firstName = names[0] || "";
    const lastName = names.slice(1).join(" ") || "";
    
    setEditingMember(member);
    setEditForm({
      firstName,
      lastName,
      email: member.email || "",
      accessCode: "",
      role: member.isObservation ? "integration_observation" : member.role === "Responsable" ? "integration_responsable" : member.role === "Second" ? "integration_second" : "integration_conseiller",
      canDispatchAll: Boolean(member.canDispatchAll)
    });
    setIsEditing(true);
  };

  const handleToggleDispatchPermission = async (member: any) => {
    if (!church?.id || !member.contextId) return;
    const nextVal = !member.canDispatchAll;
    
    // Optimistic local state update
    setTeam(prev => prev.map(m => m.id === member.id ? { ...m, canDispatchAll: nextVal } : m));
    
    const accessToken = await getFreshAccessToken();
    const res = await setCounselorDispatchPermission({
      churchId: church.id,
      contextId: member.contextId,
      canDispatchAll: nextVal,
      accessToken
    });

    if (!res.success) {
      setTeam(prev => prev.map(m => m.id === member.id ? { ...m, canDispatchAll: !nextVal } : m));
      notify("Erreur lors de la mise à jour de la délégation : " + res.error);
    } else {
      notify(nextVal 
        ? `Délégation accordée à ${member.name} : accès à tous les invités et affectation globale activés.` 
        : `Délégation retirée pour ${member.name}.`
      );
    }
  };

  const handleEditCounselor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editForm.firstName || !editForm.lastName) {
      notify("Veuillez renseigner le prénom et le nom.");
      return;
    }
    if (editForm.role !== "integration_observation" && !editForm.email) {
      notify("L'adresse e-mail est obligatoire pour ce rôle.");
      return;
    }

    setSubmitting(true);
    try {
      const accessToken = await getFreshAccessToken();
      const res = await updateIntegrationTeamMember({
        churchId: church.id,
        userId: editingMember.id,
        contextId: editingMember.contextId,
        firstName: editForm.firstName,
        lastName: editForm.lastName,
        email: editForm.email || undefined,
        accessCode: editForm.accessCode || undefined,
        role: editForm.role,
        canDispatchAll: editForm.role === "integration_conseiller" ? editForm.canDispatchAll : undefined,
        accessToken
      });

      if (!res.success) throw new Error(res.error);

      notify("Informations du membre de l'équipe mises à jour avec succès !");
      setIsEditing(false);
      await fetchTeam(church.id);
    } catch (err: any) {
      console.error("Error editing counselor:", err);
      notify("Erreur lors de la modification : " + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const init = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      // Ensure Supabase auth session & SSR cookies are fresh before invoking server actions
      const session = await getSafeSession();

      let info: any = getActiveUserInfo();
      if (!info) {
        const rawUser = localStorage.getItem("poimen_user_info");
        if (rawUser) {
          try { info = JSON.parse(rawUser); } catch {}
        }
      }

      // If local user info is missing but Supabase session exists, recover active integration context
      if (!info && session?.user) {
        const { data: ctx } = await supabase
          .from("user_contexts")
          .select("*")
          .eq("user_id", session.user.id)
          .eq("context_type", "integration")
          .eq("active", true)
          .maybeSingle();
        if (ctx) {
          info = contextToUserInfo(ctx);
          localStorage.setItem("poimen_active_context", JSON.stringify(ctx));
          localStorage.setItem("poimen_user_info", JSON.stringify(info));
        }
      }

      if (!info) {
        window.location.href = "/login";
        return;
      }
      setUserInfo(info);

      // Resolve church from localStorage or recover from active context / user info
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      let churchObj: any = null;
      const savedChurch = localStorage.getItem("selected_church");
      if (savedChurch) {
        try {
          const parsed = JSON.parse(savedChurch);
          if (parsed?.id && uuidRe.test(String(parsed.id))) {
            churchObj = parsed;
          }
        } catch {}
      }
      if (!churchObj?.id) {
        const fallbackChurchId = getActiveContext()?.church_id || info?.church_id;
        if (fallbackChurchId && uuidRe.test(String(fallbackChurchId))) {
          const { data: chData } = await supabase
            .from("churches")
            .select("*")
            .eq("id", fallbackChurchId)
            .maybeSingle();
          churchObj = chData || { id: fallbackChurchId, name: "ICC" };
          if (chData) {
            localStorage.setItem("selected_church", JSON.stringify(chData));
          }
        }
      }
      if (!churchObj?.id) {
        window.location.href = "/";
        return;
      }
      setChurch(churchObj);

      // Fetch team only if integration leader (or super admin)
      const normalizedRole = (info.role || "").toLowerCase().trim().replaceAll("_", " ");
      const isLeader = ["integration responsable", "integration second", "super admin", "admin"].includes(normalizedRole);
      if (isLeader) {
        await fetchTeam(churchObj.id);
      } else {
        window.location.href = "/dashboard";
        return;
      }
    } catch (e: any) {
      console.error("Initialization error:", e);
      setLoadError(e?.message || "Impossible de charger l’équipe.");
    } finally {
      setLoading(false);
    }
  };

  const fetchTeam = async (churchId: string) => {
    setLoadError(null);
    try {
      const accessToken = await getFreshAccessToken();
      let res = await listIntegrationTeam(churchId, accessToken);
      // If SSR auth cookie & initial token were stale, force single-flight refresh once and retry
      if (!res.success && (res.error === "Non authentifie." || res.error === "Non authentifié.")) {
        const refreshedToken = await getFreshAccessToken(true);
        if (refreshedToken) {
          res = await listIntegrationTeam(churchId, refreshedToken);
        }
      }
      if (!res.success) throw new Error(res.error || "Accès refusé.");
      setTeam(res.team || []);
    } catch (e: any) {
      console.error("Error fetching team:", e);
      setLoadError(e?.message || "Impossible de charger l’équipe.");
    }
  };

  const handleAddCounselor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCounselor.firstName || !newCounselor.lastName) {
      notify("Veuillez renseigner le nom et le prénom.");
      return;
    }

    const isObservation = newCounselor.role === "integration_observation";

    if (!isObservation) {
      if (!newCounselor.email || !newCounselor.accessCode) {
        notify("Veuillez renseigner l'adresse e-mail et le mot de passe initial.");
        return;
      }
    }

    setSubmitting(true);
    try {
      // Verify counselor doesn't already exist in team if email provided
      if (newCounselor.email?.trim()) {
        const existing = team.find(t => t.email && t.email.toLowerCase() === newCounselor.email.toLowerCase().trim());
        if (existing) {
          notify("Un membre avec cet e-mail fait déjà partie de l'équipe.");
          setSubmitting(false);
          return;
        }
      }

      const accessToken = await getFreshAccessToken();
      const res = await createIntegrationTeamMember({
        churchId: church.id,
        firstName: newCounselor.firstName,
        lastName: newCounselor.lastName,
        email: newCounselor.email?.trim() || undefined,
        accessCode: isObservation ? undefined : newCounselor.accessCode,
        role: newCounselor.role,
        accessToken
      });

      if (!res.success) throw new Error(res.error);

      if (isObservation) {
        notify("Conseiller en observation enregistré avec succès dans la base de données !");
      } else {
        notify(res.requiresPrimaryPassword
          ? "Membre ajouté. Son compte existant conserve son mot de passe personnel."
          : "Membre créé. Communiquez-lui son mot de passe initial par un canal privé.");
      }
      
      setNewCounselor({ firstName: "", lastName: "", email: "", accessCode: "", role: "integration_conseiller" });
      setIsAdding(false);
      await fetchTeam(church.id);
    } catch (err: any) {
      console.error("Error adding counselor:", err);
      notify("Erreur lors de l'enregistrement : " + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteMember = async (member: any) => {
    const confirmMsg = member.isObservation
      ? `Retirer ${member.name} des conseillers en observation ?`
      : member.status === "pending"
      ? "Annuler l'invitation de ce conseiller ?"
      : "Supprimer définitivement ce conseiller de votre équipe ? Il perdra tout accès à ses affectations.";
      
    if (!await confirm(confirmMsg)) return;

    setLoading(true);
    try {
      const accessToken = await getFreshAccessToken();
      const deactivation = await deactivateIntegrationTeamMember({
        churchId: church.id,
        userId: member.id,
        contextId: member.contextId,
        accessToken
      });
      if (!deactivation.success) throw new Error(deactivation.error);

      notify(member.isObservation ? "Conseiller en observation retiré de l'équipe." : "Membre retiré de l'équipe avec succès.");
      await fetchTeam(church.id);
      return;
    } catch (err: any) {
      console.error("Error deleting member:", err);
      notify("Erreur : " + err.message);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className={styles.page}>
        <IntegrationSubNav group="operations" />
        <div className={styles.state}>
          <PoimenLoader size="sm" label="Chargement de l’équipe…" />
        </div>
      </div>
    );
  }

  if (loadError) {
    const needsRelogin = /non authentifi/i.test(loadError);
    return (
      <section className={styles.page} aria-labelledby="team-error-title">
        <IntegrationSubNav group="operations" />
        <h1 id="team-error-title" className="page-title">Équipe d’intégration</h1>
        <div className={styles.state}>
          <p role="alert">Impossible de charger l’équipe.</p>
          {loadError !== "Impossible de charger l’équipe." && (
            <p className={styles.errorDetail}>{loadError}</p>
          )}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-outline" onClick={() => void init()}>Réessayer</button>
            {needsRelogin && (
              <a href="/login" className="btn btn-primary">Se reconnecter</a>
            )}
          </div>
        </div>
      </section>
    );
  }

  const getInitials = (name?: string | null, email?: string | null) => {
    const clean = (name || email || "C").trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    return `${parts[0]?.[0] || ""}${parts[1]?.[0] || ""}`.toUpperCase() || "C";
  };

  const activeCounselors = team.filter(member => member.status === "active" && !member.isObservation);
  const observationCount = team.filter(member => member.isObservation).length;
  const pendingCount = team.filter(member => member.status === "pending").length;
  const totalWorkload = team.reduce((sum, member) => sum + (member.workload || 0), 0);
  const meanWorkload = new Intl.NumberFormat("fr", { maximumFractionDigits: 1 }).format(activeCounselors.length ? totalWorkload / activeCounselors.length : 0);

  return (
    <div className={styles.page}>
      <IntegrationSubNav group="operations" />
      <header className={styles.header}>
        <h1 className="page-title">Équipe d’intégration</h1>
        <button type="button" className="btn btn-primary" onClick={() => setIsAdding(true)}>
          <Plus size={16} aria-hidden="true" /> Ajouter un conseiller
        </button>
      </header>

      <section className={styles.workload} aria-labelledby="team-load-title">
        <h2 id="team-load-title">Charge de suivi</h2>
        <dl className={styles.metrics}>
          <div>
            <dt>Conseillers</dt>
            <dd>{team.length}</dd>
            <dd className={styles.metricDetail}>{activeCounselors.length} en activité{observationCount > 0 ? ` · ${observationCount} en observation` : ""}{pendingCount > 0 ? ` · ${pendingCount} en attente` : ""}</dd>
          </div>
          <div>
            <dt>Affectations actives</dt>
            <dd>{totalWorkload}</dd>
            <dd className={styles.metricDetail}>Invités pris en charge</dd>
          </div>
          <div>
            <dt>Suivis par conseiller actif</dt>
            <dd>{meanWorkload}</dd>
          </div>
        </dl>
      </section>



      {/* Grid listing */}
      <div style={{ background: "var(--surface-solid)", border: "1px solid var(--border)", borderRadius: 20, overflow: "hidden", boxShadow: "var(--shadow-soft)" }}>
        <div style={{ padding: "clamp(12px, 2vw, 18px) clamp(14px, 2.5vw, 24px)", borderBottom: "1px solid var(--border)", background: "var(--surface-soft)" }}>
          <h2 className={styles.listTitle}>Conseillers</h2>
        </div>
        <div>
          {team.length === 0 ? (
            <div style={{ padding: "60px 24px", textAlign: "center", color: "var(--muted)" }}>
              <div style={{ opacity: 0.3, marginBottom: 16 }}><Users size={48} style={{ margin: "0 auto" }} /></div>
              <p style={{ fontSize: 14, marginBottom: 16 }}>Aucun conseiller n'est configuré dans votre équipe.</p>
              <button className="btn btn-primary" onClick={() => setIsAdding(true)}><Plus size={16} /> Ajouter le premier conseiller</button>
            </div>
          ) : (
            <div className={styles.tableWrap} role="region" aria-label="Liste des conseillers" tabIndex={0}>
              <table className={styles.teamTable}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left", background: "var(--surface-soft)" }}>
                    <th style={{ padding: "14px 24px", fontSize: 12.5, fontWeight: 600, color: "var(--muted)" }}>Nom & Prénom</th>
                    <th style={{ padding: "14px 24px", fontSize: 12.5, fontWeight: 600, color: "var(--muted)" }}>Rôle</th>
                    <th style={{ padding: "14px 20px", fontSize: 12.5, fontWeight: 600, color: "var(--muted)", textAlign: "center" }}>Délégation d'affectation</th>
                    <th style={{ padding: "14px 24px", fontSize: 12.5, fontWeight: 600, color: "var(--muted)" }}>Statut</th>
                    <th style={{ padding: "14px 24px", fontSize: 12.5, fontWeight: 600, color: "var(--muted)", textAlign: "center" }}>Charge active</th>
                    <th style={{ padding: "14px 24px", fontSize: 12.5, fontWeight: 600, color: "var(--muted)" }}>Enregistré le</th>
                    <th style={{ padding: "14px 24px", textAlign: "right" }}></th>
                  </tr>
                </thead>
                <tbody>
                  {team.map((member, i) => (
                    <tr key={member.id} style={{ borderBottom: i < team.length - 1 ? "1px solid var(--border-light)" : "none", background: member.isObservation || member.status === "pending" ? "color-mix(in srgb, var(--orange-bg) 45%, transparent)" : "transparent" }}>
                      <td data-label="Membre" style={{ padding: "16px 24px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                          <div 
                            className={`avatar ${member.status === "pending" ? "avatar-effect-pulse" : ""}`} 
                            style={{ 
                              width: 38, 
                              height: 38, 
                              fontSize: 13, 
                              fontWeight: 700,
                              border: `1px solid ${member.isObservation || member.status === "pending" ? "color-mix(in srgb, var(--orange) 40%, transparent)" : "color-mix(in srgb, var(--accent) 25%, transparent)"}`,
                              background: member.isObservation || member.status === "pending" ? "var(--orange-bg)" : "var(--tint)",
                              color: member.isObservation || member.status === "pending" ? "var(--orange)" : "var(--accent)"
                            }}
                          >
                            {getInitials(member.name, member.email)}
                          </div>
                          <div>
                            <div style={{ fontSize: 14.5, fontWeight: 700, color: "var(--cream)" }}>{member.name || member.email || "Conseiller"}</div>
                            <div style={{ fontSize: 12.5, color: "var(--muted)", display: "flex", alignItems: "center", gap: 4, marginTop: 2 }}>
                              <Mail size={12} /> 
                              {member.email ? (
                                <span>{member.email}</span>
                              ) : (
                                <span style={{ fontStyle: "italic", opacity: 0.65 }}>Non renseigné</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td data-label="Rôle" style={{ padding: "16px 24px", fontSize: 13, color: "var(--cream-dim)" }}>
                        {member.isObservation ? (
                          <span style={{ 
                            display: "inline-flex", 
                            alignItems: "center", 
                            gap: 5, 
                            fontSize: 12, 
                            fontWeight: 600, 
                            color: "var(--orange)", 
                            background: "var(--orange-bg)", 
                            border: "1px solid color-mix(in srgb, var(--orange) 30%, transparent)", 
                            padding: "3px 10px", 
                            borderRadius: 999 
                          }}>
                            En observation
                          </span>
                        ) : (
                          member.role
                        )}
                      </td>
                      <td data-label="Délégation" style={{ padding: "16px 20px", textAlign: "center" }}>
                        {member.isObservation ? (
                          <span style={{ fontSize: 13, color: "var(--muted)" }}>—</span>
                        ) : member.role === "Responsable" || member.role === "Second" ? (
                          <span style={{ fontSize: 12, color: "var(--accent)", fontWeight: 600, background: "var(--tint)", padding: "4px 10px", borderRadius: 999 }}>
                            Leader
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleToggleDispatchPermission(member)}
                            title={member.canDispatchAll ? "Cliquer pour révoquer la délégation (ce conseiller ne verra plus que ses propres âmes)" : "Cliquer pour accorder la délégation (permettra à ce conseiller de voir tous les invités et de les affecter)"}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                              minHeight: 36,
                              padding: "4px 14px",
                              borderRadius: 999,
                              fontSize: 12.5,
                              fontWeight: 600,
                              cursor: "pointer",
                              transition: "all 0.18s ease",
                              background: member.canDispatchAll ? "var(--tint)" : "var(--surface-soft)",
                              border: member.canDispatchAll ? "1px solid color-mix(in srgb, var(--accent) 40%, transparent)" : "1px solid var(--border)",
                              color: member.canDispatchAll ? "var(--accent)" : "var(--cream-dim)"
                            }}
                          >
                            <span style={{ 
                              width: 8, 
                              height: 8, 
                              borderRadius: "50%", 
                              background: member.canDispatchAll ? "var(--green)" : "var(--muted)" 
                            }} />
                            <span>{member.canDispatchAll ? "Voir & Affecter tout" : "Restreint"}</span>
                          </button>
                        )}
                      </td>
                      <td data-label="Statut" style={{ padding: "16px 24px" }}>
                        {member.isObservation ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, color: "var(--orange)", background: "var(--orange-bg)", padding: "4px 10px", borderRadius: 999, fontWeight: 600 }}>
                            En observation
                          </span>
                        ) : member.status === "active" ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, color: "var(--green)", background: "var(--green-bg)", padding: "4px 10px", borderRadius: 999, fontWeight: 600 }}>
                            <CheckCircle2 size={13} /> Actif
                          </span>
                        ) : (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, color: "var(--orange)", background: "var(--orange-bg)", padding: "4px 10px", borderRadius: 999, fontWeight: 600 }}>
                            <Clock3 size={12} /> En attente
                          </span>
                        )}
                      </td>
                      <td data-label="Charge active" style={{ padding: "16px 24px", textAlign: "center" }}>
                        {member.isObservation ? (
                          <span style={{ color: "var(--muted)", fontSize: 12 }}>—</span>
                        ) : member.status === "active" ? (
                          <span className={`badge ${member.workload > 5 ? "badge-red" : member.workload > 2 ? "badge-gold" : ""}`} style={{ fontSize: 12, padding: "3px 10px", fontWeight: 700 }}>
                            {member.workload} invités
                          </span>
                        ) : (
                          <span style={{ color: "var(--muted)", fontSize: 12 }}>—</span>
                        )}
                      </td>
                      <td data-label="Enregistré le" style={{ padding: "16px 24px", fontSize: 12, color: "var(--muted)" }}>
                        {member.createdAt ? new Date(member.createdAt).toLocaleDateString("fr-FR") : "—"}
                      </td>
                      <td data-label="Actions" style={{ padding: "16px 24px", textAlign: "right", whiteSpace: "nowrap" }}>
                        <button 
                          className="btn-icon" 
                          onClick={() => handleStartEdit(member)}
                          style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", transition: "color 0.2s ease", marginRight: 12 }}
                          onMouseEnter={e => e.currentTarget.style.color = "var(--accent)"}
                          onMouseLeave={e => e.currentTarget.style.color = "var(--muted)"}
                          title="Modifier les informations"
                        >
                          <Pencil size={15} />
                        </button>
                        <button 
                          className="btn-icon" 
                          onClick={() => handleDeleteMember(member)}
                          style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", transition: "color 0.2s ease" }}
                          onMouseEnter={e => e.currentTarget.style.color = "var(--red)"}
                          onMouseLeave={e => e.currentTarget.style.color = "var(--muted)"}
                          title={member.isObservation ? "Retirer de l'équipe" : member.status === "pending" ? "Annuler l'invitation" : "Supprimer de l'équipe"}
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Modal: Pre-register new counselor */}
      {typeof window !== "undefined" && isAdding && createPortal(
        <div className="modal-overlay" onClick={() => setIsAdding(false)}>
          <div 
            className="custom-modal" 
            onClick={e => e.stopPropagation()}
            style={{ maxWidth: 440 }}
          >
            <button onClick={() => setIsAdding(false)} style={{ position: "absolute", top: 20, right: 20, background: "none", border: "none", color: "var(--muted)", cursor: "pointer", transition: "color 0.2s" }} onMouseEnter={e => e.currentTarget.style.color = "var(--cream)"} onMouseLeave={e => e.currentTarget.style.color = "var(--muted)"}><X size={20} /></button>
            
            <div style={{ textAlign: "center", marginBottom: 24 }}>
              <div style={{ width: 44, height: 44, borderRadius: "50%", background: "var(--tint)", border: "1px solid color-mix(in srgb, var(--accent) 25%, transparent)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--accent)", margin: "0 auto 12px" }}>
                <UserPlus size={20} />
              </div>
              <h3 style={{ fontSize: "clamp(16px, 2.5vw, 22px)", fontWeight: 700, margin: 0, fontFamily: "var(--font-display)", color: "var(--cream)" }}>Nouveau Conseiller</h3>
              <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>Pré-enregistrer un membre de votre équipe d'intégration</p>
            </div>

            <form onSubmit={handleAddCounselor} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div className="form-grid-2">
                <div>
                  <label className="form-label">Prénom</label>
                  <input className="input" placeholder="Ex: Jean" value={newCounselor.firstName} onChange={e => setNewCounselor({...newCounselor, firstName: e.target.value})} required style={{ minHeight: 44 }} />
                </div>
                <div>
                  <label className="form-label">Nom</label>
                  <input className="input" placeholder="Ex: Dupont" value={newCounselor.lastName} onChange={e => setNewCounselor({...newCounselor, lastName: e.target.value})} required style={{ minHeight: 44 }} />
                </div>
              </div>

              <div>
                <label className="form-label">Rôle dans l'équipe</label>
                <CustomSelect 
                  value={newCounselor.role} 
                  onChange={val => setNewCounselor({...newCounselor, role: val})} 
                  options={NEW_ROLE_OPTIONS}
                />
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <label className="form-label" style={{ margin: 0 }}>Adresse e-mail</label>
                  {newCounselor.role === "integration_observation" && (
                    <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 500 }}>Facultatif</span>
                  )}
                </div>
                <input 
                  className="input" 
                  type="email" 
                  placeholder="counselor@email.com" 
                  value={newCounselor.email} 
                  onChange={e => setNewCounselor({...newCounselor, email: e.target.value})} 
                  required={newCounselor.role !== "integration_observation"} 
                  style={{ minHeight: 44 }} 
                />
              </div>

              {newCounselor.role === "integration_observation" ? (
                <div style={{ background: "var(--tint)", border: "1px solid color-mix(in srgb, var(--accent) 22%, transparent)", borderRadius: 12, padding: "12px 14px", display: "flex", gap: 10, alignItems: "center" }}>
                  <div style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--accent)", flexShrink: 0 }} />
                  <div style={{ fontSize: 13, color: "var(--cream)", lineHeight: 1.5 }}>
                    <strong style={{ color: "var(--accent)" }}>Phase d&apos;observation :</strong> Ce membre est répertorié dans la base pour le comptage de l'équipe et les plannings sans accès direct à l'application.
                  </div>
                </div>
              ) : (
                <div>
                  <label className="form-label">Code d'accès secret</label>
                  <input className="input" type="password" autoComplete="new-password" minLength={12} maxLength={128} placeholder="12 caractères minimum" value={newCounselor.accessCode} onChange={e => setNewCounselor({...newCounselor, accessCode: e.target.value})} required style={{ height: 40, letterSpacing: 1.5 }} />
                  <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 6 }}>Ce code servira de mot de passe lors de sa toute première connexion.</p>
                </div>
              )}

              <div style={{ display: "flex", gap: 12, paddingTop: 10 }}>
                <button type="button" className="btn btn-subtle" style={{ flex: 1, height: 44 }} onClick={() => setIsAdding(false)}>Annuler</button>
                <button type="submit" className="btn btn-primary" style={{ flex: 1, height: 44, justifyContent: "center" }} disabled={submitting}>
                  {submitting ? <Loader2 className="animate-spin" size={18} /> : "Enregistrer"}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Modal: Edit team member */}
      {typeof window !== "undefined" && isEditing && editingMember && createPortal(
        <div className="modal-overlay" onClick={() => setIsEditing(false)}>
          <div 
            className="custom-modal" 
            onClick={e => e.stopPropagation()}
            style={{ maxWidth: 440 }}
          >
            <button onClick={() => setIsEditing(false)} style={{ position: "absolute", top: 20, right: 20, background: "none", border: "none", color: "var(--muted)", cursor: "pointer", transition: "color 0.2s" }} onMouseEnter={e => e.currentTarget.style.color = "var(--cream)"} onMouseLeave={e => e.currentTarget.style.color = "var(--muted)"}><X size={20} /></button>
            
            <div style={{ textAlign: "center", marginBottom: 24 }}>
              <div style={{ width: 44, height: 44, borderRadius: "50%", background: "var(--tint)", border: "1px solid color-mix(in srgb, var(--accent) 25%, transparent)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--accent)", margin: "0 auto 12px" }}>
                <Pencil size={20} />
              </div>
              <h3 style={{ fontSize: "clamp(16px, 2.5vw, 22px)", fontWeight: 700, margin: 0, fontFamily: "var(--font-display)", color: "var(--cream)" }}>Modifier les informations</h3>
              <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>Modifier un membre de l'équipe d'intégration</p>
            </div>

            <form onSubmit={handleEditCounselor} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div className="form-grid-2">
                <div>
                  <label className="form-label">Prénom</label>
                  <input className="input" placeholder="Ex: Jean" value={editForm.firstName} onChange={e => setEditForm({...editForm, firstName: e.target.value})} required style={{ minHeight: 44 }} />
                </div>
                <div>
                  <label className="form-label">Nom</label>
                  <input className="input" placeholder="Ex: Dupont" value={editForm.lastName} onChange={e => setEditForm({...editForm, lastName: e.target.value})} required style={{ minHeight: 44 }} />
                </div>
              </div>

              <div>
                <label className="form-label">Rôle dans l'équipe</label>
                <CustomSelect 
                  value={editForm.role} 
                  onChange={val => setEditForm({...editForm, role: val})} 
                  options={EDIT_ROLE_OPTIONS}
                />
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <label className="form-label" style={{ margin: 0 }}>Adresse e-mail</label>
                  {editingMember.isObservation && (
                    <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 500 }}>Facultatif</span>
                  )}
                </div>
                {editingMember.isObservation ? (
                  <input 
                    className="input" 
                    type="email" 
                    placeholder="counselor@email.com" 
                    value={editForm.email} 
                    onChange={e => setEditForm({...editForm, email: e.target.value})} 
                    style={{ minHeight: 44 }} 
                  />
                ) : (
                  <input className="input" type="email" value={editForm.email} readOnly style={{ minHeight: 44 }} />
                )}
              </div>

              {editForm.role === "integration_observation" ? (
                <div style={{ background: "var(--tint)", border: "1px solid color-mix(in srgb, var(--accent) 22%, transparent)", borderRadius: 12, padding: "12px 14px", display: "flex", gap: 10, alignItems: "center" }}>
                  <div style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--accent)", flexShrink: 0 }} />
                  <div style={{ fontSize: 13, color: "var(--cream)", lineHeight: 1.5 }}>
                    <strong style={{ color: "var(--accent)" }}>Conseiller en observation :</strong> Ce membre ne possède pas d&apos;accès direct à l&apos;application et est comptabilisé dans les effectifs de l&apos;équipe.
                  </div>
                </div>
              ) : editForm.role === "integration_conseiller" ? (
                <div style={{ background: "var(--surface-soft)", border: "1px solid var(--border)", borderRadius: 12, padding: 14 }}>
                  <label style={{ display: "flex", alignItems: "flex-start", gap: 10, cursor: "pointer" }}>
                    <input 
                      type="checkbox" 
                      checked={editForm.canDispatchAll} 
                      onChange={e => setEditForm({...editForm, canDispatchAll: e.target.checked})}
                      style={{ marginTop: 2, width: 18, height: 18, accentColor: "var(--accent)" }}
                    />
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--cream)" }}>Délégation d&apos;affectation globale</div>
                      <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 3, lineHeight: 1.5 }}>
                        Permet à ce conseiller de voir tous les invités de l'église et de les affecter aux autres. Il ne pourra cependant faire aucune modification sur ceux-ci, sauf ceux qu'il a lui-même encodé.
                      </div>
                    </div>
                  </label>
                </div>
              ) : null}

              {!editingMember.isObservation && (
                <div>
                  <p className="form-label">L’adresse de connexion et le mot de passe sont gérés par le titulaire du compte.</p>
                </div>
              )}

              <div style={{ display: "flex", gap: 12, paddingTop: 10 }}>
                <button type="button" className="btn btn-subtle" style={{ flex: 1, height: 44 }} onClick={() => setIsEditing(false)}>Annuler</button>
                <button type="submit" className="btn btn-primary" style={{ flex: 1, height: 44, justifyContent: "center" }} disabled={submitting}>
                  {submitting ? <Loader2 className="animate-spin" size={18} /> : "Enregistrer"}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
