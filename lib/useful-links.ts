export type UsefulLinkAudience = "guests" | "team";

export interface CustomUsefulLinkItem {
  id: string;
  label: string;
  url: string;
  audience: UsefulLinkAudience;
}

export interface ShareableUsefulLink {
  id: string;
  label: string;
  url: string;
  audience: UsefulLinkAudience;
  note?: string;
}

export const DEFAULT_CHURCH_USEFUL_LINKS: ReadonlyArray<CustomUsefulLinkItem> = [
  { id: "salon-lounge", label: "Salon Lounge", url: "", audience: "guests" },
  { id: "pcnc", label: "Inscriptions au PCNC en ligne", url: "", audience: "guests" },
  { id: "rdv-pastoral", label: "Rendez-vous pastoraux", url: "", audience: "guests" },
  { id: "bapteme", label: "Baptême", url: "", audience: "guests" },
  { id: "servir", label: "Je désire servir", url: "", audience: "guests" },
];

/**
 * Cleans a user-pasted URL and blocks unsafe protocols.
 * Returns "" if empty or invalid.
 */
export function normalizeUsefulUrl(raw?: string | null): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  if (/^(?:javascript|data|vbscript):/i.test(trimmed)) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(?:\/.*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return "";
}

export function sanitizeCustomUsefulLinks(raw: unknown): CustomUsefulLinkItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const cleaned: CustomUsefulLinkItem[] = [];
  for (const item of raw.slice(0, 40)) {
    const label = typeof item?.label === "string" ? item.label.trim().slice(0, 120) : "";
    if (!label) continue;
    const rawId = typeof item?.id === "string" ? item.id.trim().slice(0, 60) : "";
    const id = rawId && !seen.has(rawId) ? rawId : `link-${cleaned.length + 1}`;
    seen.add(id);
    const rawUrl = typeof item?.url === "string" ? item.url.trim().slice(0, 600) : "";
    const url = rawUrl ? normalizeUsefulUrl(rawUrl) : "";
    const audience: UsefulLinkAudience = item?.audience === "team" ? "team" : "guests";
    cleaned.push({ id, label, url, audience });
  }
  return cleaned;
}

export function buildUsefulLinksWhatsAppMessage(params: {
  churchName?: string | null;
  heading?: string;
  items: ReadonlyArray<ShareableUsefulLink>;
  closing?: string;
}): string {
  const validItems = params.items.filter(item => Boolean(item.label.trim()) && Boolean(item.url.trim()));
  if (validItems.length === 0) return "";

  const cleanChurch = (params.churchName || "").trim();
  const titleBase = (params.heading || "LIENS UTILES").trim().toUpperCase();
  const header = cleanChurch ? `📌 *${titleBase} — ${cleanChurch.toUpperCase()}*` : `📌 *${titleBase}*`;

  const blocks = validItems.map(item => {
    const cleanLabel = item.label.trim().replace(/\*/g, "");
    const noteLine = item.note?.trim() ? `\n_${item.note.trim()}_` : "";
    return `🔹 *${cleanLabel}*\n${item.url.trim()}${noteLine}`;
  });

  const closing = params.closing === undefined ? "_Demeurez abondamment bénis ✨_" : params.closing.trim();
  return [header, "", blocks.join("\n\n"), ...(closing ? ["", closing] : [])].join("\n");
}
