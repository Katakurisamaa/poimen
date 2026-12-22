"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { checkInterval, fetchLatestVersion, installedVersion, isCallPage, isPostponed } from "@/lib/pwa-updates";
import styles from "./PwaRegister.module.css";

async function clearPoimenAssetCaches() {
  if (typeof caches === "undefined") return;
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => /^poimen-v\d+$/.test(key) || key === "poimen-brand")
        .map((key) => caches.delete(key))
    );
  } catch {
    // Ignore storage errors (e.g. private browsing restrictions).
  }
}

function isEditableInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    if (target.type === "search" || target.type === "hidden" || target.getAttribute("role") === "searchbox") {
      return false;
    }
    return Boolean(target.closest("form"));
  }
  return false;
}

function useServiceWorker() {
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      if (process.env.NODE_ENV === "development") {
        void (async () => {
          const registrations = await navigator.serviceWorker.getRegistrations();
          await Promise.all(registrations
            .filter((reg) => [reg.active, reg.waiting, reg.installing].some(
              (worker) => worker?.scriptURL === new URL("/sw.js", window.location.origin).href
            ))
            .map((reg) => reg.unregister()));
          await clearPoimenAssetCaches();
        })().catch((err) => console.warn("[PWA] Nettoyage du cache de développement impossible:", err));
        return;
      }
      // Enregistrement différé après le chargement complet pour ne pas bloquer le rendu
      const register = () => {
        navigator.serviceWorker
          .register("/sw.js", { scope: "/", updateViaCache: "none" })
          .then((reg) => {
            registrationRef.current = reg;
            return reg.update();
          })
          .catch((err) => {
            console.warn("[PWA] Échec de l'enregistrement du Service Worker:", err);
          });
      };
      const onVisibilityChange = () => {
        if (document.visibilityState === "visible") {
          void registrationRef.current?.update().catch(() => {});
        }
      };
      document.addEventListener("visibilitychange", onVisibilityChange);

      if (document.readyState === "complete") {
        register();
        return () => document.removeEventListener("visibilitychange", onVisibilityChange);
      } else {
        window.addEventListener("load", register);
        return () => {
          window.removeEventListener("load", register);
          document.removeEventListener("visibilitychange", onVisibilityChange);
        };
      }
    }
  }, []);

  return registrationRef;
}

type UpdateState = {
  available: boolean;
  checking: boolean;
  error: boolean;
  checked: boolean;
  check: () => void;
  apply: () => void;
};

const Updates = createContext<UpdateState | null>(null);

export function PwaUpdateSettings() {
  const update = useContext(Updates);
  if (!update) return null;
  const message = update.checking ? "Vérification en cours…"
    : update.error ? "Vérification impossible. Vérifiez votre connexion et réessayez."
    : update.available ? "Une mise à jour est disponible."
    : update.checked ? "Poimén est à jour." : "";

  return (
    <section className="profile-card" aria-labelledby="poimen-update-title">
      <div className="profile-card-header">
        <span className="profile-card-icon-wrap"><RefreshCw size={18} aria-hidden="true" /></span>
        <div>
          <h3 id="poimen-update-title" className="profile-card-title">Mises à jour de Poimén</h3>
          <p className="profile-card-desc">Version installée · {installedVersion}</p>
        </div>
      </div>
      <div className={styles.controls}>
        <button type="button" className="btn btn-outline btn-sm" disabled={update.checking} onClick={update.check}>
          Vérifier les mises à jour
        </button>
        {update.available && (
          <button type="button" className="btn btn-primary btn-sm" disabled={update.checking} onClick={update.apply}>
            Mettre à jour maintenant
          </button>
        )}
        <span role="status">{message}</span>
      </div>
    </section>
  );
}

export default function PwaRegister({ children }: { children: ReactNode }) {
  const swRegistrationRef = useServiceWorker();
  const pathname = usePathname();
  const [latest, setLatest] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState(false);
  const [showNotice, setShowNotice] = useState(false);
  const deferred = useRef<{ version: string; at: number } | null>(null);
  const pending = useRef<AbortController | null>(null);
  const lastCheck = useRef(0);
  const hasUnsavedFormEdits = useRef(false);

  useEffect(() => {
    hasUnsavedFormEdits.current = false;
  }, [pathname]);

  useEffect(() => {
    const onInput = (event: Event) => {
      if (isEditableInputTarget(event.target)) {
        hasUnsavedFormEdits.current = true;
      }
    };
    const onSubmit = () => {
      hasUnsavedFormEdits.current = false;
    };
    document.addEventListener("input", onInput, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, []);

  const check = useCallback(async (mode: "auto" | "manual" | "apply") => {
    const automatic = mode === "auto";
    if (automatic && (document.hidden || pending.current || Date.now() - lastCheck.current < 10_000)) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    lastCheck.current = Date.now();
    if (!automatic) setChecking(true);
    try {
      const version = await fetchLatestVersion(controller.signal);
      if (pending.current !== controller) return;
      const available = version !== installedVersion;
      setLatest(version);
      setError(false);
      if (!automatic) deferred.current = null;
      setShowNotice(available && !isPostponed(version, deferred.current));

      // Only a deliberate click can reload the current URL. Never reload on
      // controllerchange, a timer, or a return from the background.
      if (mode === "apply" && available && !document.hidden &&
          !isCallPage(window.location.pathname) && !document.querySelector('[aria-modal="true"], dialog[open]')) {
        if (!hasUnsavedFormEdits.current || window.confirm("La page va se recharger. Avez-vous enregistré vos modifications ?")) {
          if ("serviceWorker" in navigator) {
            try {
              const reg = swRegistrationRef.current || await navigator.serviceWorker.getRegistration();
              await reg?.update();
            } catch {
              // Proceed with reload even if SW update check fails.
            }
          }
          await clearPoimenAssetCaches();
          window.location.reload();
        }
      }
    } catch {
      if (pending.current === controller) {
        setError(true);
        lastCheck.current = 0;
      }
    } finally {
      window.clearTimeout(timeout);
      if (pending.current === controller) {
        pending.current = null;
        setChecking(false);
      }
    }
  }, [swRegistrationRef]);

  useEffect(() => {
    const onResume = () => { void check("auto"); };
    const timer = window.setInterval(onResume, checkInterval);
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("pageshow", onResume);
    window.addEventListener("online", onResume);
    onResume();
    return () => {
      pending.current?.abort();
      pending.current = null;
      lastCheck.current = 0;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("online", onResume);
    };
  }, [check]);

  const available = latest !== null && latest !== installedVersion;
  return (
    <Updates.Provider
      value={{
        available,
        checking,
        error,
        checked: latest !== null,
        check: () => void check("manual"),
        apply: () => void check("apply"),
      }}
    >
      {children}
      {showNotice && latest && !isCallPage(pathname) && (
        <aside className={styles.notice} aria-label="Mise à jour de Poimén">
          <div className={styles.copy} role="status">
            <RefreshCw size={19} aria-hidden="true" />
            <div>
              <strong>Une nouvelle version de Poimén est disponible</strong>
              <p>{error ? "Connexion indisponible. Réessayez une fois en ligne." : "Enregistrez votre travail avant de recharger la page."}</p>
            </div>
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.later} disabled={checking} onClick={() => {
              deferred.current = { version: latest, at: Date.now() };
              setShowNotice(false);
            }}>Plus tard</button>
            <button type="button" className={styles.apply} disabled={checking} onClick={() => void check("apply")}>
              {checking ? "Vérification…" : "Mettre à jour"}
            </button>
          </div>
        </aside>
      )}
    </Updates.Provider>
  );
}
