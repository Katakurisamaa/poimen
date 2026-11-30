"use client";

import { useEffect, useState } from "react";
import { Check, LoaderCircle, ShieldCheck, Users } from "lucide-react";
import { createHouseCellStaffAccount, listHouseCellAdminOptions } from "@/app/actions/cellules";
import { useFeedback } from "@/components/experience/FeedbackProvider";
import CustomSelect from "@/components/ui/CustomSelect";
import styles from "./CellulesAccess.module.css";

type Church = { id: string; name: string; city?: string; houseCellsManager?: { display_name?: string; email?: string } | null };

export default function HouseCellAccessPage() {
  const { notify } = useFeedback();
  const [churches, setChurches] = useState<Church[]>([]);
  const [churchId, setChurchId] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const churchFromUrl = new URLSearchParams(window.location.search).get("churchId") || undefined;
    void loadOptions(churchFromUrl);
  }, []);

  const loadOptions = async (preferredChurchId?: string) => {
    setLoading(true);
    const result = await listHouseCellAdminOptions();
    if (!result.success) {
      notify(result.error || "Impossible de charger les églises.");
      setLoading(false);
      return;
    }
    setChurches(result.churches as Church[]);
    if (preferredChurchId && (result.churches as Church[]).some(church => church.id === preferredChurchId)) {
      setChurchId(preferredChurchId);
      setLoading(false);
      return;
    }
    const firstAvailable = (result.churches as Church[]).find(church => !church.houseCellsManager);
    if (firstAvailable) setChurchId(current => current || firstAvailable.id);
    setLoading(false);
  };

  const createManager = async () => {
    if (!churchId || !firstName.trim() || !lastName.trim() || !email.trim() || !password) {
      notify("Renseignez l’église, le prénom, le nom, l’email et le mot de passe.");
      return;
    }
    setSaving(true);
    const result = await createHouseCellStaffAccount(churchId, null, "responsable", { firstName, lastName, email, password });
    setSaving(false);
    if (!result.success) {
      notify(result.error || "Création impossible.");
      if (result.error?.includes("département Cellules")) {
        await loadOptions(churchId);
        setChurchId(churchId);
      }
      return;
    }
    notify(result.createdAuthUser || result.recoveredAuthUser
      ? `Compte Cellules créé pour ${result.email}. Communiquez le mot de passe initial par un canal privé. Connexion : /cellules/connexion.`
      : `Un compte Cellules existe déjà pour ${result.email}. Son mot de passe Cellules est conservé; les autres espaces ont leurs propres accès.`);
    setFirstName("");
    setLastName("");
    setEmail("");
    setPassword("");
    await loadOptions(churchId);
    setChurchId(churchId);
  };

  const selectedChurch = churches.find(church => church.id === churchId);
  const departmentAlreadyExists = !!selectedChurch?.houseCellsManager;

  return <main className={styles.page}>
    <div className={styles.heading}>
      <div className={styles.mark}><ShieldCheck size={22} /></div>
      <div><span className={styles.kicker}>ADMINISTRATION CENTRALE</span><h1>Département Cellules de maison</h1><p>Chaque église peut avoir un seul département Cellules. Celui-ci regroupe ses cellules locales et son responsable.</p></div>
    </div>

    <section className={styles.card}>
      <div className={styles.cardHeading}><div><span className={styles.kicker}>{departmentAlreadyExists ? "DÉPARTEMENT EXISTANT" : "NOUVEAU DÉPARTEMENT"}</span><h2>{departmentAlreadyExists ? "Responsable déjà désigné" : "Créer le responsable"}</h2></div><Users size={21} /></div>
      <div className={styles.formGrid}>
        <div className={styles.churchField}>Église<CustomSelect ariaLabel="Église" value={churchId} disabled={loading} searchable={churches.length > 6} placeholder="Sélectionner une église" options={churches.map(church => ({ value: church.id, label: church.name, sublabel: church.city, badge: church.houseCellsManager ? "Département créé" : undefined }))} onChange={setChurchId} /></div>
        {!departmentAlreadyExists && <>
        <label>Prénom<input value={firstName} onChange={event => setFirstName(event.target.value)} autoComplete="given-name" /></label>
        <label>Nom<input value={lastName} onChange={event => setLastName(event.target.value)} autoComplete="family-name" /></label>
        <label>Adresse email<input type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" /></label>
        <label>Mot de passe initial<input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="new-password" /></label>
        </>}
      </div>
      {departmentAlreadyExists ? <div className={styles.actions}><p>Le département de <strong>{selectedChurch?.name}</strong> existe déjà avec son responsable{selectedChurch?.houseCellsManager?.display_name ? `, ${selectedChurch.houseCellsManager.display_name}` : ""}{selectedChurch?.houseCellsManager?.email ? ` (${selectedChurch.houseCellsManager.email})` : ""}. Il pourra créer plusieurs cellules locales depuis son espace.<br /><span>Cette église ne peut pas recevoir un second département Cellules.</span></p></div> : <div className={styles.actions}><p>{selectedChurch ? `Le responsable aura une vue sur toutes les cellules de ${selectedChurch.name}.` : "Les Cellules de maison disposent de leurs propres identifiants, séparés de Familles de disciples et Intégration."}<br /><span>Le mot de passe initial ne s’applique qu’à la connexion Cellules. Transmettez-le par un canal privé.</span></p><button type="button" onClick={() => void createManager()} disabled={!churchId || !firstName.trim() || !lastName.trim() || !email.trim() || !password || saving || loading}>{saving ? <LoaderCircle className={styles.spin} size={17} /> : <Check size={17} />}{saving ? "Création…" : "Créer le responsable"}</button></div>}
    </section>
    <p className={styles.note}>Le département Cellules est rattaché à l’église sélectionnée, comme Intégration. Il peut contenir plusieurs cellules, mais il n’existe qu’une fois par église. La connexion utilise un mot de passe propre à l’espace Cellules; un nouveau compte demande au moins 12 caractères. Connexion responsable/pilote : <strong>/cellules/connexion</strong>.</p>
  </main>;
}
