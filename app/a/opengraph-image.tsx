import { ImageResponse } from "next/og";
import { POIMEN_P_MARK, POIMEN_P_VIEWBOX } from "@/lib/brand";

export const alt = "Poimén — Mes affectations";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          position: "relative",
          width: "100%",
          height: "100%",
          overflow: "hidden",
          background: "linear-gradient(135deg, #0c1314 0%, #112221 62%, #153430 100%)",
          color: "#edf5f4",
          fontFamily: "Arial, sans-serif",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", width: "100%", padding: "34px 70px 36px" }}>
          <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 58 }}>
            <div style={{ display: "flex", alignItems: "center", height: 52 }}>
              <svg width="42" height="52" viewBox={POIMEN_P_VIEWBOX} fill="none">
                <path d={POIMEN_P_MARK} stroke="#6cd0be" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span style={{ marginLeft: -4, color: "#edf5f4", fontSize: 42, fontWeight: 700, letterSpacing: -2 }}>oimén</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 15px", borderRadius: 16, border: "1px solid #283a3e", backgroundColor: "#141e20", color: "#b6cbc8", fontSize: 14, fontWeight: 600 }}>
              <span style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 28, height: 28, borderRadius: 10, backgroundColor: "#173532" }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#6cd0be" strokeWidth="1.8" strokeLinecap="round">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
                </svg>
              </span>
              Clair
            </div>
          </header>

          <main style={{ display: "flex", flexDirection: "column", width: 880, alignSelf: "center", marginTop: 30 }}>
            <span style={{ color: "#6cd0be", fontSize: 15, fontWeight: 700 }}>Accès partagé par l’équipe d’intégration</span>
            <h1 style={{ margin: "12px 0 8px", color: "#edf5f4", fontSize: 58, lineHeight: 1.08, letterSpacing: -2.5, fontWeight: 700 }}>Mes affectations</h1>
            <p style={{ maxWidth: 760, margin: 0, color: "#b6cbc8", fontSize: 21, lineHeight: 1.45 }}>
              Choisissez votre nom pour consulter les personnes qui vous ont été confiées.
            </p>

            <div style={{ display: "flex", alignItems: "center", alignSelf: "flex-start", gap: 10, marginTop: 21, padding: "10px 15px", borderRadius: 999, border: "1px solid #283a3e", backgroundColor: "#141e20", color: "#edf5f4", fontSize: 14, fontWeight: 650 }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#6cd0be" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4.5" width="18" height="17" rx="2.5" />
                <path d="M8 2.5v4M16 2.5v4M3 9h18M7.5 13h2M14.5 13h2M7.5 17h2" />
              </svg>
              Période d’arrivée partagée
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 30, padding: 18, borderRadius: 19, border: "1px solid #283a3e", backgroundColor: "#141e20", boxShadow: "0 18px 45px rgba(0,0,0,.22)" }}>
              <span style={{ color: "#edf5f4", fontSize: 15, fontWeight: 700 }}>Votre nom</span>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 54, padding: "0 15px", borderRadius: 12, border: "1px solid #355054", backgroundColor: "#0f1719", color: "#839c98", fontSize: 15 }}>
                Sélectionnez votre nom
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6cd0be" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </div>
              <span style={{ color: "#839c98", fontSize: 13 }}>Consultation en lecture seule · Sans connexion à un compte</span>
            </div>

            <footer style={{ display: "flex", justifyContent: "space-between", marginTop: 18, color: "#839c98", fontSize: 13 }}>
              <span>Les fiches sont filtrées par date d’arrivée.</span>
              <span style={{ color: "#6cd0be", fontWeight: 700 }}>Poimén · Intégration</span>
            </footer>
          </main>
        </div>
      </div>
    ),
    { ...size }
  );
}
