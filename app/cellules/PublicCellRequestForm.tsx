"use client";

import { useState } from "react";
import { CheckCircle2, LoaderCircle, Send } from "lucide-react";
import { createHouseCellRequest } from "@/app/actions/cellules";
import styles from "./PublicCellules.module.css";

export default function PublicCellRequestForm({ publicCode, cellName, source }: { publicCode: string; cellName: string; source: "cell_qr" | "general_qr" }) {
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "", phone: "", message: "", consent: false, website: "" });
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const result = await createHouseCellRequest({ ...form, publicCode, source });
      if (!result.success) { setError(result.error || "La demande n’a pas pu être envoyée."); return; }
      setSent(true);
    } catch {
      setError("La demande n’a pas pu être envoyée. Réessayez dans quelques instants.");
    } finally {
      setSubmitting(false);
    }
  };
  if (sent) return <div className={styles.success}><CheckCircle2 size={31} /><h2>Demande envoyée</h2><p>Le pilote de « {cellName} » a été prévenu. Il pourra vous contacter pour échanger et confirmer votre intégration.</p></div>;
  return <form className={styles.form} onSubmit={submit}>
    <div className={styles.formHeading}><span className={styles.kicker}>Votre demande</span><h2>Comment vous recontacter ?</h2><p>Le pilote vous répondra pour vous présenter la cellule et confirmer votre venue.</p></div>
    <div className={styles.formGrid}><label>Prénom *<input required maxLength={80} autoComplete="given-name" value={form.firstName} onChange={event => setForm({ ...form, firstName: event.target.value })} /></label><label>Nom *<input required maxLength={100} autoComplete="family-name" value={form.lastName} onChange={event => setForm({ ...form, lastName: event.target.value })} /></label><label>Email<input type="email" maxLength={254} autoComplete="email" value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} /></label><label>Téléphone<input type="tel" maxLength={50} autoComplete="tel" value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })} /></label><label className={styles.wide}>Un mot pour le pilote<textarea rows={3} maxLength={1200} value={form.message} onChange={event => setForm({ ...form, message: event.target.value })} placeholder="Vos questions ou vos disponibilités (facultatif)" /></label></div>
    <label className={styles.consent}><input type="checkbox" checked={form.consent} onChange={event => setForm({ ...form, consent: event.target.checked })} /><span>J’accepte que le pilote et le responsable des cellules de cette église reçoivent mes coordonnées pour répondre à ma demande. *</span></label>
    <label className={styles.honeypot} aria-hidden="true">Site web<input tabIndex={-1} autoComplete="off" value={form.website} onChange={event => setForm({ ...form, website: event.target.value })} /></label>
    {error && <p className={styles.error}>{error}</p>}
    <button className={styles.submit} type="submit" disabled={submitting || !form.consent || (!form.email.trim() && !form.phone.trim())}>{submitting ? <LoaderCircle className={styles.spin} size={17} /> : <Send size={16} />}{submitting ? "Envoi…" : "Envoyer ma demande"}</button>
    <p className={styles.formPrivacy}>Vos coordonnées seront conservées par l’équipe autorisée de la cellule pour assurer le suivi de cette demande.</p>
  </form>;
}
