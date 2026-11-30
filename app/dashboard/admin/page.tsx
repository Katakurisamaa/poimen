"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Plus, MapPin, Key, Trash2, Edit2, Globe, ShieldCheck, Users, Link as LinkIcon, Check, Copy, X, CheckCircle2, XCircle, Church } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { createChurchInvitation } from "@/app/actions/church";
import { listHouseCellAdminOptions } from "@/app/actions/cellules";
import { useFeedback } from "@/components/experience/FeedbackProvider";

export default function SuperAdminDashboard() {
  return (
    <Suspense fallback={<div className="loading-state" style={{ padding: 40, textAlign: "center", color: "var(--gold-light)", fontSize: 18 }}>Chargement de la console d'administration...</div>}>
      <AdminContent />
    </Suspense>
  );
}

function AdminContent() {
  const { notify, confirm } = useFeedback();
  const searchParams = useSearchParams();
  const router = useRouter();
  const tabParam = searchParams.get("tab");

  const [activeTab, setActiveTab] = useState("ecosystem"); 
  const [churches, setChurches] = useState<any[]>([]);
  const [pendingBergeries, setPendingBergeries] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [cellDepartmentStatusError, setCellDepartmentStatusError] = useState(false);

  useEffect(() => {
    // Sync activeTab with URL param
    if (!tabParam || tabParam === "ecosystem") {
      setActiveTab("ecosystem");
    } else if (["churches", "approvals"].includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    const [chRes, pRes, cellRes] = await Promise.all([
      supabase.from("churches").select("*, bergeries(*)").order("name"),
      supabase.from("bergeries").select("*, churches(name)").eq("status", "pending"),
      listHouseCellAdminOptions(),
    ]);

    if (cellRes.success) {
      const managers = new Map<string, any>();
      (cellRes.churches || []).forEach((church: any) => managers.set(church.id, church.houseCellsManager || null));
      setCellDepartmentStatusError(false);
      if (chRes.data) setChurches(chRes.data.map((church: any) => ({ ...church, houseCellsManager: managers.get(church.id) || null })));
    } else {
      setCellDepartmentStatusError(true);
      if (chRes.data) setChurches(chRes.data.map((church: any) => ({ ...church, houseCellsManager: null })));
    }
    if (pRes.data) setPendingBergeries(pRes.data);
    setLoading(false);
  };

  const [isAdding, setIsAdding] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editingChurch, setEditingChurch] = useState<any>(null);
  const [isInviting, setIsInviting] = useState(false);
  const [inviteLink, setInviteLink] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const shouldLock = isAdding || isEditing || isInviting;
    if (shouldLock) {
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
  }, [isAdding, isEditing, isInviting]);

  const [newChurch, setNewChurch] = useState({ 
    name: "", 
    city: "", 
    country: "Belgique", 
    access_code: "",
    integration_email: "",
    integration_access_code: "",
    integration_first_name: "",
    integration_last_name: ""
  });

  const generateInvite = async () => {
    try {
      const res = await createChurchInvitation();
      if (!res.success || !res.token) {
        notify("Erreur lors de la création de l'invitation : " + (res.error || "Inconnue"));
        return;
      }
      const origin = typeof window !== "undefined" ? window.location.origin : "https://poimen.org";
      setInviteLink(`${origin}/setup-church?token=${res.token}`);
      setIsInviting(true);
    } catch (err: any) {
      notify("Erreur : " + err.message);
    }
  };

  const copyLink = () => {
    navigator.clipboard.writeText(inviteLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const addChurch = async () => {
    if (!newChurch.name || !newChurch.access_code) {
      notify("Veuillez remplir tous les champs obligatoires.");
      return;
    }

    const { data, error } = await supabase.from("churches").insert([newChurch]).select();
    if (!error && data) {
      // Add the new church to the list, initializing empty bergeries
      setChurches([...churches, { ...data[0], bergeries: [] }]);
      setIsAdding(false);
      setNewChurch({ name: "", city: "", country: "Belgique", access_code: "", integration_email: "", integration_access_code: "", integration_first_name: "", integration_last_name: "" });
      notify("Église créée avec succès !");
    } else {
      console.error("Error creating church:", error);
      const isSchemaError = error?.message?.includes("column") || error?.message?.includes("access_code");
      notify(
        `Erreur : ${error?.message || "Inconnue"}. ` +
        (isSchemaError 
          ? "Il semble que la table 'churches' n'est pas à jour." 
          : "Vérifiez les politiques RLS ou votre compte.")
      );
    }
  };

  const handleEditClick = (church: any) => {
    setEditingChurch({
      id: church.id,
      name: church.name,
      city: church.city,
      country: church.country,
      access_code: church.access_code || "",
      integration_email: church.integration_email || "",
      integration_access_code: church.integration_access_code || "",
      integration_first_name: church.integration_first_name || "",
      integration_last_name: church.integration_last_name || ""
    });
    setIsEditing(true);
  };

  const updateChurch = async () => {
    if (!editingChurch.name || !editingChurch.access_code) {
      notify("Veuillez remplir tous les champs obligatoires.");
      return;
    }

    const { data, error } = await supabase
      .from("churches")
      .update({
        name: editingChurch.name,
        city: editingChurch.city,
        country: editingChurch.country,
        access_code: editingChurch.access_code,
        integration_email: editingChurch.integration_email || null,
        integration_access_code: editingChurch.integration_access_code || null,
        integration_first_name: editingChurch.integration_first_name || null,
        integration_last_name: editingChurch.integration_last_name || null
      })
      .eq("id", editingChurch.id)
      .select();

    if (!error && data) {
      setChurches(churches.map(c => c.id === editingChurch.id ? { ...c, ...data[0] } : c));
      setIsEditing(false);
      setEditingChurch(null);
      notify("Église modifiée avec succès !");
    } else {
      console.error("Error updating church:", error);
      notify(`Erreur lors de la modification de l'église : ${error?.message || "Inconnue"}`);
    }
  };

  const deleteChurch = async (id: string) => {
    if (!await confirm("Êtes-vous sûr de vouloir supprimer cette église ? Tout le contenu rattaché (familles, membres, activités, invitations) sera définitivement supprimé en cascade.")) return;
    const { error } = await supabase.from("churches").delete().eq("id", id);
    if (!error) {
      setChurches(churches.filter(c => c.id !== id));
      notify("Église supprimée avec succès.");
    } else {
      console.error("Error deleting church:", error);
      notify(`Erreur lors de la suppression de l'église : ${error.message}`);
    }
  };

  const deleteBergerie = async (id: string) => {
    if (!await confirm("Supprimer cette Famille de Disciples ? Tout le contenu rattaché (membres, activités, invitations) sera définitivement supprimé.")) return;
    // Step 1: Disassociate any profiles referencing this bergerie
    const { error: profileError } = await supabase
      .from("profiles")
      .update({ bergerie_id: null })
      .eq("bergerie_id", id);
      
    if (profileError) {
      console.warn("Could not auto-disassociate profiles from this bergerie:", profileError);
    }

    // Step 2: Delete the bergerie
    const { error } = await supabase.from("bergeries").delete().eq("id", id);
    if (!error) {
      setChurches(churches.map(c => ({
        ...c,
        bergeries: c.bergeries?.filter((b: any) => b.id !== id)
      })));
      setPendingBergeries(pendingBergeries.filter(b => b.id !== id));
      notify("Famille supprimée avec succès.");
    } else {
      console.error("Error deleting bergerie:", error);
      notify(`Erreur lors de la suppression de la Famille : ${error.message}`);
    }
  };

  const approveBergerie = async (id: string) => {
    const pendingBg = pendingBergeries.find(b => b.id === id);
    if (!pendingBg) {
      notify("Demande introuvable.");
      return;
    }

    const { error: bgError } = await supabase.from("bergeries").update({ status: "active" }).eq("id", id);
    if (bgError) {
      console.error("Error approving bergerie:", bgError);
      notify(`Erreur lors de l'approbation de la Famille : ${bgError.message}`);
      return;
    }

    // Automatically provision the family creator inside the members table so everything is functional
    if (pendingBg.creator_email) {
      const dbRole = pendingBg.creator_role === "Second du berger" ? "Second" : 
                     pendingBg.creator_role === "Responsable de brebi" ? "Responsable" : 
                     pendingBg.creator_role || "Berger";

      let civilityVal = pendingBg.creator_civility || "M.";
      // Normalize to match database CHECK constraint ('M.', 'Mme.', 'Mlle.')
      if (civilityVal.includes("Mme")) {
        civilityVal = "Mme.";
      } else if (civilityVal.includes("Mlle")) {
        civilityVal = "Mlle.";
      } else {
        civilityVal = "M.";
      }

      const { error: memError } = await supabase.from("members").insert({
        bergerie_id: id,
        first_name: pendingBg.creator_first_name || "Nom",
        last_name: pendingBg.creator_last_name || "Prénom",
        civility: civilityVal,
        age: "26-30 ans",
        email: pendingBg.creator_email.toLowerCase().trim(),
        status: dbRole,
        is_conseiller: false,
        attendance: {}
      });

      if (memError) {
        console.warn("Could not insert creator into members table during approval:", memError);
      }
    }

    fetchData(); // Refresh to get the nested structure updated
  };

  if (loading) {
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "60vh", gap: 16 }}>
        <div className="spinner" style={{ width: 40, height: 40 }} />
        <div style={{ color: "var(--gold-light)", fontSize: 16, letterSpacing: "0.05em" }}>
          Chargement des données...
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
      <header className="page-header fade-in">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--gold-light)", marginBottom: 6 }}>
            <ShieldCheck size={16} />
            <span style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: 2.5, fontWeight: 700 }}>Administration Centrale</span>
          </div>
          <h2 className="page-title" style={{ margin: 0 }}>
            {activeTab === "churches" ? "Églises & Familles" : 
             activeTab === "approvals" ? "Approbations en attente" : 
             "Écosystème"}
          </h2>
        </div>
        <div style={{ display: "flex", gap: 12 }}>
          <button className="btn btn-ghost btn-sm" onClick={generateInvite}>
            <LinkIcon size={14} /> <span>Inviter une Église</span>
          </button>
          <button className="btn btn-primary btn-sm" onClick={() => setIsAdding(true)}>
            <Plus size={14} /> <span>Nouvelle Église</span>
          </button>
        </div>
      </header>

      {activeTab === "ecosystem" && (
        <div className="fade-in" style={{ display: "flex", flexDirection: "column", gap: 32 }}>
          <div className="bento bento-3">
            <div className="stat-card" style={{ cursor: "pointer", transition: "all 0.3s ease" }} onClick={() => router.push("/dashboard/admin?tab=churches")}>
              <Church size={24} className="stat-icon" style={{ color: "var(--sky)" }} />
              <span className="stat-label">Églises Partenaires</span>
              <div className="stat-value" style={{ color: "var(--sky)" }}>
                {churches.length}
              </div>
              <div className="stat-sub">Réseau d'édification actif</div>
            </div>
            <div className="stat-card" style={{ cursor: "pointer", transition: "all 0.3s ease" }} onClick={() => router.push("/dashboard/admin?tab=churches")}>
              <Users size={24} className="stat-icon" style={{ color: "var(--gold)" }} />
              <span className="stat-label">Total Familles</span>
              <div className="stat-value">
                {churches.reduce((acc, c) => acc + (c.bergeries?.length || 0), 0)}
              </div>
              <div className="stat-sub">Unités spirituelles de croissance</div>
            </div>
            <div className="stat-card" style={{ cursor: "pointer", border: pendingBergeries.length > 0 ? "1px solid rgba(245, 158, 11, 0.4)" : "1px solid var(--border)", boxShadow: pendingBergeries.length > 0 ? "0 0 20px rgba(245, 158, 11, 0.1)" : "", transition: "all 0.3s ease" }} onClick={() => router.push("/dashboard/admin?tab=approvals")}>
              <Globe size={24} className="stat-icon" style={{ color: "var(--orange)" }} />
              <span className="stat-label">En attente</span>
              <div className="stat-value" style={{ color: "var(--orange)" }}>
                {pendingBergeries.length}
              </div>
              <div className="stat-sub">Demandes d'approbations de bergeries</div>
            </div>
          </div>

          <div className="glass">
            <h3 style={{ fontSize: 18, fontWeight: 700, marginBottom: 20, letterSpacing: "0.03em" }}>Actions Administratives Rapides</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 20 }}>
              <div className="glass arch-card" style={{ padding: "32px 24px", textAlign: "center", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 16, transition: "all 0.35s ease" }} onClick={generateInvite}>
                <div style={{ width: 52, height: 52, borderRadius: "50%", background: "var(--gold-glow)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--gold)" }}>
                  <LinkIcon size={24} />
                </div>
                <div style={{ fontWeight: 700, fontSize: 14, color: "var(--cream)", textTransform: "uppercase", letterSpacing: "1px", fontFamily: "var(--font-body)" }}>Inviter une Église</div>
                <p style={{ fontSize: 11, color: "var(--muted)", margin: 0, lineHeight: 1.5 }}>Générer un lien d'invitation sécurisé pour permettre à un pasteur de déployer son église.</p>
              </div>
              <div className="glass arch-card" style={{ padding: "32px 24px", textAlign: "center", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 16, transition: "all 0.35s ease" }} onClick={() => setIsAdding(true)}>
                <div style={{ width: 52, height: 52, borderRadius: "50%", background: "var(--gold-glow)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--gold)" }}>
                  <Plus size={24} />
                </div>
                <div style={{ fontWeight: 700, fontSize: 14, color: "var(--cream)", textTransform: "uppercase", letterSpacing: "1px", fontFamily: "var(--font-body)" }}>Enregistrer une Église</div>
                <p style={{ fontSize: 11, color: "var(--muted)", margin: 0, lineHeight: 1.5 }}>Créer et configurer manuellement une nouvelle église partenaire dans l'écosystème Poimén.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === "churches" && (
        <div className="fade-in" style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          {churches.map((church) => (
            <div key={church.id} className="glass" style={{ overflow: "hidden", padding: 0 }}>
              <div style={{ padding: "20px 24px", background: "var(--surface-soft)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16, borderBottom: "1px solid var(--border)" }}>
                <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 16, minWidth: 0, flex: 1 }}>
                  <div style={{ width: 44, height: 44, borderRadius: 12, background: "var(--gold-glow)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--gold)", border: "1px solid rgba(212,175,55,0.25)", flexShrink: 0 }}>
                    <Church size={22} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h3 style={{ margin: 0, fontSize: 19, fontWeight: 700, color: "var(--cream)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{church.name}</h3>
                    <div style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 4 }}>
                      <span style={{ display: "flex", alignItems: "center", gap: 4, whiteSpace: "nowrap" }}><MapPin size={12} /> {church.city}, {church.country}</span>
                      <span style={{ color: "rgba(212,175,55,0.15)" }}>|</span>
                      <span style={{ display: "flex", alignItems: "center", gap: 4, whiteSpace: "nowrap" }}><Key size={12} style={{ color: "var(--gold)" }} /> Code: <code style={{ color: "var(--gold-light)", fontWeight: 700 }}>{church.access_code}</code></span>
                      {church.integration_email && (
                        <>
                          <span style={{ color: "rgba(212,175,55,0.15)" }}>|</span>
                          <span style={{ color: "var(--cream-dim)", fontSize: 11, background: "rgba(212, 175, 55, 0.08)", padding: "2px 6px", borderRadius: 4, border: "1px solid rgba(212, 175, 55, 0.15)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            Intégration: {church.integration_email}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                  <button className="btn-icon btn-icon-gold" onClick={() => handleEditClick(church)} title="Modifier l'église"><Edit2 size={14} /></button>
                  <button className="btn-icon btn-icon-red" onClick={() => deleteChurch(church.id)} title="Supprimer l'église"><Trash2 size={14} /></button>
                </div>
              </div>
              
              <div style={{ padding: "24px" }}>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1.5, color: "var(--gold)", marginBottom: 16, display: "flex", justifyContent: "space-between" }}>
                  <span>Familles de Disciples Rattachées ({church.bergeries?.length || 0})</span>
                </div>
                
                {(!church.bergeries || church.bergeries.length === 0) ? (
                  <div style={{ padding: "30px 0", textAlign: "center", color: "var(--muted)", fontSize: 13, border: "1px dashed rgba(212, 175, 55, 0.15)", borderRadius: 12, background: "rgba(0, 0, 0, 0.1)" }}>
                    Aucune famille de disciples n'est encore enregistrée pour cette église.
                  </div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 14 }}>
                    {church.bergeries.map((b: any) => (
                      <div key={b.id} className="glass glass-compact" style={{ background: "var(--surface)", display: "flex", justifyContent: "space-between", alignItems: "center", border: "1px solid rgba(212, 175, 55, 0.1)", borderRadius: "12px", transition: "all 0.25s ease" }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 14, color: "var(--cream-dim)" }}>{b.name}</div>
                          <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
                            Leader: {[b.creator_civility, b.creator_first_name, b.creator_last_name].filter(Boolean).join(" ") || "Non renseigné"}
                          </div>
                        </div>
                        <button className="btn-icon btn-icon-red" onClick={() => deleteBergerie(b.id)} title="Supprimer la bergerie">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ margin: "0 24px 24px", padding: "18px 20px", border: "1px solid var(--border)", borderRadius: 14, background: "var(--surface-soft)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 7 }}>
                    <Users size={17} style={{ color: "var(--gold)" }} />
                    <strong style={{ color: "var(--cream)", fontSize: 14 }}>Département Cellules de maison</strong>
                    <span className={`badge ${church.houseCellsManager ? "badge-green" : cellDepartmentStatusError ? "badge-sky" : "badge-gold"}`}>
                      {cellDepartmentStatusError ? "Statut indisponible" : church.houseCellsManager ? "Configuré" : "À configurer"}
                    </span>
                  </div>
                  <p style={{ margin: 0, color: "var(--muted)", fontSize: 12, lineHeight: 1.5 }}>
                    {cellDepartmentStatusError
                      ? "Le responsable du département n’a pas pu être chargé."
                      : church.houseCellsManager
                        ? `Responsable : ${church.houseCellsManager.display_name || church.houseCellsManager.email || "Compte Cellules"}. Ce département peut gérer plusieurs cellules dans ${church.name}.`
                        : `Aucun département Cellules n’est encore créé dans ${church.name}. Une seule configuration est autorisée par église.`}
                  </p>
                </div>
                <button className="btn btn-subtle btn-sm" onClick={() => router.push(`/dashboard/admin/cellules-access?churchId=${encodeURIComponent(church.id)}`)}>
                  <Users size={14} />{church.houseCellsManager ? "Voir la configuration" : "Créer le département"}
                </button>
              </div>
            </div>
          ))}
          
          {churches.length === 0 && (
            <div className="glass" style={{ padding: 60, textAlign: "center", color: "var(--muted)" }}>
              <Church size={48} style={{ margin: "0 auto 16px", color: "var(--gold)", opacity: 0.3 }} />
              <p style={{ fontSize: 18, color: "var(--cream)" }}>Aucune église configurée dans l'écosystème.</p>
              <button className="btn btn-primary" onClick={() => setIsAdding(true)} style={{ margin: "16px auto 0" }}>Déployer la première église</button>
            </div>
          )}
        </div>
      )}

      {activeTab === "approvals" && (
        <div className="fade-in">
          <div className="glass" style={{ padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border)", background: "linear-gradient(90deg, rgba(212, 175, 55, 0.03) 0%, transparent 100%)" }}>
              <h3 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>Demandes d'Approbation de Nouvelles Bergeries</h3>
            </div>
            {pendingBergeries.length === 0 ? (
              <div style={{ padding: 60, textAlign: "center", color: "var(--muted)", fontSize: 14 }}>
                <CheckCircle2 size={40} style={{ color: "var(--green)", opacity: 0.5, margin: "0 auto 16px" }} />
                <span>Aucune demande d'approbation en attente. Tout est en ordre !</span>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Famille</th>
                      <th>Église Rattachée</th>
                      <th>Demandeur / Fondateur</th>
                      <th>E-mail</th>
                      <th>Statut Demandeur</th>
                      <th style={{ textAlign: "right" }}>Décision administrative</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingBergeries.map((b) => (
                      <tr key={b.id}>
                        <td style={{ fontWeight: 700, color: "var(--cream)" }}>{b.name}</td>
                        <td style={{ color: "var(--gold-light)", fontWeight: 500 }}>{b.churches?.name}</td>
                        <td>
                          {b.creator_civility || b.creator_first_name || b.creator_last_name ? (
                            <div style={{ fontWeight: 600, color: "var(--cream-dim)" }}>
                              {[b.creator_civility, b.creator_first_name, b.creator_last_name].filter(Boolean).join(" ")}
                            </div>
                          ) : (
                            <span style={{ color: "var(--muted)", fontStyle: "italic" }}>Non renseigné</span>
                          )}
                        </td>
                        <td style={{ color: "var(--sky)" }}>
                          {b.creator_email || <span style={{ color: "var(--muted)", fontStyle: "italic" }}>—</span>}
                        </td>
                        <td>
                          <span className="badge badge-gold" style={{ textTransform: "capitalize" }}>{b.creator_role || "Berger"}</span>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                            <button className="btn btn-sm" style={{ background: "linear-gradient(135deg, #065F46 0%, #10B981 100%)", color: "#FFF", border: "1px solid rgba(16, 185, 129, 0.3)", boxShadow: "0 4px 12px rgba(16, 185, 129, 0.15)" }} onClick={() => approveBergerie(b.id)}>
                              <CheckCircle2 size={13} /> Activer
                            </button>
                            <button className="btn btn-subtle btn-sm" style={{ color: "var(--red)", borderColor: "rgba(239, 68, 68, 0.2)" }} onClick={() => deleteBergerie(b.id)}>
                              <XCircle size={13} /> Rejeter
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Invitation Modal */}
      {isInviting && (
        <div className="modal-overlay" onClick={() => setIsInviting(false)}>
          <div className="custom-modal fade-in" onClick={e => e.stopPropagation()} style={{ maxWidth: 500 }}>
            <div style={{ width: 56, height: 56, borderRadius: "50%", background: "var(--gold-glow)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--gold)", margin: "0 auto 20px", border: "1px solid rgba(212, 175, 55, 0.3)" }}>
              <LinkIcon size={26} />
            </div>
            <h3 style={{ fontSize: "clamp(18px, 3vw, 24px)", fontWeight: 700, marginBottom: 12 }}>Invitation Prête</h3>
            <p style={{ color: "var(--muted)", fontSize: "clamp(12px, 1.5vw, 14px)", marginBottom: 20 }}>Partagez ce lien avec le pasteur responsable.</p>
            
            <div style={{ background: "rgba(0,0,0,0.4)", padding: "12px 14px", borderRadius: 10, border: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 10, marginBottom: 20 }}>
              <input readOnly value={inviteLink} style={{ background: "none", border: "none", color: "var(--gold-light)", fontSize: 12, width: "100%", outline: "none", fontFamily: "monospace", overflow: "hidden", textOverflow: "ellipsis" }} />
              <button onClick={copyLink} style={{ background: "none", border: "none", color: copied ? "var(--green)" : "var(--gold)", cursor: "pointer", display: "flex", alignItems: "center", gap: 4, fontWeight: 700, fontSize: 12 }}>
                {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copié" : "Copier"}
              </button>
            </div>

            <button className="btn btn-primary" style={{ width: "100%", justifyContent: "center" }} onClick={() => setIsInviting(false)}>Terminer</button>
          </div>
        </div>
      )}

      {/* Add Church Modal */}
      {isAdding && (
        <div className="modal-overlay" onClick={() => setIsAdding(false)}>
          <div className="custom-modal fade-in" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
              <h3 style={{ fontSize: "clamp(16px, 2.5vw, 22px)", fontWeight: 700, margin: 0, color: "var(--gold-light)" }}>Déployer une Église</h3>
              <button onClick={() => setIsAdding(false)} style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", display: "flex", alignItems: "center" }}><X size={20} /></button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <div>
                <label className="form-label">Dénomination de l'Église *</label>
                <input className="input" placeholder="ex: ICC Charleroi" value={newChurch.name} onChange={e => setNewChurch({...newChurch, name: e.target.value})} />
              </div>
              <div className="form-grid-2">
                <div>
                  <label className="form-label">Ville</label>
                  <input className="input" placeholder="Charleroi" value={newChurch.city} onChange={e => setNewChurch({...newChurch, city: e.target.value})} />
                </div>
                <div>
                  <label className="form-label">Pays</label>
                  <input className="input" value={newChurch.country} onChange={e => setNewChurch({...newChurch, country: e.target.value})} />
                </div>
              </div>
              <div>
                <label className="form-label">Code Secret de Connexion *</label>
                <div style={{ position: "relative" }}>
                  <Key size={14} style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)", color: "var(--gold)" }} />
                  <input className="input" style={{ paddingLeft: 38 }} placeholder="CHA2026" value={newChurch.access_code} onChange={e => setNewChurch({...newChurch, access_code: e.target.value.toUpperCase()})} />
                </div>
                <p style={{ fontSize: 10, color: "var(--muted)", marginTop: 6, lineHeight: 1.4 }}>Ce code secret unique sera requis par les bergers et membres pour s'enregistrer sous cette église locale.</p>
              </div>

              <div style={{ borderTop: "1px solid rgba(212, 175, 55, 0.15)", paddingTop: 18, marginTop: 4 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--gold)", textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 12 }}>
                  Département de l'Intégration
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <div className="form-grid-2">
                    <div>
                      <label className="form-label">Prénom du Responsable</label>
                      <input className="input" placeholder="ex: Benjamin" value={newChurch.integration_first_name} onChange={e => setNewChurch({...newChurch, integration_first_name: e.target.value})} />
                    </div>
                    <div>
                      <label className="form-label">Nom du Responsable</label>
                      <input className="input" placeholder="ex: Minko" value={newChurch.integration_last_name} onChange={e => setNewChurch({...newChurch, integration_last_name: e.target.value})} />
                    </div>
                  </div>
                  <div>
                    <label className="form-label">E-mail du Responsable</label>
                    <input className="input" type="email" placeholder="integration.charleroi@poimen.org" value={newChurch.integration_email} onChange={e => setNewChurch({...newChurch, integration_email: e.target.value})} />
                  </div>
                  <div>
                    <label className="form-label">Code d'accès / Mot de passe</label>
                    <input className="input" type="text" placeholder="Entrez un code d'accès" value={newChurch.integration_access_code} onChange={e => setNewChurch({...newChurch, integration_access_code: e.target.value})} />
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
                <button className="btn btn-subtle" style={{ flex: 1 }} onClick={() => setIsAdding(false)}>Annuler</button>
                <button className="btn btn-primary" style={{ flex: 2, justifyContent: "center" }} onClick={addChurch}>Initialiser l'Église</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Church Modal */}
      {isEditing && editingChurch && (
        <div className="modal-overlay" onClick={() => { setIsEditing(false); setEditingChurch(null); }}>
          <div className="custom-modal fade-in" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
              <h3 style={{ fontSize: "clamp(16px, 2.5vw, 22px)", fontWeight: 700, margin: 0, color: "var(--gold-light)" }}>Modifier l'Église</h3>
              <button onClick={() => { setIsEditing(false); setEditingChurch(null); }} style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", display: "flex", alignItems: "center" }}><X size={20} /></button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <div>
                <label className="form-label">Dénomination de l'Église *</label>
                <input className="input" value={editingChurch.name} onChange={e => setEditingChurch({...editingChurch, name: e.target.value})} />
              </div>
              <div className="form-grid-2">
                <div>
                  <label className="form-label">Ville</label>
                  <input className="input" value={editingChurch.city} onChange={e => setEditingChurch({...editingChurch, city: e.target.value})} />
                </div>
                <div>
                  <label className="form-label">Pays</label>
                  <input className="input" value={editingChurch.country} onChange={e => setEditingChurch({...editingChurch, country: e.target.value})} />
                </div>
              </div>
              <div>
                <label className="form-label">Code Secret de Connexion *</label>
                <div style={{ position: "relative" }}>
                  <Key size={14} style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)", color: "var(--gold)" }} />
                  <input className="input" style={{ paddingLeft: 38 }} value={editingChurch.access_code} onChange={e => setEditingChurch({...editingChurch, access_code: e.target.value.toUpperCase()})} />
                </div>
              </div>

              <div style={{ borderTop: "1px solid rgba(212, 175, 55, 0.15)", paddingTop: 18, marginTop: 4 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--gold)", textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 12 }}>
                  Département de l'Intégration
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <div className="form-grid-2">
                    <div>
                      <label className="form-label">Prénom du Responsable</label>
                      <input className="input" placeholder="ex: Benjamin" value={editingChurch.integration_first_name} onChange={e => setEditingChurch({...editingChurch, integration_first_name: e.target.value})} />
                    </div>
                    <div>
                      <label className="form-label">Nom du Responsable</label>
                      <input className="input" placeholder="ex: Minko" value={editingChurch.integration_last_name} onChange={e => setEditingChurch({...editingChurch, integration_last_name: e.target.value})} />
                    </div>
                  </div>
                  <div>
                    <label className="form-label">E-mail du Responsable</label>
                    <input className="input" type="email" placeholder="integration.charleroi@poimen.org" value={editingChurch.integration_email} onChange={e => setEditingChurch({...editingChurch, integration_email: e.target.value})} />
                  </div>
                  <div>
                    <label className="form-label">Code d'accès / Mot de passe</label>
                    <input className="input" type="text" placeholder="Entrez un code d'accès" value={editingChurch.integration_access_code} onChange={e => setEditingChurch({...editingChurch, integration_access_code: e.target.value})} />
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
                <button className="btn btn-subtle" style={{ flex: 1 }} onClick={() => { setIsEditing(false); setEditingChurch(null); }}>Annuler</button>
                <button className="btn btn-primary" style={{ flex: 2, justifyContent: "center" }} onClick={updateChurch}>Enregistrer les modifications</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

