---
name: "Poimén"
description: "Un système visuel franc, lumineux et chaleureux pour les espaces des Familles de Disciples."
colors:
  primary: "#8e1f3a"
  primary-hover: "#73182e"
  on-primary: "#ffffff"
  primary-tint: "#f8e5ea"
  primary-dark: "#f7abb9"
  primary-hover-dark: "#ffc0cc"
  on-primary-dark: "#42111d"
  primary-tint-dark: "#43242d"
  brand-field: "#291920"
  brand-ink: "#faf2f5"
  brand-muted: "#dfc9d0"
  brand-mark: "#8e1f3a"
  brand-mark-dark: "#f7abb9"
  rail-selected: "#442633"
  canvas: "#f6f5f6"
  canvas-recessed: "#ece8ea"
  surface: "#fbfafb"
  surface-solid: "#ffffff"
  surface-soft: "#f1ecee"
  surface-hover: "#faf5f7"
  border: "#e0d8dc"
  divider: "#ebe4e7"
  control-border: "#b5a5ad"
  ink: "#21171b"
  muted: "#615258"
  canvas-dark: "#1b1417"
  canvas-recessed-dark: "#130e10"
  surface-dark: "#231a1e"
  surface-solid-dark: "#261c21"
  surface-soft-dark: "#32252b"
  surface-hover-dark: "#382930"
  border-dark: "#4a3840"
  divider-dark: "#3d2e35"
  control-border-dark: "#7d6470"
  ink-dark: "#f8eff1"
  muted-dark: "#c7b3b9"
  error: "#b91c1c"
  error-surface: "#feeceb"
  error-dark: "#ff9b9b"
  error-surface-dark: "#451d20"
  success: "#236647"
  success-surface: "#e5f2eb"
  success-dark: "#9ad6b6"
  success-surface-dark: "#21392d"
  warning: "#825014"
  warning-surface: "#f8ebd7"
  warning-dark: "#f0c390"
  warning-surface-dark: "#403022"
  info: "#28597a"
  info-surface: "#e6f0f6"
  info-dark: "#a3d0eb"
  info-surface-dark: "#263a4a"
typography:
  display:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(36px, 3.75vw, 54px)"
    fontWeight: 660
    lineHeight: 1.04
    letterSpacing: "-.038em"
  headline:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "38px"
    fontWeight: 650
    lineHeight: 1.1
    letterSpacing: "-.035em"
  page-title:
    fontFamily: "Hanken Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 680
    lineHeight: 1.2
    letterSpacing: "-.035em"
  title:
    fontFamily: "Hanken Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-.04em"
  body:
    fontFamily: "Hanken Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "14px"
    lineHeight: 1.5
  button:
    fontFamily: "Hanken Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 650
    lineHeight: 1.4
  label:
    fontFamily: "Hanken Grotesk, Segoe UI, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 650
rounded:
  small: "7px"
  control: "10px"
  navigation-item: "11px"
  search: "12px"
  card: "14px"
  section: "16px"
  dialog: "18px"
  panel: "20px"
  drawer: "24px"
  pill: "999px"
spacing:
  inline: "8px"
  control: "12px"
  mobile-gutter: "16px"
  section: "24px"
  page-top: "32px"
  desktop-gutter: "36px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-primary-dark:
    backgroundColor: "{colors.primary-dark}"
    textColor: "{colors.on-primary-dark}"
  button-primary-hover-dark:
    backgroundColor: "{colors.primary-hover-dark}"
  button-secondary:
    backgroundColor: "{colors.surface-solid}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
    height: "44px"
  button-secondary-hover:
    backgroundColor: "{colors.surface-hover}"
  button-secondary-dark:
    backgroundColor: "{colors.surface-solid-dark}"
    textColor: "{colors.ink-dark}"
  text-field:
    backgroundColor: "{colors.surface-solid}"
    textColor: "{colors.ink}"
    rounded: "{rounded.search}"
    padding: "0 8px 0 16px"
    height: "54px"
  text-field-dark:
    backgroundColor: "{colors.surface-solid-dark}"
    textColor: "{colors.ink-dark}"
  role-chip:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.muted}"
    rounded: "{rounded.pill}"
    padding: "5px 10px"
  role-chip-dark:
    backgroundColor: "{colors.canvas-dark}"
    textColor: "{colors.muted-dark}"
  workspace-card:
    backgroundColor: "{colors.surface-solid}"
    textColor: "{colors.ink}"
    rounded: "{rounded.section}"
    padding: "26px"
  workspace-card-dark:
    backgroundColor: "{colors.surface-solid-dark}"
    textColor: "{colors.ink-dark}"
  navigation-item:
    textColor: "{colors.brand-muted}"
    rounded: "{rounded.navigation-item}"
    padding: "12px 14px"
    height: "47px"
  navigation-item-selected:
    backgroundColor: "{colors.rail-selected}"
    textColor: "{colors.brand-ink}"
  directory-row:
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "12px 10px"
    height: "73px"
  directory-row-hover:
    backgroundColor: "{colors.surface-soft}"
  directory-row-active:
    backgroundColor: "{colors.primary-tint}"
  directory-row-hover-dark:
    backgroundColor: "{colors.surface-soft-dark}"
  directory-row-active-dark:
    backgroundColor: "{colors.primary-tint-dark}"
