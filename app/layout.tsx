import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import ThemeToggle from "@/components/ThemeToggle";
import PwaRegister from "@/components/PwaRegister";
import CommunityGlobe from "./CommunityGlobe";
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
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e4ece9" },
    { media: "(prefers-color-scheme: dark)", color: "#0c1314" },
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
    <html lang="fr" data-theme="light" className={`${hanken.variable} ${bricolage.variable}`} suppressHydrationWarning data-scroll-behavior="smooth">
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var v=localStorage.getItem("poimen_theme_v");if(v!=="celadon-1"){localStorage.setItem("poimen_theme","light");localStorage.setItem("poimen_theme_v","celadon-1");}var s=localStorage.getItem("poimen_theme");var t=(s==="dark"||s==="light")?s:"light";document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t;document.documentElement.classList.toggle("dark",t==="dark");var p=location.pathname;var isPortal=p==="/"||p==="/login"||p==="/login/admin"||p==="/cellules"||p==="/cellules/connexion"||p==="/cellules/activer"||p==="/setup-church";var rm=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;document.documentElement.dataset.poimenIntro=(isPortal&&!rm)?"active":"done";document.addEventListener("DOMContentLoaded",function(){document.body.dataset.theme=t;document.body.style.colorScheme=t;document.body.classList.toggle("dark",t==="dark");});}catch(e){document.documentElement.dataset.theme="light";document.documentElement.style.colorScheme="light";document.documentElement.dataset.poimenIntro="done";document.addEventListener("DOMContentLoaded",function(){document.body.dataset.theme="light";document.body.style.colorScheme="light";});}`,
          }}
        />
      </head>
      <body suppressHydrationWarning>
        <CommunityGlobe />
        <PwaRegister>{children}</PwaRegister>
        <ThemeToggle />
      </body>
    </html>
  );
}
