"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { CheckCircle2, KeyRound, LoaderCircle, ShieldCheck } from "lucide-react";
import { supabase } from "@/lib/supabase";
import PoimenLoader from "@/components/brand/PoimenLoader";
import styles from "./Activation.module.css";

export default function ActivateHouseCellAccountPage() {
  const started = useRef(false);
  const [checking, setChecking] = useState(true);
  const [hasInviteSession, setHasInviteSession] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [activated, setActivated] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    void (async () => {
      try {
        const url = new URL(window.location.href);
        const tokenHash = url.searchParams.get("token_hash");
        const tokenType = url.searchParams.get("type");

        if (tokenHash && (tokenType === "invite" || !tokenType)) {
          const { data, error: verifyError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "invite" });
          if (verifyError) setError("Ce lien d’invitation est invalide ou a expiré. Demandez une nouvelle invitation au responsable des Cellules de maison.");
          else setHasInviteSession(!!data.session);
          setChecking(false);
          return;
        }

        let { data, error: sessionError } = await supabase.auth.getSession();
        const code = url.searchParams.get("code");
        if (!data.session && code) {
          const exchanged = await supabase.auth.exchangeCodeForSession(code);
          data = exchanged.data;
          sessionError = exchanged.error;
        }
        setHasInviteSession(!!data.session);
        if (sessionError && !data.session) setError("La session d’invitation n’a pas pu être ouverte. Demandez une nouvelle invitation au responsable.");
      } catch {
        setError("La vérification de l’invitation a échoué. Demandez une nouvelle invitation au responsable.");
      } finally {
        setChecking(false);
      }
    })();
  }, []);

  const activate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (password.length < 8) { setError("Choisissez un mot de passe d’au moins 8 caractères."); return; }
    if (password !== confirmation) { setError("Les deux mots de passe ne correspondent pas."); return; }
    setSaving(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) {
      setSaving(false);
      setError("Le mot de passe n’a pas pu être enregistré. Vérifiez que le lien d’invitation est toujours valide.");
      return;
    }
    await supabase.auth.signOut({ scope: "local" });
    setSaving(false);
    setActivated(true);
  };

  return <main className={styles.page}>
    <section className={styles.card}>
      <div className={styles.brand}><span className={styles.mark}><ShieldCheck size={23} /></span><span>POIMÉN · CELLULES DE MAISON</span></div>
      {checking ? <div className={styles.state}><PoimenLoader size="md" label="Vérification de votre invitation…" /></div> : activated ? <div className={styles.state}><CheckCircle2 className={styles.successIcon} size={36} /><h1>Accès activé</h1><p>Votre mot de passe est enregistré. Vous pouvez maintenant vous connecter à votre espace Cellules de maison.</p><Link className={styles.primaryButton} href="/login">Aller à la connexion</Link></div> : !hasInviteSession ? <div className={styles.state}><KeyRound className={styles.errorIcon} size={32} /><h1>Invitation indisponible</h1><p>{error || "Ouvrez le lien reçu par email ou demandez une nouvelle invitation au responsable des Cellules de maison."}</p><Link className={styles.primaryButton} href="/login">Retour à la connexion</Link></div> : <>
        <div className={styles.intro}><span className={styles.kicker}>BIENVENUE</span><h1>Activez votre accès</h1><p>Choisissez un mot de passe pour rejoindre votre espace Cellules de maison.</p></div>
        <form className={styles.form} onSubmit={event => void activate(event)}>
          <label>Nouveau mot de passe<input type="password" autoComplete="new-password" minLength={8} value={password} onChange={event => setPassword(event.target.value)} required /></label>
          <label>Confirmer le mot de passe<input type="password" autoComplete="new-password" minLength={8} value={confirmation} onChange={event => setConfirmation(event.target.value)} required /></label>
          {error && <p className={styles.error}>{error}</p>}
          <button className={styles.primaryButton} type="submit" disabled={saving}>{saving ? <LoaderCircle className={styles.spin} size={17} /> : <KeyRound size={17} />}{saving ? "Activation…" : "Activer mon accès"}</button>
        </form>
      </>}
    </section>
  </main>;
}
