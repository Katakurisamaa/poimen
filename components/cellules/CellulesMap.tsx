"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, LocateFixed, MapPin, Minus, Plus, RotateCcw, Users } from "lucide-react";
import { isPoint, type Point } from "@/lib/cellules-proximity";
import styles from "./CellulesMap.module.css";

export interface MapCellItem {
  id: string;
  name: string;
  city?: string;
  meeting_area?: string;
  latitude?: number | null;
  longitude?: number | null;
  public_code?: string;
  distance?: number | null;
  activeCount?: number;
  capacity?: number;
  pendingCount?: number;
  hasPilot?: boolean;
  subtitle?: string;
}

const TILE_SIZE = 256;

function latLngToWorld(lat: number, lng: number, zoom: number) {
  const sin = Math.sin((lat * Math.PI) / 180);
  const clampedSin = Math.min(Math.max(sin, -0.9999), 0.9999);
  const scale = TILE_SIZE * 2 ** zoom;
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + clampedSin) / (1 - clampedSin)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldToLatLng(x: number, y: number, zoom: number) {
  const scale = TILE_SIZE * 2 ** zoom;
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat: Math.max(-85, Math.min(85, lat)), lng };
}

function computeInitialView(points: Point[]): { center: Point; zoom: number } {
  if (!points.length) {
    // Default centered on Belgium
    return { center: { latitude: 50.85, longitude: 4.35 }, zoom: 10 };
  }
  if (points.length === 1) {
    return { center: points[0], zoom: 12 };
  }
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of points) {
    if (p.latitude < minLat) minLat = p.latitude;
    if (p.latitude > maxLat) maxLat = p.latitude;
    if (p.longitude < minLng) minLng = p.longitude;
    if (p.longitude > maxLng) maxLng = p.longitude;
  }
  const center = { latitude: (minLat + maxLat) / 2, longitude: (minLng + maxLng) / 2 };
  const latSpan = Math.max(0.015, maxLat - minLat);
  const lngSpan = Math.max(0.015, maxLng - minLng);
  const maxSpan = Math.max(latSpan * 1.4, lngSpan);
  let zoom = 13;
  if (maxSpan > 4) zoom = 7;
  else if (maxSpan > 2) zoom = 8;
  else if (maxSpan > 1) zoom = 9;
  else if (maxSpan > 0.45) zoom = 10;
  else if (maxSpan > 0.2) zoom = 11;
  else if (maxSpan > 0.08) zoom = 12;
  return { center, zoom };
}

