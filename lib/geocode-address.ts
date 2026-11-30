import { belgianLocality } from "./belgian-locality";
import { addressMatches, rankedCells, type AddressMatch } from "./cellules-proximity";

export type GeocodeResult =
  | { ok: true; match: AddressMatch; approximate: boolean }
  | { ok: false; error: string };

/**
 * Resolves a commune, postal code, or street address into geographic coordinates.
 * Uses local Belgian locality data first for instant offline resolution, and falls
 * back to Photon/OpenStreetMap for street addresses and non-Belgian locations.
 */
export async function geocodeAddressQuery(rawQuery: string, signal?: AbortSignal): Promise<GeocodeResult> {
  const query = String(rawQuery || "").trim();
  if (query.length < 3) {
    return { ok: false, error: "Indiquez au moins une commune, un code postal ou une rue." };
  }

  const area = belgianLocality(query);
  const areaResult = (): GeocodeResult | null =>
    area ? { ok: true, match: { latitude: area.latitude, longitude: area.longitude, label: area.label }, approximate: true } : null;

  // Instant local lookup for Belgian 4-digit postal code or commune name (with or without postcode, no street detail)
  const withoutPostcode = query.replace(/\b\d{4}\b/g, "").trim();
  const hasStreetDetail = /\d/.test(withoutPostcode) ||
    /\b(rue|avenue|av\.?|boulevard|bd\.?|chauss[eé]e|place|clos|dr[eè]ve|all[eé]e|impasse|square|chemin|quai|straat|laan|plein)\b/i.test(withoutPostcode);
  if (area && !hasStreetDetail) {
    return areaResult()!;
  }

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  const timeout = typeof window !== "undefined" ? window.setTimeout(() => controller.abort(), 9000) : null;

  try {
    const params = new URLSearchParams({ q: query, limit: "5", lang: "fr" });
    if (area) {
      params.set("lat", String(area.latitude));
      params.set("lon", String(area.longitude));
    }
    const response = await fetch("https://photon.komoot.io/api/?" + params, {
      signal: controller.signal,
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) throw new Error("geocode_http_error");
    const json = await response.json();
    const found = addressMatches(json?.features);
    const near = area ? rankedCells(found, area).filter(m => m.distance !== null && m.distance < 15) : found;
    const first = near[0];

    if (first && rankedCells(near, first).every(m => m.distance !== null && m.distance < 1)) {
      return { ok: true, match: first, approximate: false };
    }
    const fallback = areaResult();
    if (fallback) return fallback;
    if (first) {
      return {
        ok: false,
        error: "Plusieurs lieux portent ce nom. Ajoutez le code postal ou la commune.",
      };
    }
    return { ok: false, error: "Adresse introuvable. Vérifiez l’orthographe ou ajoutez le code postal." };
  } catch {
    if (signal?.aborted) return { ok: false, error: "" };
    const fallback = areaResult();
    if (fallback) return fallback;
    return {
      ok: false,
      error: "Impossible de localiser cette adresse. Essayez un code postal (ex. 1050) ou choisissez dans la liste.",
    };
  } finally {
    if (timeout !== null && typeof window !== "undefined") window.clearTimeout(timeout);
    signal?.removeEventListener("abort", onAbort);
  }
}
