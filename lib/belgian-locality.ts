import localities from "./be-localities.json";

const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const rows = localities.map(([code, name, latitude, longitude]) => ({ code: String(code), name: String(name), key: normalize(String(name)), latitude: Number(latitude), longitude: Number(longitude) }));

// A shared postcode alone is not enough to identify a particular village.
export function belgianLocality(input: string) {
  const key = normalize(input);
  if (!key) return null;
  const code = key.match(/\b\d{4}\b/)?.[0];
  const pool = code ? rows.filter(row => row.code === code) : rows;
  const named = pool.filter(row => code ? (" " + key + " ").includes(" " + row.key + " ") : row.key === key);
  const candidates = named.length ? named : code ? pool : [];
  const first = candidates[0];
  if (!first || candidates.some(r => r.latitude !== first.latitude || r.longitude !== first.longitude)) return null;
  return { latitude:first.latitude, longitude:first.longitude, label:first.code + " " + first.name };
}
