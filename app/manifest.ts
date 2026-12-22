import type { MetadataRoute } from "next";
import icon192 from "@/public/brand/icon-192.png";
import icon512 from "@/public/brand/icon-512.png";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Poimén — Gestion des Familles de Disciples",
    short_name: "Poimén",
    description: "Plateforme de suivi et gestion des Familles de Disciples pour les églises ICC.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#e4ece9",
    theme_color: "#0e6257",
    icons: [
      {
        src: icon192.src,
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: icon512.src,
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: icon512.src,
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Tableau de bord",
        short_name: "Dashboard",
        description: "Accéder au tableau de bord Poimén",
        url: "/dashboard",
        icons: [{ src: icon192.src, sizes: "192x192" }],
      },
      {
        name: "Compte-Rendu Culte",
        short_name: "CR Culte",
        description: "Remplir un compte-rendu de culte",
        url: "/dashboard/cr-culte",
        icons: [{ src: icon192.src, sizes: "192x192" }],
      },
    ],
  };
}
