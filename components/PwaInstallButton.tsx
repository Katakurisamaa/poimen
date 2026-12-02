"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { Download, Share, PlusSquare, CheckCircle2, X, Smartphone, Monitor, Check } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

interface PwaInstallButtonProps {
  variant?: "icon" | "pill" | "badge";
  className?: string;
  style?: React.CSSProperties;
  tooltipAlign?: "center" | "left" | "right";
}

export default function PwaInstallButton({
  variant = "icon",
  className = "",
  style,
  tooltipAlign = "center",
}: PwaInstallButtonProps) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [platform, setPlatform] = useState<"ios" | "android" | "desktop">("desktop");
  const [justInstalled, setJustInstalled] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);

    // Detect if already installed (standalone mode)
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as any).standalone === true;

    if (isStandalone) {
      setIsInstalled(true);
    }

    // Detect device platform for tailored instructions
    const ua = navigator.userAgent || "";
    const isIosDevice = /iPhone|iPad|iPod/.test(ua) && !(window as any).MSStream;
    const isAndroidDevice = /Android/.test(ua);

    if (isIosDevice) {
      setPlatform("ios");
    } else if (isAndroidDevice) {
      setPlatform("android");
    } else {
      setPlatform("desktop");
    }

    // Capture the beforeinstallprompt event (Chrome, Edge, Android)
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    // Capture appinstalled event
    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setJustInstalled(true);
      setTimeout(() => setJustInstalled(false), 4000);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  useEffect(() => {
    if (!showModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowModal(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showModal]);

  const handleInstallClick = async (e: React.MouseEvent) => {
    e.stopPropagation();

    // If native prompt is available, trigger it directly
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === "accepted") {
          setIsInstalled(true);
        }
        setDeferredPrompt(null);
      } catch (err) {
        console.warn("[PWA] Prompt error:", err);
        setShowModal(true);
      }
      return;
    }

    // Otherwise (iOS, already prompted, or unsupported browser), show the visual guide modal
    setShowModal(true);
  };

  const [isHovered, setIsHovered] = useState(false);

  return (
    <>
      {variant === "icon" ? (
        <div
          className={`pwa-install-icon-wrapper ${className}`}
          style={{ position: "relative", display: "inline-flex", ...style }}
        >
          <button
            type="button"
            onClick={handleInstallClick}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            className="pwa-install-icon-btn"
            title={isInstalled ? "Poimén est installée en local" : "Télécharger / Installer l'application en local"}
            aria-label={isInstalled ? "Poimén est installée" : "Installer l'application Poimén en local"}
            style={{
              position: "relative",
              width: 40,
              height: 40,
              borderRadius: "50%",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              background: isInstalled ? "var(--green-bg)" : "var(--surface-solid)",
              border: isInstalled ? "1px solid color-mix(in srgb, var(--green) 40%, transparent)" : "1px solid var(--border)",
              color: isInstalled ? "var(--green)" : "var(--accent)",
              boxShadow: "var(--shadow-soft)",
              cursor: "pointer",
              transition: "all 0.2s ease",
              transform: isHovered ? "translateY(-1px) scale(1.04)" : "translateY(0) scale(1)",
            }}
          >
            {isInstalled ? <CheckCircle2 size={18} /> : <Download size={18} />}
            {!isInstalled && (
              <span
                style={{
                  position: "absolute",
                  top: 2,
                  right: 2,
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: "var(--accent)",
                  animation: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
                }}
              />
            )}
          </button>

          {/* Hover Tooltip */}
          <AnimatePresence>
            {isHovered && (
              <motion.div
                initial={{ opacity: 0, y: 4, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.95 }}
                transition={{ duration: 0.15 }}
                style={{
                  position: "absolute",
                  bottom: -36,
                  left: tooltipAlign === "left" ? 0 : tooltipAlign === "right" ? "auto" : "50%",
                  right: tooltipAlign === "right" ? 0 : "auto",
                  transform: tooltipAlign === "center" ? "translateX(-50%)" : "none",
                  whiteSpace: "nowrap",
                  background: "var(--surface-solid)",
                  border: "1px solid var(--border)",
                  color: "var(--cream)",
                  fontSize: 12,
                  fontWeight: 600,
                  padding: "5px 10px",
                  borderRadius: 8,
                  pointerEvents: "none",
                  zIndex: 50,
                  boxShadow: "var(--shadow)",
                }}
              >
                {isInstalled ? "App installée en local" : "Télécharger en local"}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ) : variant === "pill" ? (
        <button
          type="button"
          onClick={handleInstallClick}
          className={`pwa-install-pill-btn ${className}`}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            minHeight: 40,
            padding: "8px 16px",
            borderRadius: 999,
            background: isInstalled ? "var(--green-bg)" : "var(--surface-solid)",
            border: isInstalled ? "1px solid color-mix(in srgb, var(--green) 40%, transparent)" : "1px solid var(--border)",
            color: isInstalled ? "var(--green)" : "var(--accent)",
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer",
            boxShadow: "var(--shadow-soft)",
            transition: "all 0.2s ease",
            ...style,
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = "translateY(-1px)";
            e.currentTarget.style.background = isInstalled ? "var(--green-bg)" : "var(--tint)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = "translateY(0)";
            e.currentTarget.style.background = isInstalled ? "var(--green-bg)" : "var(--surface-solid)";
          }}
        >
          {isInstalled ? <Check size={14} /> : <Download size={14} />}
          <span>{isInstalled ? "App installée en local" : "Installer l'application en local"}</span>
        </button>
      ) : (
        /* Badge variant */
        <button
          type="button"
          onClick={handleInstallClick}
          className={`pwa-install-badge-btn ${className}`}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            minHeight: 36,
            padding: "6px 12px",
            borderRadius: 999,
            background: "var(--surface-solid)",
            border: "1px solid var(--border)",
            color: "var(--cream)",
            fontSize: 12.5,
            fontWeight: 600,
            cursor: "pointer",
            transition: "all 0.2s ease",
            ...style,
          }}
        >
          <Download size={14} style={{ color: "var(--accent)" }} />
          <span>Installer l&apos;app</span>
        </button>
      )}

      {/* Installation Instruction Modal Portal */}
      {mounted && typeof document !== "undefined" && createPortal(
        <AnimatePresence>
          {showModal && (
            <div
              style={{
                position: "fixed",
                inset: 0,
                zIndex: 99999,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "16px",
                overflowY: "auto",
              }}
            >
              {/* Backdrop */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                style={{
                  position: "fixed",
                  inset: 0,
                  background: "var(--overlay)",
                  backdropFilter: "blur(8px)",
                  WebkitBackdropFilter: "blur(8px)",
                  zIndex: 1,
                }}
                onClick={() => setShowModal(false)}
              />

              {/* Modal Card */}
              <motion.div
                initial={{ scale: 0.96, opacity: 0, y: 12 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.96, opacity: 0, y: 12 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
                className="glass"
                style={{
                  position: "relative",
                  width: "100%",
                  maxWidth: 460,
                  maxHeight: "min(600px, calc(100dvh - 32px))",
                  padding: "26px 22px 20px",
                  background: "var(--surface-solid)",
                  border: "1px solid var(--border)",
                  borderRadius: 20,
                  boxShadow: "var(--shadow)",
                  color: "var(--cream)",
                  overflowY: "auto",
                  display: "flex",
                  flexDirection: "column",
                  zIndex: 2,
                }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Close Button */}
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  aria-label="Fermer"
                  style={{
                    position: "absolute",
                    top: 14,
                    right: 14,
                    width: 38,
                    height: 38,
                    borderRadius: 10,
                    border: "1px solid var(--border)",
                    background: "var(--surface-soft)",
                    color: "var(--muted)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    transition: "all 0.18s ease",
                    zIndex: 3,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.color = "var(--cream)";
                    e.currentTarget.style.borderColor = "var(--control-border)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.color = "var(--muted)";
                    e.currentTarget.style.borderColor = "var(--border)";
                  }}
                >
                  <X size={18} />
                </button>

                {/* Icon & Title */}
                <div style={{ textAlign: "center", marginBottom: 18 }}>
                  <div
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: "50%",
                      background: isInstalled ? "var(--green-bg)" : "var(--tint)",
                      border: isInstalled
                        ? "1px solid color-mix(in srgb, var(--green) 35%, transparent)"
                        : "1px solid color-mix(in srgb, var(--accent) 30%, transparent)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: isInstalled ? "var(--green)" : "var(--accent)",
                      margin: "0 auto 12px",
                    }}
                  >
                    {isInstalled ? <CheckCircle2 size={26} /> : <Download size={24} />}
                  </div>
                  <h3
                    style={{
                      fontSize: 20,
                      fontWeight: 700,
                      margin: "0 0 6px",
                      fontFamily: "var(--font-display, serif)",
                      color: "var(--cream)",
                    }}
                  >
                    {isInstalled ? "Application installée en local" : "Installer Poimén en local"}
                  </h3>
                  <p style={{ fontSize: 13.5, color: "var(--muted)", margin: 0, lineHeight: 1.5 }}>
                    {isInstalled
                      ? "Poimén est déjà installée sur cet appareil et prête pour une utilisation fluide et hors ligne."
                      : "Utilisez Poimén comme une vraie application sur votre téléphone, tablette ou ordinateur, avec accès rapide et confort plein écran."}
                  </p>
                </div>

                {isInstalled ? (
                  /* Already installed confirmation */
                  <div
                    style={{
                      background: "var(--green-bg)",
                      border: "1px solid color-mix(in srgb, var(--green) 28%, transparent)",
                      borderRadius: 14,
                      padding: "16px 18px",
                      marginBottom: 18,
                      display: "flex",
                      flexDirection: "column",
                      gap: 12,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: "50%",
                          background: "var(--surface-solid)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "var(--green)",
                          flexShrink: 0,
                        }}
                      >
                        <Check size={14} />
                      </div>
                      <span style={{ fontSize: 13.5, color: "var(--cream)", lineHeight: 1.45 }}>
                        Accès direct et instantané depuis votre écran d&apos;accueil
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: "50%",
                          background: "var(--surface-solid)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "var(--green)",
                          flexShrink: 0,
                        }}
                      >
                        <Check size={14} />
                      </div>
                      <span style={{ fontSize: 13.5, color: "var(--cream)", lineHeight: 1.45 }}>
                        Expérience plein écran immersive sans barre de navigation
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: "50%",
                          background: "var(--surface-solid)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "var(--green)",
                          flexShrink: 0,
                        }}
                      >
                        <Check size={14} />
                      </div>
                      <span style={{ fontSize: 13.5, color: "var(--cream)", lineHeight: 1.45 }}>
                        Données conservées en cache local et synchronisation automatique
                      </span>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Platform Selector Tabs */}
                    <div
                      style={{
                        display: "flex",
                        gap: 4,
                        padding: 4,
                        background: "var(--surface-soft)",
                        borderRadius: 12,
                        border: "1px solid var(--border)",
                        marginBottom: 16,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setPlatform("ios")}
                        style={{
                          flex: 1,
                          minHeight: 38,
                          padding: "7px 8px",
                          borderRadius: 9,
                          border: "none",
                          background: platform === "ios" ? "var(--action-bg)" : "transparent",
                          color: platform === "ios" ? "var(--action-ink)" : "var(--cream-dim)",
                          fontSize: 12.5,
                          fontWeight: platform === "ios" ? 700 : 500,
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 6,
                          transition: "all 0.18s ease",
                        }}
                      >
                        <Smartphone size={14} />
                        <span>iPhone / iPad</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlatform("android")}
                        style={{
                          flex: 1,
                          minHeight: 38,
                          padding: "7px 8px",
                          borderRadius: 9,
                          border: "none",
                          background: platform === "android" ? "var(--action-bg)" : "transparent",
                          color: platform === "android" ? "var(--action-ink)" : "var(--cream-dim)",
                          fontSize: 12.5,
                          fontWeight: platform === "android" ? 700 : 500,
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 6,
                          transition: "all 0.18s ease",
                        }}
                      >
                        <Smartphone size={14} />
                        <span>Android</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlatform("desktop")}
                        style={{
                          flex: 1,
                          minHeight: 38,
                          padding: "7px 8px",
                          borderRadius: 9,
                          border: "none",
                          background: platform === "desktop" ? "var(--action-bg)" : "transparent",
                          color: platform === "desktop" ? "var(--action-ink)" : "var(--cream-dim)",
                          fontSize: 12.5,
                          fontWeight: platform === "desktop" ? 700 : 500,
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 6,
                          transition: "all 0.18s ease",
                        }}
                      >
                        <Monitor size={14} />
                        <span>PC / Mac</span>
                      </button>
                    </div>

                    {/* Instructions per Platform */}
                    <div
                      style={{
                        background: "var(--surface-soft)",
                        border: "1px solid var(--border)",
                        borderRadius: 14,
                        padding: "16px",
                        marginBottom: 18,
                      }}
                    >
                      {platform === "ios" ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                            <span
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: "50%",
                                background: "var(--tint)",
                                color: "var(--accent)",
                                fontSize: 12.5,
                                fontWeight: 700,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                                marginTop: 1,
                              }}
                            >
                              1
                            </span>
                            <div style={{ fontSize: 13.5, lineHeight: 1.5, color: "var(--cream)" }}>
                              Dans Safari, touchez le bouton <strong>Partager</strong> en bas de l&apos;écran :
                              <div
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  padding: "2px 8px",
                                  borderRadius: 6,
                                  background: "var(--surface-solid)",
                                  border: "1px solid var(--border)",
                                  color: "var(--accent)",
                                  marginLeft: 6,
                                }}
                              >
                                <Share size={12} />
                                <span>Partager</span>
                              </div>
                            </div>
                          </div>

                          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                            <span
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: "50%",
                                background: "var(--tint)",
                                color: "var(--accent)",
                                fontSize: 12.5,
                                fontWeight: 700,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                                marginTop: 1,
                              }}
                            >
                              2
                            </span>
                            <div style={{ fontSize: 13.5, lineHeight: 1.5, color: "var(--cream)" }}>
                              Faites défiler vers le bas et touchez :
                              <div
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  padding: "2px 8px",
                                  borderRadius: 6,
                                  background: "var(--surface-solid)",
                                  border: "1px solid var(--border)",
                                  color: "var(--accent)",
                                  marginLeft: 6,
                                }}
                              >
                                <PlusSquare size={12} />
                                <span>Sur l&apos;écran d&apos;accueil</span>
                              </div>
                            </div>
                          </div>

                          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                            <span
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: "50%",
                                background: "var(--tint)",
                                color: "var(--accent)",
                                fontSize: 12.5,
                                fontWeight: 700,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                                marginTop: 1,
                              }}
                            >
                              3
                            </span>
                            <div style={{ fontSize: 13.5, lineHeight: 1.5, color: "var(--cream)" }}>
                              Touchez <strong>Ajouter</strong> en haut à droite. L&apos;icône <strong>Poimén</strong> apparaîtra
                              sur votre écran d&apos;accueil !
                            </div>
                          </div>
                        </div>
                      ) : platform === "android" ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                            <span
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: "50%",
                                background: "var(--tint)",
                                color: "var(--accent)",
                                fontSize: 12.5,
                                fontWeight: 700,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                                marginTop: 1,
                              }}
                            >
                              1
                            </span>
                            <div style={{ fontSize: 13.5, lineHeight: 1.5, color: "var(--cream)" }}>
                              Dans votre navigateur Chrome ou Edge, appuyez sur le menu (les <strong>3 points ⋮</strong> en
                              haut à droite).
                            </div>
                          </div>

                          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                            <span
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: "50%",
                                background: "var(--tint)",
                                color: "var(--accent)",
                                fontSize: 12.5,
                                fontWeight: 700,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                                marginTop: 1,
                              }}
                            >
                              2
                            </span>
                            <div style={{ fontSize: 13.5, lineHeight: 1.5, color: "var(--cream)" }}>
                              Sélectionnez <strong>« Installer l&apos;application »</strong> ou{" "}
                              <strong>« Ajouter à l&apos;écran d&apos;accueil »</strong>.
                            </div>
                          </div>

                          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                            <span
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: "50%",
                                background: "var(--tint)",
                                color: "var(--accent)",
                                fontSize: 12.5,
                                fontWeight: 700,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                                marginTop: 1,
                              }}
                            >
                              3
                            </span>
                            <div style={{ fontSize: 13.5, lineHeight: 1.5, color: "var(--cream)" }}>
                              Confirmez l&apos;installation. L&apos;application sera installée et accessible hors ligne !
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                            <span
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: "50%",
                                background: "var(--tint)",
                                color: "var(--accent)",
                                fontSize: 12.5,
                                fontWeight: 700,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                                marginTop: 1,
                              }}
                            >
                              1
                            </span>
                            <div style={{ fontSize: 13.5, lineHeight: 1.5, color: "var(--cream)" }}>
                              Dans Chrome, Edge ou Brave, repérez l&apos;icône <strong>Installer</strong> (petit écran avec flèche
                              ou symbole <strong>+</strong>) située à droite dans la <strong>barre d&apos;adresse</strong>.
                            </div>
                          </div>

                          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                            <span
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: "50%",
                                background: "var(--tint)",
                                color: "var(--accent)",
                                fontSize: 12.5,
                                fontWeight: 700,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                                marginTop: 1,
                              }}
                            >
                              2
                            </span>
                            <div style={{ fontSize: 13.5, lineHeight: 1.5, color: "var(--cream)" }}>
                              Cliquez dessus puis confirmez <strong>« Installer »</strong> pour lancer Poimén dans sa propre
                              fenêtre dédiée.
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* Native Prompt Trigger Button if available in modal */}
                {deferredPrompt && (
                  <button
                    type="button"
                    onClick={handleInstallClick}
                    style={{
                      width: "100%",
                      minHeight: 44,
                      borderRadius: 12,
                      background: "var(--action-bg)",
                      color: "var(--action-ink)",
                      fontSize: 14,
                      fontWeight: 700,
                      border: "none",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 8,
                      marginBottom: 10,
                      transition: "background-color 0.15s ease",
                    }}
                  >
                    <Download size={16} />
                    <span>Installer maintenant</span>
                  </button>
                )}

                {/* Dismiss Button */}
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  style={{
                    width: "100%",
                    minHeight: 44,
                    borderRadius: 12,
                    background: deferredPrompt ? "transparent" : "var(--surface-soft)",
                    color: "var(--cream)",
                    fontSize: 13.5,
                    fontWeight: 600,
                    border: "1px solid var(--border)",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    transition: "background 0.18s ease",
                  }}
                >
                  J&apos;ai compris
                </button>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
