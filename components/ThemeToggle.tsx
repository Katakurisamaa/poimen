"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { transitionTheme } from "@/lib/theme-transition";

type ThemeMode = "light" | "dark";

const STORAGE_KEY = "poimen_theme";
const THEME_VERSION_KEY = "poimen_theme_v";
const THEME_VERSION = "celadon-1";

const THEME_BAR_COLORS: Record<ThemeMode, string> = {
  light: "#e4ece9",
  dark: "#0c1314",
};

function applyTheme(theme: ThemeMode) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.body.dataset.theme = theme;
  document.body.style.colorScheme = theme;
  document.body.classList.toggle("dark", theme === "dark");
  const color = THEME_BAR_COLORS[theme];
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"][data-poimen-theme="true"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.setAttribute("data-poimen-theme", "true");
    document.head.appendChild(meta);
  }
  meta.content = color;
}

export default function ThemeToggle() {
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [mounted, setMounted] = useState(false);
  const [language, setLanguage] = useState("fr");

  useEffect(() => {
    const syncLanguage = () => setLanguage(document.documentElement.lang.split("-")[0]);
    syncLanguage();
    const observer = new MutationObserver(syncLanguage);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const syncTheme = (event: Event) => {
      const nextTheme = (event as CustomEvent<ThemeMode>).detail;
      if (nextTheme === "light" || nextTheme === "dark") setTheme(nextTheme);
    };
    window.addEventListener("poimen-theme-change", syncTheme);
    return () => window.removeEventListener("poimen-theme-change", syncTheme);
  }, []);

  const labels = language === "en"
    ? { light: "Light", dark: "Dark", toLight: "Switch to light mode", toDark: "Switch to dark mode" }
    : language === "nl"
      ? { light: "Licht", dark: "Donker", toLight: "Lichte modus inschakelen", toDark: "Donkere modus inschakelen" }
      : { light: "Clair", dark: "Sombre", toLight: "Activer le mode clair", toDark: "Activer le mode sombre" };

  useEffect(() => {
    let saved: string | null = null;
    try {
      if (localStorage.getItem(THEME_VERSION_KEY) !== THEME_VERSION) {
        localStorage.setItem(STORAGE_KEY, "light");
        localStorage.setItem(THEME_VERSION_KEY, THEME_VERSION);
      }
      saved = localStorage.getItem(STORAGE_KEY);
    } catch {
      // localStorage may be disabled
    }

    const currentDocTheme = document.documentElement.dataset.theme as ThemeMode | undefined;
    const initialTheme: ThemeMode =
      (saved === "dark" || saved === "light")
        ? saved
        : (currentDocTheme === "dark" || currentDocTheme === "light")
          ? currentDocTheme
          : "light";

    setTheme(initialTheme);
    applyTheme(initialTheme);
    setMounted(true);
  }, []);

  const toggleTheme = () => {
    const nextTheme: ThemeMode = theme === "dark" ? "light" : "dark";

    transitionTheme(() => {
      setTheme(nextTheme);
      try {
        localStorage.setItem(STORAGE_KEY, nextTheme);
      } catch {
        // localStorage may be disabled
      }
      applyTheme(nextTheme);
      window.dispatchEvent(
        new CustomEvent("poimen-theme-change", { detail: nextTheme })
      );
    });
  };

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={toggleTheme}
      aria-label={theme === "dark" ? labels.toLight : labels.toDark}
      title={theme === "dark" ? labels.toLight : labels.toDark}
      data-ready={mounted ? "true" : "false"}
      data-mode={theme}
    >
      <span className="theme-toggle__icon">
        {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
      </span>
      <span className="theme-toggle__label">
        {theme === "dark" ? labels.light : labels.dark}
      </span>
    </button>
  );
}
