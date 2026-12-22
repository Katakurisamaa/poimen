// Both the browser bundle and the version endpoint use the same build-time value.
export const installedVersion = process.env.POIMEN_BUILD_ID || "dev";
export const checkInterval = 15 * 60 * 1000;
const snoozeDelay = 4 * 60 * 60 * 1000;

export async function fetchLatestVersion(signal: AbortSignal): Promise<string> {
  const response = await fetch("/api/version", {
    cache: "no-store",
    redirect: "error",
    signal,
  });
  if (!response.ok) throw new Error("Version indisponible");
  const { version } = await response.json();
  if (typeof version !== "string" || !/^(?:dev|[a-zA-Z0-9_-]{12})$/.test(version)) {
    throw new Error("Version invalide");
  }
  return version;
}

export function isPostponed(version: string, deferred: { version: string; at: number } | null) {
  return deferred?.version === version && Date.now() - deferred.at < snoozeDelay;
}

export function isCallPage(pathname: string) {
  return /\/(visio|formation)(?:\/|$)/.test(pathname);
}