export default function CellulesMap({
  cells,
  origin,
  mode = "dashboard",
  onSelectCell,
}: {
  cells: MapCellItem[];
  origin?: Point | null;
  mode?: "dashboard" | "public";
  onSelectCell?: (cellId: string) => void;
}) {
  const locatedCells = useMemo(
    () => cells.filter(c => isPoint(c.latitude, c.longitude)),
    [cells],
  );
  const unlocatedCells = useMemo(
    () => cells.filter(c => !isPoint(c.latitude, c.longitude)),
    [cells],
  );

  const allPoints = useMemo(() => {
    const pts: Point[] = locatedCells.map(c => ({ latitude: c.latitude!, longitude: c.longitude! }));
    if (origin && isPoint(origin.latitude, origin.longitude)) pts.push(origin);
    return pts;
  }, [locatedCells, origin]);

  const initial = useMemo(() => computeInitialView(allPoints), [allPoints]);
  const initialKey = `${initial.center.latitude.toFixed(4)}:${initial.center.longitude.toFixed(4)}:${initial.zoom}`;
  const [viewOverride, setViewOverride] = useState<{ key: string; center: Point; zoom: number } | null>(null);
  const center = viewOverride?.key === initialKey ? viewOverride.center : initial.center;
  const zoom = viewOverride?.key === initialKey ? viewOverride.zoom : initial.zoom;
  const setCenter = useCallback(
    (nextCenter: Point) => setViewOverride(cur => ({ key: initialKey, center: nextCenter, zoom: cur?.key === initialKey ? cur.zoom : initial.zoom })),
    [initial.zoom, initialKey],
  );
  const setZoom = useCallback(
    (updater: (z: number) => number) => setViewOverride(cur => {
      const currentZoom = cur?.key === initialKey ? cur.zoom : initial.zoom;
      const currentCenter = cur?.key === initialKey ? cur.center : initial.center;
      return { key: initialKey, center: currentCenter, zoom: updater(currentZoom) };
    }),
    [initial.center, initial.zoom, initialKey],
  );
  const [selectedId, setSelectedId] = useState<string>("");
  const [size, setSize] = useState({ width: 760, height: 420 });
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; startWorld: { x: number; y: number } } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    update();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(el);
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  const resetView = useCallback(() => {
    setViewOverride(null);
  }, []);

  const centerWorld = useMemo(
    () => latLngToWorld(center.latitude, center.longitude, zoom),
    [center.latitude, center.longitude, zoom],
  );

  const project = useCallback(
    (lat: number, lng: number) => {
      const pt = latLngToWorld(lat, lng, zoom);
      return {
        x: pt.x - centerWorld.x + size.width / 2,
        y: pt.y - centerWorld.y + size.height / 2,
      };
    },
    [centerWorld.x, centerWorld.y, size.height, size.width, zoom],
  );

  const tiles = useMemo(() => {
    const maxIndex = 2 ** zoom;
    const minTileX = Math.floor((centerWorld.x - size.width / 2) / TILE_SIZE);
    const maxTileX = Math.floor((centerWorld.x + size.width / 2) / TILE_SIZE);
    const minTileY = Math.max(0, Math.floor((centerWorld.y - size.height / 2) / TILE_SIZE));
    const maxTileY = Math.min(maxIndex - 1, Math.floor((centerWorld.y + size.height / 2) / TILE_SIZE));
    const items: { key: string; url: string; left: number; top: number }[] = [];
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      const wrappedX = ((tx % maxIndex) + maxIndex) % maxIndex;
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        items.push({
          key: `${zoom}-${tx}-${ty}`,
          url: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${ty}.png`,
          left: tx * TILE_SIZE - centerWorld.x + size.width / 2,
          top: ty * TILE_SIZE - centerWorld.y + size.height / 2,
        });
      }
    }
    return items;
  }, [centerWorld.x, centerWorld.y, size.height, size.width, zoom]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button, a")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      active: true,
      startX: event.clientX,
      startY: event.clientY,
      startWorld: { ...centerWorld },
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current?.active) return;
    const dx = event.clientX - dragRef.current.startX;
    const dy = event.clientY - dragRef.current.startY;
    const next = worldToLatLng(dragRef.current.startWorld.x - dx, dragRef.current.startWorld.y - dy, zoom);
    setCenter({ latitude: next.lat, longitude: next.lng });
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.active) {
      dragRef.current.active = false;
      try { event.currentTarget.releasePointerCapture(event.pointerId); } catch {}
    }
  };

  const selectedCell = locatedCells.find(c => c.id === selectedId) || null;
  const originPoint = origin && isPoint(origin.latitude, origin.longitude) ? project(origin.latitude, origin.longitude) : null;

  return (
    <div className={styles.wrap}>
      <div
        ref={containerRef}
        className={styles.viewport}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        role="region"
        aria-label="Carte des zones approximatives des cellules de maison"
      >
        <div className={styles.tileLayer} aria-hidden="true">
          {tiles.map(tile => (
            <img
              key={tile.key}
              src={tile.url}
              alt=""
              className={styles.tile}
              style={{ left: `${tile.left}px`, top: `${tile.top}px` }}
              draggable={false}
              loading="lazy"
            />
          ))}
        </div>

        <div className={styles.pinLayer}>
          {originPoint && (
            <div
              className={styles.originMarker}
              style={{ left: `${originPoint.x}px`, top: `${originPoint.y}px` }}
              title="Votre point de départ"
            >
              <LocateFixed size={15} />
            </div>
          )}

          {locatedCells.map(cell => {
            const pos = project(cell.latitude!, cell.longitude!);
            const isSelected = selectedId === cell.id;
            const warn = mode === "dashboard" && cell.hasPilot === false;
            return (
              <button
                key={cell.id}
                type="button"
                className={`${styles.pin} ${isSelected ? styles.pinSelected : ""} ${warn ? styles.pinWarn : ""}`}
                style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
                aria-label={`${cell.name}${cell.city ? `, ${cell.city}` : ""}`}
                aria-pressed={isSelected}
                onClick={() => setSelectedId(current => (current === cell.id ? "" : cell.id))}
              >
                <span className={styles.pinDot}><MapPin size={14} /></span>
                <span className={styles.pinLabel}>{cell.name}</span>
              </button>
            );
          })}
        </div>

        <div className={styles.controls} role="group" aria-label="Contrôles de la carte">
          <button type="button" onClick={() => setZoom(z => Math.min(15, z + 1))} aria-label="Zoomer"><Plus size={16} /></button>
          <button type="button" onClick={() => setZoom(z => Math.max(6, z - 1))} aria-label="Dézoomer"><Minus size={16} /></button>
          <button type="button" onClick={resetView} aria-label="Recentrer la carte"><RotateCcw size={15} /></button>
        </div>

        {selectedCell && (
          <div className={styles.card}>
            <div className={styles.cardInfo}>
              <strong>{selectedCell.name}</strong>
              <small>
                {[selectedCell.meeting_area, selectedCell.city].filter(Boolean).join(", ") || "Zone approximative"}
                {selectedCell.distance != null && (
                  <> · {selectedCell.distance < 1 ? "< 1 km" : `${selectedCell.distance.toLocaleString("fr-BE", { maximumFractionDigits: 1 })} km`}</>
                )}
              </small>
              {mode === "dashboard" && (
                <div className={styles.cardMeta}>
                  <span><Users size={12} /> {selectedCell.activeCount ?? 0}{selectedCell.capacity ? `/${selectedCell.capacity}` : ""} membres</span>
                  {(selectedCell.pendingCount ?? 0) > 0 && <span className={styles.cardPending}>{selectedCell.pendingCount} à traiter</span>}
                  {selectedCell.hasPilot === false && <span className={styles.cardWarn}>Sans pilote</span>}
                </div>
              )}
            </div>
            {mode === "public" && selectedCell.public_code ? (
              <Link className={styles.cardAction} href={`/cellules/${selectedCell.public_code}?source=general_qr`}>
                Demander <ArrowRight size={14} />
              </Link>
            ) : onSelectCell ? (
              <button type="button" className={styles.cardAction} onClick={() => onSelectCell(selectedCell.id)}>
                Ouvrir <ArrowRight size={14} />
              </button>
            ) : null}
          </div>
        )}

        <span className={styles.attribution}>
          Zones approximatives · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
        </span>
      </div>

      {unlocatedCells.length > 0 && (
        <div className={styles.unlocated}>
          <span>
            {unlocatedCells.length} cellule{unlocatedCells.length > 1 ? "s" : ""} sans position GPS sur la carte :
          </span>
          <div>
            {unlocatedCells.map(cell => (
              mode === "public" && cell.public_code ? (
                <Link key={cell.id} href={`/cellules/${cell.public_code}?source=general_qr`}>{cell.name}{cell.city ? ` (${cell.city})` : ""}</Link>
              ) : (
                <button key={cell.id} type="button" onClick={() => onSelectCell?.(cell.id)}>{cell.name}{cell.city ? ` (${cell.city})` : ""}</button>
              )
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
