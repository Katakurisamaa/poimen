const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_UUID_RE = /^[A-Za-z0-9_-]{22}$/;

/**
 * Losslessly compresses a 36-char UUID into a 22-char base64url string.
 * Non-UUID identifiers are returned trimmed as-is.
 */
export function encodeUuidShort(value: string): string {
  const clean = (value || "").trim();
  if (!UUID_RE.test(clean)) return clean;
  const hex = clean.replace(/-/g, "");
  let binary = "";
  for (let i = 0; i < 32; i += 2) {
    binary += String.fromCharCode(Number.parseInt(hex.slice(i, i + 2), 16));
  }
  const b64 = typeof btoa === "function"
    ? btoa(binary)
    : Buffer.from(hex, "hex").toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * Restores a 22-char base64url short UUID back to canonical lowercase UUID format.
 * Also accepts an already-canonical UUID or arbitrary non-UUID ID safely.
 */
export function decodeUuidShort(value: string): string {
  const clean = (value || "").trim();
  if (UUID_RE.test(clean)) return clean.toLowerCase();
  if (!SHORT_UUID_RE.test(clean)) return clean;
  try {
    const padded = clean.replace(/-/g, "+").replace(/_/g, "/") + "==";
    let hex = "";
    if (typeof atob === "function") {
      const binary = atob(padded);
      if (binary.length !== 16) return clean;
      for (let i = 0; i < 16; i++) {
        hex += binary.charCodeAt(i).toString(16).padStart(2, "0");
      }
    } else {
      const buf = Buffer.from(padded, "base64");
      if (buf.length !== 16) return clean;
      hex = buf.toString("hex");
    }
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  } catch {
    return clean;
  }
}

export function cleanOrigin(origin?: string): string {
  return (origin || "").replace(/\/+$/, "");
}

/** Public guest arrival form: /i/<22-char-churchId> */
export function shortInviteUrl(churchId: string, origin = ""): string {
  const base = cleanOrigin(origin);
  return `${base}/i/${encodeURIComponent(encodeUuidShort(churchId))}`;
}

/** Public Salon Lounge reception form: /l/<22-char-churchId> */
export function shortSalonLoungeUrl(churchId: string, origin = ""): string {
  const base = cleanOrigin(origin);
  return `${base}/l/${encodeURIComponent(encodeUuidShort(churchId))}`;
}

/** House cells directory / specific cell / pilot login: /c, /c/<code>, /c/in */
export function shortCellulesUrl(origin = "", code?: string): string {
  const base = cleanOrigin(origin);
  if (code) return `${base}/c/${encodeURIComponent(code.trim())}`;
  return `${base}/c`;
}

export function shortCellulesLoginUrl(origin = ""): string {
  return `${cleanOrigin(origin)}/c/in`;
}

/** Church admin setup invite: /e/<token> */
export function shortChurchSetupUrl(token: string, origin = ""): string {
  return `${cleanOrigin(origin)}/e/${encodeURIComponent(token.trim())}`;
}

/** Service & Culte portal (Planning / Positionnement / CR Culte): /p#<t>, /p?pos#<t>, /p?cr#<t> */
export function shortServicePortalUrl(
  token: string,
  tab: "planning" | "positionnement" | "cr_culte" = "planning",
  origin = ""
): string {
  const base = cleanOrigin(origin);
  const q = tab === "positionnement" ? "?pos" : tab === "cr_culte" ? "?cr" : "";
  return `${base}/p${q}#${token.trim()}`;
}

/** Counselor follow-up portal: /s#<token> */
export function shortFollowupPortalUrl(token: string, origin = ""): string {
  return `${cleanOrigin(origin)}/s#${token.trim()}`;
}

/** Direct guest follow-up link for WhatsApp reminders: /g or /g/<22-char-id> */
export function shortGuestFollowupUrl(guestId?: string, origin = ""): string {
  const base = cleanOrigin(origin);
  if (guestId) return `${base}/g/${encodeURIComponent(encodeUuidShort(guestId))}`;
  return `${base}/g`;
}

/** Public visio room link: /v/<room>[?n=...&t=...] */
export function shortVisioUrl(
  roomName: string,
  options?: { origin?: string; name?: string; title?: string }
): string {
  const base = cleanOrigin(options?.origin);
  const params = new URLSearchParams();
  if (options?.name?.trim()) params.set("n", options.name.trim());
  if (options?.title?.trim()) params.set("t", options.title.trim());
  const qs = params.toString();
  return `${base}/v/${encodeURIComponent(roomName.trim())}${qs ? `?${qs}` : ""}`;
}

/** Interactive training QR / link: /q/<room>/<22-char-trainingId>[?p=1] */
export function shortTrainingUrl(
  room: string,
  trainingId: string,
  origin = "",
  projection = false
): string {
  const base = cleanOrigin(origin);
  return `${base}/q/${encodeURIComponent(room.trim())}/${encodeURIComponent(encodeUuidShort(trainingId))}${projection ? "?p=1" : ""}`;
}
