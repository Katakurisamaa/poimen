"use client";

import PoimenLogo from "@/components/brand/PoimenLogo";

import { useState } from "react";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import Link from "next/link";
import { SUPER_ADMIN_EMAIL } from "@/lib/auth-contexts";
import styles from "../../Access.module.css";

export default function AdminLoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const cleanEmail = email.toLowerCase().trim();
      const { data, error: authErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password: password,
      });

      if (authErr) {
        throw authErr;
      }

      // Check if user is Super Admin in Profiles table
      const { data: profile, error: profErr } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", data.user.id)
        .maybeSingle();

      if (profErr || !profile || (profile.role !== "super_admin" && cleanEmail !== SUPER_ADMIN_EMAIL)) {
        await supabase.auth.signOut();
        throw new Error("Accès refusé. Cette console est réservée aux Super Administrateurs.");
      }

      localStorage.setItem("is_super_admin", "true");
      localStorage.setItem("poimen_active_context", JSON.stringify({
        user_id: profile.id,
        email: cleanEmail,
        context_type: "super_admin",
        role: "super_admin",
        church_id: null,
        bergerie_id: null,
        display_name: profile.display_name
      }));
      localStorage.setItem("poimen_user_info", JSON.stringify({
        id: profile.id,
        email: cleanEmail,
        role: "super_admin",
        firstName: profile.display_name?.split(' ')[0] || "Super",
        lastName: profile.display_name?.split(' ').slice(1).join(' ') || "Admin",
      }));

      window.location.href = "/dashboard/admin";
    } catch (err: any) {
      setError(err.message || "Identifiants incorrects. Accès réservé au Super Admin.");
      setLoading(false);
    }
  };

  return (
    <main className={styles.authPage}>
      <div className={styles.authShell} data-poimen-reveal="">
        <div className={styles.authBrand}><PoimenLogo size="lg" /></div>
        <section className={styles.authPanel} aria-labelledby="admin-title">
          <h1 id="admin-title" className={styles.authHeading}>Administration centrale</h1>
          <p className={styles.hint}>Connectez-vous avec votre compte administrateur.</p>
          {error && <p className={styles.authError} role="alert">{error}</p>}

          <form onSubmit={submit} className={styles.form} aria-busy={loading}>
            <div>
              <label htmlFor="admin-email">Adresse e-mail</label>
              <input id="admin-email" type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} required />
            </div>
            <div>
              <label htmlFor="admin-password">Mot de passe</label>
              <div className={styles.password}>
                <input id="admin-password" type={show ? "text" : "password"} autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required />
                <button type="button" className={styles.close} aria-label={show ? "Masquer le mot de passe" : "Afficher le mot de passe"} aria-pressed={show} onClick={() => setShow(!show)}>
                  {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
            <button type="submit" className={styles.submit} disabled={loading}>
              {loading ? "Connexion en cours…" : "Se connecter"}
              {loading ? <Loader2 className={styles.spinner} size={18} aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />}
            </button>
          </form>
        </section>

        <Link className={styles.authBack} href="/"><ArrowLeft size={16} aria-hidden="true" /> Retour à l’accueil</Link>
      </div>
    </main>
  );
}
