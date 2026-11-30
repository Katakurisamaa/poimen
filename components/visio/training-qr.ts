import { useEffect, useState, useSyncExternalStore } from "react";
import { trainingUrl } from "@/lib/visio-training";

const subscribe = () => () => {};
const readOrigin = () => window.location.origin;
const readServerOrigin = () => "";

export function useTrainingLinks(roomName: string, trainingId: string) {
  const origin = useSyncExternalStore(subscribe, readOrigin, readServerOrigin);
  return {
    participant: trainingUrl(roomName, trainingId, origin),
    projection: trainingUrl(roomName, trainingId, origin, true),
    local: !!origin && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname),
  };
}

export function useTrainingQr(url: string) {
  const [result, setResult] = useState<{ url: string; image: string | null }>();
  useEffect(() => {
    if (!url.startsWith("http")) return;
    let current = true;
    void (async () => {
      try {
        const { default: QRCode } = await import("qrcode");
        const image = await QRCode.toDataURL(url, { width: 380, margin: 3, errorCorrectionLevel: "M" });
        if (current) setResult({ url, image });
      } catch {
        if (current) setResult({ url, image: null });
      }
    })();
    return () => { current = false; };
  }, [url]);
  return result?.url === url ? result.image : undefined;
}