---

# Design System: Poimén

## Overview

**Creative North Star: "Grenat Royal & Craie — La signalétique d’accueil"**

Poimén incarne sa devise « simplicité accrue, intuitif et beauté » dans une palette franche, lumineuse et immédiatement lisible à tout âge. Les fonds adoptent un blanc craie pur sans dominante beige, les cartes s’affichent en blanc franc pour un contraste maximal, les surfaces de marque reposent sur un bordeaux nuit profond et le grenat royal guide l’action principale.

Le monogramme grenat royal et les aplats bordeaux nuit posent un repère familier dès l’entrée comme dans la navigation latérale, tandis que la clarté des surfaces craie laisse respirer les noms, les compteurs et les statuts pastoraux sur téléphone comme sur grand écran.

**Key Characteristics:**

- Contraste de lecture niveau WCAG AAA dans les deux thèmes (17,5:1 en clair, 14,7:1 en sombre) pour rester limpide même à 90 ans.
- Surfaces blanc craie et blanc pur nettes qui distinguent immédiatement les cartes, les listes et les champs sans voile jaunâtre.
- Couleurs de statut (vert présence, ocre rappel, vermillon erreur, bleu information) franchement séparées du grenat d’action principale et toujours accompagnées d’un texte explicite.

## Colors

La palette associe la neutralité lumineuse de la craie à la chaleur institutionnelle du bordeaux nuit et du grenat royal.

### Primary

- **Grenat royal.** Réservé aux actions principales, aux liens d’action, au focus clavier et aux repères actifs. En mode clair, le bouton principal associe un fond grenat royal profond et un texte blanc pur. En mode sombre, il associe un rose grenat lumineux et une encre bordeaux sombre.
- **Voile grenat.** La teinte très douce accueille les pictogrammes et soutient les états de sélection active sans alourdir la page.

### Secondary

- **Bordeaux nuit.** Le panneau d’accueil et le rail de navigation latérale accueillent une encre claire nacrée et un ton poudré lisible pour le texte secondaire. La destination active prend un aplat bordeaux velours rehaussé.
- **Monogramme Grenat royal.** Le « P » en houlette reprend le grenat royal (`#8e1f3a` en clair, `#f7abb9` sur fond sombre/bordeaux nuit) et l’icône d’application associe un fond grenat royal plein (`#8e1f3a`) à un « P » blanc craie (`#faf2f5`).

### Neutral

- **Craie et blanc pur.** Le fond craie très clair distingue l’arrière-plan des cartes blanc franc et des conteneurs d’onglets en retrait.
- **Bordeaux nocturne.** Le mode sombre compose ses propres niveaux d’élévation profonds plutôt qu’une inversion mécanique.
- **Encres et filets.** L’encre principale, le texte secondaire et le contour des champs conservent un contraste franc sur chaque surface.

**The Single Action Voice Rule.** Le grenat royal signale exclusivement ce sur quoi l’utilisateur peut agir ou l’endroit où il se trouve ; il ne sert jamais de remplissage décoratif.

**The Explicit Status Rule.** Les retours de présence (vert), d’attente (ocre), d’alerte (vermillon) et d’information (bleu) restent distincts du grenat royal et associent systématiquement la couleur à un libellé clair en français courant.

## Typography

**Display Font:** Bricolage Grotesque (avec repli Segoe UI, system-ui, sans-serif)
**Body Font:** Hanken Grotesk (avec repli Segoe UI, system-ui, sans-serif)

**Character:** Bricolage Grotesque apporte une présence chaleureuse et humaine aux titres d’accueil, tandis que Hanken Grotesk assure une lecture nette et calme des listes, formulaires et tableaux de suivi. Les polices variables sont servies localement depuis `app/fonts/`, avec des graisses de 400 à 800.

### Hierarchy

- **Display** (660, clamp(36px, 3.75vw, 54px), 1.04) : Grands titres d’entrée et de panneau de marque.
- **Headline** (650, 38px / 30px mobile, 1.1) : Titres de répertoire et de connexion.
- **Title** (600–680, 34px et 26px, 1.2) : Titres de page métier (27px sur mobile) et en-têtes de section (23px sur mobile).
- **Body** (400–500, 14px–16px, 1.5) : Contenu courant, listes pastorales et notes de suivi (mesure confortable de 65 à 75 caractères).
- **Label** (650, 14px, 1.4) : Libellés visibles de champs et intitulés de boutons.

**The Tabular Numbers Rule.** Tous les compteurs de présence, distances et statistiques utilisent `font-variant-numeric: tabular-nums` pour rester parfaitement alignés verticalement.

## Layout

La navigation de travail occupe un rail fixe de 260 px à partir de 1 025 px. La barre supérieure maintient le contexte d’église visible, et le contenu dispose d’un retrait latéral de 36 px sur ordinateur. À 1 024 px et en dessous, la navigation principale descend au bas de l’écran (16 px de gouttière mobile) en respectant la zone sûre du téléphone.

