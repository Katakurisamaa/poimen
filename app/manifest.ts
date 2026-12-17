import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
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
        src: "/brand/icon-192.png?v=celadon1",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand/icon-512.png?v=celadon1",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand/icon-512.png?v=celadon1",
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
        icons: [{ src: "/brand/icon-192.png?v=celadon1", sizes: "192x192" }],
      },
      {
        name: "Compte-Rendu Culte",
        short_name: "CR Culte",
        description: "Remplir un compte-rendu de culte",
        url: "/dashboard/cr-culte",
        icons: [{ src: "/brand/icon-192.png?v=celadon1", sizes: "192x192" }],
      },
    ],
  };
}
