import { ImageResponse } from "next/og";
import { POIMEN_P_MARK, POIMEN_P_VIEWBOX } from "@/lib/brand";

export const alt = "Poimén — Invités de la famille de service";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ display: "flex", position: "relative", width: "100%", height: "100%", overflow: "hidden", background: "linear-gradient(135deg, #0b0f17 0%, #111927 64%, #182130 100%)", color: "#f4eee3", fontFamily: "Arial, sans-serif" }}>
        <div style={{ position: "absolute", width: 580, height: 580, borderRadius: 290, border: "1px solid rgba(212,175,55,0.12)", right: -120, top: -180 }} />
        <div style={{ position: "absolute", width: 410, height: 410, borderRadius: 205, border: "1px solid rgba(212,175,55,0.15)", right: -35, top: -95 }} />
        <div style={{ display: "flex", flexDirection: "column", width: "100%", padding: "50px 70px" }}>
          <header style={{ display: "flex", alignItems: "center", height: 58 }}>
            <svg width="42" height="52" viewBox={POIMEN_P_VIEWBOX} fill="none">
              <path d={POIMEN_P_MARK} stroke="#d4af37" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span style={{ marginLeft: -4, color: "#f4eee3", fontSize: 42, fontWeight: 700, letterSpacing: -2 }}>oimén</span>
          </header>
          <main style={{ display: "flex", flexDirection: "column", width: 900, alignSelf: "center", marginTop: 58 }}>
            <span style={{ color: "#e7c77e", fontSize: 15, fontWeight: 800, letterSpacing: 2 }}>MINISTÈRE DE L’INTÉGRATION</span>
            <h1 style={{ margin: "17px 0 13px", color: "#f4eee3", fontSize: 68, lineHeight: 1.05, letterSpacing: -3, fontWeight: 700 }}>Invités du dimanche</h1>
            <p style={{ maxWidth: 730, margin: 0, color: "#c7d0dc", fontSize: 25, lineHeight: 1.45 }}>Fiches d’accueil et compte rendu de la famille de service.</p>
            <div style={{ display: "flex", alignItems: "center", gap: 11, alignSelf: "flex-start", marginTop: 34, padding: "12px 17px", borderRadius: 999, border: "1px solid #354153", backgroundColor: "#192230", color: "#f4eee3", fontSize: 16, fontWeight: 650 }}>
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#e7c77e" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4.5" width="18" height="17" rx="2.5" /><path d="M8 2.5v4M16 2.5v4M3 9h18M7.5 13h2M14.5 13h2M7.5 17h2" />
              </svg>
              Accès partagé à la famille de service
            </div>
          </main>
          <footer style={{ display: "flex", justifyContent: "space-between", marginTop: "auto", color: "#9caabd", fontSize: 14 }}>
            <span>Consultation des fiches · Compte rendu PDF</span>
            <span style={{ color: "#e7c77e", fontWeight: 700 }}>Poimén</span>
          </footer>
        </div>
      </div>
    ),
    { ...size }
  );
}