Les panneaux d’entrée et de choix d’espace disposent de deux colonnes au-dessus de 760 px puis passent à une colonne. Les formulaires d’authentification restent centrés dans une colonne de 440 px maximum.

Le rythme intérieur s’appuie sur 8 à 12 px entre éléments d’une commande, 16 px entre champs d’un formulaire et 24 px entre groupes.

## Elevation & Depth

Les écarts nets entre le fond craie (`canvas`), les zones en retrait (`canvas-recessed`) et les cartes blanc pur (`surface-solid`), bordées d’un filet fin de 1 px, structurent la profondeur au repos sans empilement d’ombres lourdes.

### Shadow Vocabulary

- **Ombre douce** (`box-shadow: 0 2px 6px #2919200a`) : Détache subtilement les cartes principales sans halo coloré.
- **Ombre de dialogue** (`box-shadow: 0 24px 70px #2919202e`) : Isole franchement les fenêtres modales et le tiroir fiche personne au-dessus du voile `--overlay`.

**The No Cards-in-Cards Rule.** Les groupes internes d’une carte utilisent l’espacement, un filet séparateur ou un fond craie léger plutôt qu’une cascade de boîtes ombrées imbriquées.

## Shapes

Arrondissez les commandes autour de 10 à 12 px et les cartes courantes autour de 14 à 16 px. Les grands panneaux et dialogues emploient des angles de 18 à 24 px. Les étiquettes de rôle prennent une silhouette en pilule (`999px`).

Les arcs concentriques coupés par les bords appartiennent exclusivement aux surfaces de marque bordeaux nuit disposant de l’espace suffisant pour les accueillir.

## Components

### Buttons

- **Shape:** Coins arrondis francs (10px) et hauteur minimale tactile généreuse (44px minimum).
- **Primary:** Aplat grenat royal avec texte blanc en mode clair (rose grenat et encre bordeaux en mode sombre), rembourrage de 10px par 18px et libellé d’action explicite.
- **Hover / Focus:** Assombrissement franc au survol, contour de focus visible de 2px avec décalage de 3px, légère baisse de luminosité à la pression.
- **Secondary:** Fond blanc pur (ou carte sombre), texte encre et bordure fine de 1px qui s’accentue au survol.

### Chips

- **Style:** Fond craie neutre, texte secondaire et bordure fine en pilule (999px) pour préciser un rôle ou un filtre sans concurrencer les boutons.
- **State:** Les filtres actifs passent en voile grenat ou en aplat principal avec contraste complet.

### Cards / Containers

- **Corner Style:** Arrondi de 14px à 16px.
- **Background:** Blanc pur en mode clair, surface bordeaux nocturne opaque en mode sombre.
- **Shadow Strategy:** Filet de 1px au repos accompagné d’une ombre douce très discrète.
- **Border:** Trait continu de 1px (`border`), séparateurs internes alignés (`divider`).
- **Internal Padding:** 16px à 26px selon la densité de l’écran et la largeur de l’appareil.

### Inputs / Fields

- **Style:** Libellé toujours visible au-dessus du champ ; fond blanc pur ou craie bordé d’un contour franc (`control-border`), rayon de 10px à 12px, texte à 16px sur mobile pour éviter tout zoom forcé.
- **Focus:** Contour de 2px en grenat royal avec décalage de 3px sur le champ ou le groupe de recherche (54px de hauteur).
- **Error / Disabled:** Bordure et fond vermillon clair accompagnés d’un message expliquant comment corriger la saisie.

### Navigation

- **Style:** Rail latéral bordeaux nuit sur bureau avec pictogramme + intitulé explicite sur chaque ligne (47px de haut) ; destination active sur fond bordeaux velours (`rail-selected`) avec icône rose grenat et `aria-current="page"`. Barre basse fixe sur mobile limitée aux destinations essentielles avec bouton « Plus ».

### Directory Rows

- **Comportement:** Rangée cliquable sur toute sa largeur (73px min), carré en voile grenat pour le pictogramme, titre net suivi d’un sous-titre calme et flèche directionnelle ; réaction immédiate au survol et au toucher.

## Do's and Don'ts

### Do:

- **Do** associer systématiquement un libellé français clair aux pictogrammes de navigation et aux badges de statut.
- **Do** réserver le grenat royal aux actions principales, au focus clavier et aux sélections actives.
- **Do** maintenir au moins 44 px de hauteur sur toutes les commandes cliquables au doigt et vérifier la lisibilité dès 320 px de large.
- **Do** laisser les noms longs et adresses revenir proprement à la ligne sans tronquer l’information essentielle.

### Don't:

- **Don't** teinter les fonds de travail en beige-rosé ou imbriquer plusieurs niveaux de cartes bordées les unes dans les autres.
- **Don't** utiliser le doré du monogramme comme couleur de bouton ou de badge générique dans les écrans métier.
- **Don't** utiliser des bandeaux latéraux colorés sur un seul côté d’une carte ou des sur-titres décoratifs en petites majuscules au-dessus de chaque titre.
