"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { UserContextRecord } from "@/lib/auth-contexts";
import { contextToUserInfo } from "@/lib/auth-contexts";
import { cellulesAuthEmail } from "@/lib/cellules-login";
import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, KeyRound, LoaderCircle, ShieldCheck, Users } from "lucide-react";
import styles from "./CellulesLogin.module.css";

type CellContext = UserContextRecord & { churchName?: string };

export default function CellulesLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [contexts, setContexts] = useState<CellContext[]>([]);
  const [requestedChurchId, setRequestedChurchId] = useState("");

  useEffect(() => {
    setRequestedChurchId(new URLSearchParams(window.location.search).get("churchId") || "");
  }, []);

  const enterCellules = async (context: CellContext) => {
    localStorage.setItem("poimen_active_context", JSON.stringify(context));
    localStorage.setItem("poimen_user_info", JSON.stringify(contextToUserInfo(context)));
    localStorage.removeItem("poimen_space_exited");
    localStorage.removeItem("is_super_admin");
    localStorage.removeItem("selected_family");
    const { data: church } = context.church_id
      ? await supabase.from("churches").select("*").eq("id", context.church_id).maybeSingle()
      : { data: null };
    if (church) localStorage.setItem("selected_church", JSON.stringify(church));
    else if (context.church_id) localStorage.setItem("selected_church", JSON.stringify({ id: context.church_id, name: context.churchName || "Église" }));
    router.replace("/dashboard/cellules");
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    setContexts([]);
    try {
      await supabase.auth.signOut({ scope: "local" });
      const loginEmail = cellulesAuthEmail(email);
      const { data: authData, error: signInError } = await supabase.auth.signInWithPassword({ email: loginEmail, password });
      if (signInError || !authData.user) throw new Error("Email ou mot de passe Cellules incorrect.");

      const { data: records, error: contextError } = await supabase.from("user_contexts")
        .select("*").eq("user_id", authData.user.id).eq("context_type", "cellules").eq("active", true);
      if (contextError) throw new Error("Impossible de vérifier les accès Cellules de ce compte.");
      if (!records?.length) {
        await supabase.auth.signOut({ scope: "local" });
        throw new Error("Aucun accès Cellules actif n’est associé à ce compte.");
      }

      const churchIds = [...new Set(records.map(record => record.church_id).filter(Boolean))] as string[];
      const { data: churches } = churchIds.length
        ? await supabase.from("churches").select("id,name").in("id", churchIds)
        : { data: [] };
      const churchNames = new Map((churches || []).map(church => [church.id, church.name]));
      // A person may hold several Cellules roles in the same church (for example,
      // responsable and pilot). Present one church choice and prefer the
      // responsible context; server-side permissions still combine all staff roles.
      const contextsByChurch = new Map<string, CellContext>();
      for (const record of records) {
        const key = record.church_id || record.id;
        const current = contextsByChurch.get(key);
        if (!current || (record.role === "responsable_cellules" && current.role !== "responsable_cellules")) {
          contextsByChurch.set(key, {
            ...record,
            churchName: churchNames.get(record.church_id) || "Cellules de maison",
          } as CellContext);
        }
      }
      const availableContexts = [...contextsByChurch.values()];
      const churchIdFromUrl = new URLSearchParams(window.location.search).get("churchId");
      if (churchIdFromUrl) {
        const churchContext = contextsByChurch.get(churchIdFromUrl);
        if (!churchContext) {
          await supabase.auth.signOut({ scope: "local" });
          let selectedChurchName = churchNames.get(churchIdFromUrl);
          if (!selectedChurchName) {
            try {
              const selectedChurch = JSON.parse(localStorage.getItem("selected_church") || "null");
              if (selectedChurch?.id === churchIdFromUrl) selectedChurchName = selectedChurch.name;
            } catch {}
          }
          throw new Error(selectedChurchName
            ? `Aucun accès Cellules actif n’est associé à ${selectedChurchName}.`
            : "Aucun accès Cellules actif n’est associé à cette église.");
        }
        await enterCellules(churchContext);
        return;
      }
      if (availableContexts.length === 1) {
        await enterCellules(availableContexts[0]);
        return;
      }
      setContexts(availableContexts);
      setLoading(false);
    } catch (cause: any) {
      setError(cause?.message || "Connexion impossible. Réessayez.");
      setLoading(false);
    }
  };

  return <main className={styles.page}>
    <section className={styles.card} data-poimen-reveal="">
      <Link className={styles.backLink} href={requestedChurchId ? "/dashboard" : "/login"}><ArrowLeft size={15} />{requestedChurchId ? "Retour aux espaces" : "Connexion Poimén"}</Link>
      <div className={styles.mark}><ShieldCheck size={23} /></div>
      <span className={styles.kicker}>ESPACE INDÉPENDANT</span>
      <h1>Cellules de maison</h1>
      {contexts.length ? <div className={styles.contextList}><p>Choisissez l’église à ouvrir.</p>{contexts.map(context => <button key={context.id} type="button" onClick={() => void enterCellules(context)}><Users size={17} /><span><strong>{context.churchName}</strong><small>{context.role === "responsable_cellules" ? "Responsable" : "Pilote / copilote"}</small></span></button>)}</div> : <>
        <p className={styles.intro}>Connectez-vous avec votre email de contact et votre mot de passe Cellules. Ce mot de passe est indépendant de vos autres espaces Poimén.</p>
        <form className={styles.form} onSubmit={event => void submit(event)}>
          <label>Email de contact<input type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} required /></label>
          <label>Mot de passe Cellules<input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required /></label>
          {error && <p className={styles.error}>{error}</p>}
          <button className={styles.primaryButton} type="submit" disabled={loading}>{loading ? <LoaderCircle className={styles.spin} size={17} /> : <KeyRound size={17} />}{loading ? "Connexion…" : "Se connecter aux Cellules"}</button>
        </form>
      </>}
      <p className={styles.help}>Mot de passe oublié ? Demandez au responsable des Cellules de vous aider à rétablir votre accès.</p>
    </section>
  </main>;
}
