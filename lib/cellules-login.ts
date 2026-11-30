const CELLULES_AUTH_DOMAIN = "auth.poimen.app";

/** A Cellules-only Supabase identity derived from the person's contact email. */
export function cellulesAuthEmail(contactEmail: string) {
  const normalizedEmail = String(contactEmail || "").trim().toLowerCase();
  let hash = BigInt("14695981039346656037");
  for (const character of normalizedEmail) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(character.codePointAt(0) || 0)) * BigInt("1099511628211"));
  }
  return `cellules-${hash.toString(36)}@${CELLULES_AUTH_DOMAIN}`;
}
