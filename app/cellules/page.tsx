"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownUp, ArrowRight, CalendarDays, List, LocateFixed, Map as MapIcon, MapPin, Search, Users } from "lucide-react";
import { listPublicHouseCells } from "@/app/actions/cellules";
import { belgianLocality } from "@/lib/belgian-locality";
import { addressMatches, rankedCells, type AddressMatch, type Point } from "@/lib/cellules-proximity";
import CellulesMap from "@/components/cellules/CellulesMap";
import PoimenLoader from "@/components/brand/PoimenLoader";
import styles from "./PublicCellules.module.css";

type Cell = {
  id?: string;
  name?: string;
  city?: string;
  meeting_area?: string;
  meeting_day?: string;
  meeting_time?: string;
  description?: string;
  public_code?: string;
  latitude?: number | null;
  longitude?: number | null;
  churches?: { name?: string } | { name?: string }[] | any;
  [key: string]: any;
};
export default function PublicCellulesPage() {
  const [cells, setCells] = useState<Cell[]>([]);
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState<Point | null>(null);
  const [loading, setLoading] = useState(true);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "map">("list");

  useEffect(() => {
    void listPublicHouseCells().then(result => {
      setCells(result.success ? result.cells : []);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  const [originLabel, setOriginLabel] = useState("");
  const [searching, setSearching] = useState(false);
  const sequence = useRef(0);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { sequence.current++; pending.current?.abort(); }, []);
  const resetSearch = () => {
    pending.current?.abort();
    setPosition(null); setError(""); setLocating(false); setSearching(false);
    return ++sequence.current;
  };
  const choose = (match: AddressMatch) => {
    setOriginLabel(match.label); setPosition(match);
  };
  const searchAddress = async () => {
    const id = resetSearch();
    if (query.trim().length < 3) { setError("Indiquez une rue et une commune, ou un code postal."); return; }
    setSearching(true);
    const controller = new AbortController();
    pending.current = controller;
    const area = belgianLocality(query);
    const applyArea = () => { if (area) choose({ ...area, label: "le centre de " + area.label }); };
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    try {
      if (area && (/^\d{4}$/.test(query.trim()) || !/\d/.test(query))) { applyArea(); return; }
      const params = new URLSearchParams({ q: query.trim(), limit: "5", lang: "fr" });
      if (area) { params.set("lat", String(area.latitude)); params.set("lon", String(area.longitude)); }
      const response = await fetch("https://photon.komoot.io/api/?" + params, { signal: controller.signal, cache: "no-store", referrerPolicy: "no-referrer" });
      if (!response.ok) throw new Error();
      const found = addressMatches((await response.json()).features);
      if (id !== sequence.current) return;
      const near = area ? rankedCells(found, area).filter(m => m.distance !== null && m.distance < 15) : found;
      const first = near[0];
      // Equivalent points on the same street need no extra choice. For distant
      // homonyms ask for precision, or use an explicitly labelled locality centre.
      if (first && rankedCells(near, first).every(m => m.distance !== null && m.distance < 1)) choose(first);
      else if (area) applyArea();
      else setError(first ? "Plusieurs lieux portent ce nom. Ajoutez le code postal ou la commune à votre saisie." : "Lieu introuvable. Vérifiez la commune ou le code postal.");
    } catch {
      if (id === sequence.current) {
        if (area) applyArea();
        else setError("Recherche indisponible. Essayez un code postal belge ou utilisez votre position.");
      }
    } finally {
      window.clearTimeout(timeout);
      if (id === sequence.current) setSearching(false);
    }
  };
  const useLocation = () => {
    const id = resetSearch();
    if (!navigator.geolocation) { setError("La localisation est indisponible. Saisissez votre adresse."); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(result => {
      if (id !== sequence.current) return;
      setPosition({ latitude: result.coords.latitude, longitude: result.coords.longitude });
      setOriginLabel("votre position actuelle"); setLocating(false); setQuery("");
    }, () => {
      if (id !== sequence.current) return;
      setLocating(false); setError("Position indisponible. Vous pouvez saisir votre adresse.");
    }, { enableHighAccuracy: false, timeout: 9000, maximumAge: 120000 });
  };
  const visibleCells = useMemo(() => rankedCells(cells, position), [cells, position]);

  return <main className={styles.page}>
    <header className={styles.hero}>
      <div className={styles.heroTop}>
        <div className={styles.logo} aria-hidden="true"><Users size={21} /></div>
        <span className={styles.kicker}>Poimén · Cellules de maison</span>
      </div>
      <h1>Rejoignez une cellule de maison près de chez vous</h1>
      <p>Indiquez votre commune ou votre rue pour afficher les cellules les plus proches et envoyer une demande au pilote.</p>
      {!loading && cells.length > 0 && (
        <div className={styles.heroFacts}>
          <span><Users size={15} aria-hidden="true" />{cells.length} cellule{cells.length > 1 ? "s" : ""} ouverte{cells.length > 1 ? "s" : ""}</span>
          <span><CalendarDays size={15} aria-hidden="true" />Rencontres chaque jeudi à 19 h</span>
        </div>
      )}
    </header>
    <section className={styles.finder}>
      <div className={styles.finderTop}>
        <div>
          <span className={styles.kicker}>Localisation</span>
          <h2>Où habitez-vous ?</h2>
        </div>
        <button type="button" className={styles.locationButton} onClick={useLocation} disabled={locating}>
          <LocateFixed size={16} />{locating ? "Localisation…" : "Utiliser ma position"}
        </button>
      </div>
      <form className={styles.addressForm} onSubmit={event => { event.preventDefault(); void searchAddress(); }}>
        <label className={styles.search}>
          <Search size={18} aria-hidden="true" />
          <input aria-label="Adresse de départ" placeholder="Rue, commune ou code postal (ex. 1050 Ixelles)" maxLength={240} value={query} onChange={event => { resetSearch(); setQuery(event.target.value); }} />
        </label>
        <button type="submit" className={styles.primaryButton} disabled={searching || !query.trim()}>
          {searching ? "Recherche…" : "Trouver les cellules"}
        </button>
      </form>
      {position && <div role="status" className={styles.locationStatus}><ArrowDownUp size={15} aria-hidden="true" />Point de départ : {originLabel}</div>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.resultsHeading}>
        <div>
          <strong>{loading ? "Chargement des cellules…" : `${visibleCells.length} cellule${visibleCells.length === 1 ? "" : "s"}`}</strong>
          <span>{position ? "Les plus proches en premier" : "Saisissez votre commune pour classer par distance"}</span>
        </div>
        {!loading && visibleCells.length > 0 && (
          <div className={styles.viewToggle} role="group" aria-label="Mode d’affichage">
            <button type="button" aria-pressed={viewMode === "list"} className={viewMode === "list" ? styles.viewToggleActive : ""} onClick={() => setViewMode("list")}><List size={15} /> Liste</button>
            <button type="button" aria-pressed={viewMode === "map"} className={viewMode === "map" ? styles.viewToggleActive : ""} onClick={() => setViewMode("map")}><MapIcon size={15} /> Carte</button>
          </div>
        )}
      </div>
      {loading ? <PoimenLoader variant="section" label="Chargement des cellules…" /> : visibleCells.length === 0 ? <div className={styles.empty}><MapPin size={22} /><strong>Aucune cellule trouvée</strong><span>Aucune cellule n’est proposée pour le moment.</span></div> : viewMode === "map" ? (
        <CellulesMap
          mode="public"
          origin={position}
          cells={visibleCells.map(c => ({
            id: String(c.id || c.public_code),
            name: String(c.name || "Cellule"),
            city: c.city,
            meeting_area: c.meeting_area,
            latitude: c.latitude,
            longitude: c.longitude,
            public_code: c.public_code,
            distance: c.distance,
          }))}
        />
      ) : <div className={styles.cellList}>{visibleCells.map((cell, index) => {
        const churchName = Array.isArray(cell.churches) ? cell.churches[0]?.name : cell.churches?.name;
        const isClosest = Boolean(position && index === 0 && cell.distance !== null);
        return (
          <article className={`${styles.cellCard} ${isClosest ? styles.cellCardClosest : ""}`} key={cell.id}>
            <div className={styles.cellIcon} aria-hidden="true"><Users size={19} /></div>
            <div className={styles.cellInfo}>
              <div className={styles.cellTitleRow}>
                <h3>{cell.name}</h3>
                {isClosest && <span className={styles.closestTag}>La plus proche</span>}
              </div>
              <p><MapPin size={15} aria-hidden="true" />{[cell.meeting_area, cell.city].filter(Boolean).join(", ")}{churchName ? ` · ${churchName}` : ""}</p>
              {cell.meeting_day && <span className={styles.schedule}>Rencontre {cell.meeting_day}{cell.meeting_time ? ` à ${String(cell.meeting_time).slice(0, 5)}` : ""}</span>}
              {position && cell.localityEstimate && <span className={styles.description}>Position estimée au centre de {cell.localityEstimate}.</span>}
              {cell.description && <span className={styles.description}>{cell.description}</span>}
            </div>
            <div className={styles.cellAction}>
              {position && cell.distance === null && <span className={`${styles.distance} ${styles.distanceUnknown}`}>Distance non calculée</span>}
              {cell.distance !== null && <span className={styles.distance}>{cell.distance < 1 ? "moins de 1 km" : `${cell.distance.toLocaleString("fr-BE", { maximumFractionDigits: 1 })} km`}</span>}
              <Link href={`/cellules/${cell.public_code}?source=general_qr`}>Rejoindre la cellule <ArrowRight size={15} /></Link>
            </div>
          </article>
        );
      })}</div>}
      <p className={styles.privacy}>Poimén ne conserve pas votre adresse de recherche. Les distances sont calculées dans votre navigateur, à vol d’oiseau. Localités belges : <a href="https://www.geonames.org/">GeoNames</a> · Adresses : <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>.</p>
    </section>
    <footer className={styles.footer}>Une question ? Envoyez une demande au pilote de la cellule qui vous convient pour être recontacté.</footer>
  </main>;
}
