export type Point = { latitude: number; longitude: number };
export type AddressMatch = Point & { label: string };

export function isPoint(latitude: unknown, longitude: unknown) {
  return typeof latitude === "number" && Number.isFinite(latitude) && Math.abs(latitude) <= 90
    && typeof longitude === "number" && Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}

export function addressMatches(features: unknown): AddressMatch[] {
  if (!Array.isArray(features)) return [];
  const matches: AddressMatch[] = [];
  for (const f of features) {
    if (f?.geometry?.type !== "Point" || !Array.isArray(f.geometry.coordinates)) continue;
    const [longitude, latitude] = f.geometry.coordinates;
    if (!isPoint(latitude, longitude)) continue;
    const p = f.properties || {};
    const label = [...new Set([p.street || p.name, p.housenumber, p.postcode, p.city || p.district, p.country].filter(Boolean))].join(", ");
    if (label && !matches.some(m => m.label === label && m.longitude === longitude && m.latitude === latitude)) matches.push({ latitude, longitude, label });
  }
  return matches;
}

export function rankedCells<T extends { latitude?: number | null; longitude?: number | null; name?: string }>(cells: T[], origin: Point | null) {
  const rad = Math.PI / 180;
  return cells.map(cell => {
    let distance: number | null = null;
    if (origin && isPoint(cell.latitude, cell.longitude)) {
      const h = Math.sin((cell.latitude! - origin.latitude) * rad / 2) ** 2 + Math.cos(origin.latitude * rad) * Math.cos(cell.latitude! * rad) * Math.sin((cell.longitude! - origin.longitude) * rad / 2) ** 2;
      distance = 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
    }
    return { ...cell, distance };
  }).sort((a,b) => (a.distance ?? Infinity) - (b.distance ?? Infinity) || (a.name || "").localeCompare(b.name || "", "fr"));
}
