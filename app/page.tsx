"use client";

import PoimenLogo from "@/components/brand/PoimenLogo";
import PwaInstallButton from "@/components/PwaInstallButton";

import { useState, useEffect, useRef } from "react";
import { ArrowRight, ArrowUpRight, Church, Loader2, Lock, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase, clearLocalSession } from "@/lib/supabase";
import styles from "./Access.module.css";

type ChurchOption = {
  id: string;
  name: string;
  city?: string | null;
  country?: string | null;
  access_code?: string;
};

function normalizeSearch(value: string) {
  return value.trim().toLocaleLowerCase("fr").normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

export default function LandingPage() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [churches, setChurches] = useState<ChurchOption[]>([]);
  const [selectedChurch, setSelectedChurch] = useState<ChurchOption | null>(null);
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [validating, setValidating] = useState(false);
  const [directoryStatus, setDirectoryStatus] = useState<"loading" | "ready" | "error">("loading");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  async function fetchChurches() {
    setDirectoryStatus("loading");
    try {
      let { data, error: loadError } = await supabase.from("churches").select("*").order("name");
      if (loadError) {
        // A stale/expired Supabase JWT cookie in the browser can make PostgREST return 401
        // even on publicly readable tables. Clear the broken local session and retry once.
        console.warn("[LandingPage] Retrying churches load after clearing stale local session:", loadError.message);
        await clearLocalSession();
        const retry = await supabase.from("churches").select("*").order("name");
        data = retry.data;
        loadError = retry.error;
      }
      if (loadError) throw loadError;
      setChurches(data ?? []);
      setDirectoryStatus("ready");
    } catch (err) {
      console.error("[LandingPage] Failed to load churches:", err);
      setDirectoryStatus("error");
    }
  }

  useEffect(() => {
    if (localStorage.getItem("poimen_logging_out") === "true") {
      localStorage.removeItem("selected_family");
      localStorage.removeItem("poimen_user_info");
      localStorage.removeItem("poimen_active_context");
      localStorage.removeItem("poimen_user");
      localStorage.removeItem("is_super_admin");
      localStorage.removeItem("poimen_space_exited");
      localStorage.removeItem("poimen_logging_out");
      window.dispatchEvent(new Event("storage"));
    }
    const timer = window.setTimeout(() => void fetchChurches(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!selectedChurch || !dialog || dialog.open) return;
    dialog.showModal();
    emailRef.current?.focus();
  }, [selectedChurch]);

  const query = normalizeSearch(search);
  const filteredChurches = churches.filter(church =>
    [church.name, church.city, church.country].some(value => normalizeSearch(value ?? "").includes(query)),
  );

  const handleValidateCode = async () => {
    if (!selectedChurch || validating) return;
    if (!email.trim()) {
      setError("L'adresse e-mail est obligatoire.");
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setError("Veuillez saisir une adresse e-mail valide.");
      return;
    }

    setValidating(true);
    setError("");

    try {
      const { data: isValid, error: rpcErr } = await supabase.rpc("verify_church_code", {
        p_church_id: selectedChurch.id,
        p_code: code
      });

      if (rpcErr) {
        // Safe fallback if patch_v3.5 has not been applied to Supabase SQL editor yet
        if (rpcErr.code === "PGRST202" || rpcErr.message?.includes("verify_church_code")) {
          console.warn("verify_church_code RPC not found. Falling back to client-side verification. Please apply patch_v3.5 SQL.");
          if (code === selectedChurch.access_code) {
            localStorage.setItem("selected_church", JSON.stringify(selectedChurch));
            localStorage.setItem("church_connected_email", email.toLowerCase().trim());
            // Clear any active space or family from previous sessions to prevent conflicts
            localStorage.removeItem("selected_family");
            localStorage.removeItem("poimen_user_info");
            localStorage.removeItem("poimen_active_context");
            localStorage.removeItem("is_super_admin");
            localStorage.removeItem("poimen_space_exited");
            window.dispatchEvent(new Event("storage"));
            router.push("/dashboard");
          } else {
            setError("Code d'accès invalide. Veuillez réessayer.");
            setValidating(false);
          }
          return;
        }
        throw rpcErr;
      }

      if (isValid) {
        localStorage.setItem("selected_church", JSON.stringify(selectedChurch));
        localStorage.setItem("church_connected_email", email.toLowerCase().trim());
        // Clear active family/user info from previous sessions
        localStorage.removeItem("selected_family");
        localStorage.removeItem("poimen_user_info");
        localStorage.removeItem("poimen_active_context");
        localStorage.removeItem("is_super_admin");
        localStorage.removeItem("poimen_space_exited");
        window.dispatchEvent(new Event("storage"));
        router.push("/dashboard");
      } else {
        setError("Code d'accès invalide. Veuillez réessayer.");
        setValidating(false);
      }
    } catch (err: unknown) {
      console.error("Code verification error:", err);
      setError("Erreur de validation. Veuillez réessayer.");
      setValidating(false);
    }
  };

  return (
    <main className={styles.page}>
      <PwaInstallButton className="pwa-top-left-btn" tooltipAlign="left" />

      <div className={styles.shell}>
        <header className={styles.masthead}>
          <PoimenLogo size="lg" />
        </header>

        <div className={styles.layout}>
          <section className={styles.intro} aria-labelledby="welcome-title">
            <div className={styles.introCopy}>
              <h1 id="welcome-title">Prendre soin.<br />Avancer ensemble.</h1>
              <p>La plateforme des Familles de Disciples pour les églises ICC.</p>
            </div>
            <div className={styles.arches} aria-hidden="true"><span /><span /><span /></div>
          </section>

          <section className={styles.directory} aria-labelledby="directory-title">
            <h2 id="directory-title">Trouvez votre église</h2>
            <p className={styles.hint}>Choisissez votre église locale pour accéder à son espace.</p>

            <div className={styles.search}>
              <Search size={20} aria-hidden="true" />
              <input
                type="search"
                aria-label="Nom de l’église ou ville"
                placeholder="Nom de l’église ou ville"
                value={search}
                onChange={event => setSearch(event.target.value)}
                autoComplete="off"
              />
              {search && (
                <button type="button" aria-label="Effacer la recherche" onClick={() => setSearch("")}>
                  <X size={18} />
                </button>
              )}
            </div>

            {directoryStatus === "loading" && <p className={styles.empty} role="status">Chargement des églises…</p>}
            {directoryStatus === "error" && (
              <div className={styles.empty}>
                <p role="alert">Impossible de charger les églises.</p>
                <button type="button" className={styles.textButton} onClick={() => void fetchChurches()}>
                  Réessayer
                </button>
              </div>
            )}
            {directoryStatus === "ready" && filteredChurches.length === 0 && (
              <p className={styles.empty} role="status">
                {query ? "Aucune église trouvée. Essayez un autre nom ou une autre ville." : "Aucune église disponible pour le moment."}
              </p>
            )}
            {directoryStatus === "ready" && filteredChurches.length > 0 && (
              <ul className={styles.churchList}>
                {filteredChurches.map(church => (
                  <li key={church.id}>
                    <button className={styles.churchRow} type="button" onClick={() => setSelectedChurch(church)}>
                      <span className={styles.rowIcon}><Church size={20} aria-hidden="true" /></span>
                      <span className={styles.rowText}>
                        <strong>{church.name}</strong>
                        <small>{[church.city, church.country].filter(Boolean).join(", ")}</small>
                      </span>
                      <ArrowUpRight className={styles.rowArrow} size={19} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <footer className={styles.footer}>
              <Link href="/login/admin">Administration centrale <ArrowUpRight size={14} aria-hidden="true" /></Link>
            </footer>
          </section>
        </div>
      </div>

      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-labelledby="access-title"
        aria-describedby="access-description"
        onClose={() => {
          setSelectedChurch(null);
          setCode("");
          setError("");
        }}
        onCancel={event => {
          if (validating) event.preventDefault();
        }}
      >
        {selectedChurch && (
          <>
            <button type="button" className={styles.close} aria-label="Fermer" disabled={validating} onClick={() => dialogRef.current?.close()}>
              <X size={20} />
            </button>
            <span className={styles.rowIcon}><Lock size={19} aria-hidden="true" /></span>
            <h2 id="access-title">{selectedChurch.name}</h2>
            <p id="access-description" className={styles.hint}>Saisissez votre adresse e-mail et le code d’accès de votre église.</p>

            <form className={styles.form} onSubmit={event => { event.preventDefault(); void handleValidateCode(); }} aria-busy={validating}>
              <div>
                <label htmlFor="church-email">Adresse e-mail</label>
                <input ref={emailRef} id="church-email" type="email" autoComplete="email" value={email} onChange={event => { setEmail(event.target.value); setError(""); }} required />
              </div>
              <div>
                <label htmlFor="church-code">Code de l’église</label>
                <input id="church-code" type="text" autoCapitalize="characters" autoComplete="off" spellCheck={false} value={code} onChange={event => { setCode(event.target.value.toUpperCase()); setError(""); }} required />
              </div>
              {error && <p className={styles.error} role="alert">{error}</p>}
              <button type="submit" className={styles.submit} disabled={validating || !code || !email}>
                {validating ? "Vérification en cours…" : "Vérifier et entrer"}
                {validating ? <Loader2 className={styles.spinner} size={18} aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />}
              </button>
            </form>
          </>
        )}
      </dialog>
    </main>
  );
}
