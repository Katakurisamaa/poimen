import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import ThemeToggle from "@/components/ThemeToggle";
import PwaRegister from "@/components/PwaRegister";
import { siteMetadataBase } from "@/lib/site-metadata";
import "./globals.css";
import "./design-system.css";
import "./cellules-theme.css";

const hanken = localFont({
  src: [
    { path: "./fonts/hanken-grotesk.woff2", weight: "400 800", style: "normal" },
    { path: "./fonts/hanken-grotesk-italic.woff2", weight: "400 800", style: "italic" },
  ],
  variable: "--type-ui",
  display: "swap",
});

const bricolage = localFont({
  src: "./fonts/bricolage-grotesque.woff2",
  weight: "400 800",
  variable: "--type-heading",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#1b1417" },
    { media: "(prefers-color-scheme: light)", color: "#f6f5f6" },
  ],
};

export const metadata: Metadata = {
  metadataBase: siteMetadataBase,
  title: "Poimén — Gestion des Familles de Disciples",
  description:
    "Plateforme de suivi et gestion des Familles de Disciples pour les églises ICC.",
  applicationName: "Poimén",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Poimén",
  },
  formatDetection: {
    telephone: false,
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr" className={`${hanken.variable} ${bricolage.variable}`} suppressHydrationWarning data-scroll-behavior="smooth">
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var s=localStorage.getItem("poimen_theme");var sysDark=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches;var t=(s==="dark"||s==="light")?s:(sysDark?"dark":"light");document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t;document.documentElement.classList.toggle("dark",t==="dark");document.addEventListener("DOMContentLoaded",function(){document.body.dataset.theme=t;document.body.style.colorScheme=t;document.body.classList.toggle("dark",t==="dark");});}catch(e){var d=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=d;document.addEventListener("DOMContentLoaded",function(){document.body.dataset.theme=d;});}`,
          }}
        />
      </head>
      <body suppressHydrationWarning>
        {children}
        <ThemeToggle />
        <PwaRegister />
      </body>
    </html>
  );
}
