"use client";

import PoimenLogo from "@/components/brand/PoimenLogo";
import PoimenLoader from "@/components/brand/PoimenLoader";

import { useState, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Church, MapPin, Key, CheckCircle2, Loader2, AlertTriangle } from "lucide-react";
import { setupChurch } from "@/app/actions/church";

function SetupChurchContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get("token");

  const [step, setStep] = useState<"form" | "success">("form");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [church, setChurch] = useState({
    name: "",
    city: "",
    country: "Belgique",
    access_code: "",
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!church.name.trim()) {
      setError("Le nom de l'église est obligatoire.");
      return;
    }
    if (!church.city.trim()) {
      setError("La ville est obligatoire.");
      return;
    }

    setLoading(true);
    
    const res = await setupChurch(token || "", {
      name: church.name,
      city: church.city,
      country: church.country,
      access_code: church.access_code || undefined
    });

    if (!res.success || !res.church) {
      setError("Erreur : " + (res.error || "Impossible de configurer l'église."));
      setLoading(false);
      return;
    }

    setChurch(prev => ({ ...prev, access_code: res.church.access_code }));
    setStep("success");
    setLoading(false);
  };

  if (!token) {
    return (
      <div style={{ minHeight: "100dvh", background: "var(--bg)", color: "var(--cream)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
        <div className="glass" style={{ maxWidth: 450, padding: 40, textAlign: "center" }}>
          <AlertTriangle size={48} style={{ color: "var(--orange)", margin: "0 auto 20px" }} />
          <h2 style={{ fontSize: 22, fontWeight: 700, marginBottom: 12 }}>Lien invalide</h2>
          <p style={{ color: "var(--muted)", fontSize: 14, marginBottom: 24 }}>
            Ce lien d'invitation est invalide ou a expiré. Veuillez contacter l'administrateur pour obtenir un nouveau lien.
          </p>
          <button className="btn btn-primary" style={{ width: "100%", justifyContent: "center" }} onClick={() => router.push("/")}>
            Retour à l'accueil
          </button>
        </div>
      </div>
    );
  }

  if (step === "success") {
    return (
      <div style={{ minHeight: "100dvh", background: "var(--bg)", color: "var(--cream)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
        <div className="glass fade-in" style={{ maxWidth: 500, padding: 40, textAlign: "center", position: "relative" }}>
          <div style={{ width: 72, height: 72, borderRadius: "50%", background: "var(--green-bg)", border: "1.5px solid var(--green)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 24px" }}>
            <CheckCircle2 size={36} style={{ color: "var(--green)" }} />
          </div>
          
          <h2 style={{ fontSize: 26, fontWeight: 700, marginBottom: 8 }}>Église enregistrée</h2>
          <p style={{ color: "var(--muted)", fontSize: 15, marginBottom: 28 }}>
            <strong style={{ color: "var(--accent)" }}>{church.name}</strong> a été ajoutée avec succès à la plateforme Poimén.
          </p>

          <div style={{ background: "var(--surface-soft)", borderRadius: 12, padding: 24, marginBottom: 28, border: "1px solid var(--border)" }}>
            <p style={{ fontSize: 13, color: "var(--muted)", fontWeight: 650, marginBottom: 10 }}>Code d'accès de votre église</p>
            <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: 4, color: "var(--accent)", fontVariantNumeric: "tabular-nums" }}>
              {church.access_code}
            </div>
            <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 12 }}>
              Communiquez ce code à vos membres pour qu'ils puissent accéder à la plateforme.
            </p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <button 
              className="btn btn-primary" 
              style={{ width: "100%", justifyContent: "center", minHeight: 50 }} 
              onClick={() => router.push("/")}
            >
              Accéder à Poimén
            </button>
            <button 
              className="btn btn-subtle" 
              style={{ width: "100%", justifyContent: "center", minHeight: 46 }}
              onClick={() => {
                navigator.clipboard.writeText(church.access_code);
                setCopied(true);
                setTimeout(() => setCopied(false), 2500);
              }}
            >
              {copied ? "Code copié !" : "Copier le code d'accès"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100dvh", background: "var(--bg)", color: "var(--cream)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div className="glass fade-in" style={{ width: "100%", maxWidth: 520, padding: 36, position: "relative" }}>
        {/* Header */}
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          <div style={{ width: 60, height: 60, borderRadius: 16, background: "var(--tint)", border: "1px solid color-mix(in srgb, var(--accent) 25%, var(--border))", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--accent)", margin: "0 auto 16px" }}>
            <Church size={30} />
          </div>
          <h1 style={{ margin: "0 0 16px", lineHeight: 1 }}><PoimenLogo /></h1>
          <h2 style={{ fontSize: 22, fontWeight: 680, marginBottom: 8 }}>Enregistrez votre église</h2>
          <p style={{ fontSize: 14, color: "var(--muted)", lineHeight: 1.55 }}>
            Vous avez été invité à rejoindre la plateforme. Remplissez les informations ci-dessous pour configurer votre église.
          </p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div>
            <label style={{ fontSize: 13.5, fontWeight: 650, color: "var(--cream)", marginBottom: 6, display: "block" }}>
              Nom de l'église *
            </label>
            <input
              className="input"
              placeholder="ex : ICC Charleroi"
              value={church.name}
              onChange={e => setChurch({ ...church, name: e.target.value })}
              required
              style={{ minHeight: 48 }}
            />
          </div>

          <div className="form-grid-2">
            <div>
              <label style={{ fontSize: 13.5, fontWeight: 650, color: "var(--cream)", marginBottom: 6, display: "block" }}>
                Ville *
              </label>
              <div style={{ position: "relative" }}>
                <MapPin size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--muted)" }} />
                <input
                  className="input"
                  placeholder="Charleroi"
                  value={church.city}
                  onChange={e => setChurch({ ...church, city: e.target.value })}
                  required
                  style={{ paddingLeft: 38, minHeight: 48 }}
                />
              </div>
            </div>
            <div>
              <label style={{ fontSize: 13.5, fontWeight: 650, color: "var(--cream)", marginBottom: 6, display: "block" }}>
                Pays
              </label>
              <input
                className="input"
                value={church.country}
                onChange={e => setChurch({ ...church, country: e.target.value })}
                style={{ minHeight: 48 }}
              />
            </div>
          </div>

          <div>
            <label style={{ fontSize: 13.5, fontWeight: 650, color: "var(--cream)", marginBottom: 6, display: "block" }}>
              Code d'accès secret
            </label>
            <div style={{ position: "relative" }}>
              <Key size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--accent)" }} />
              <input
                className="input"
                placeholder="Laissez vide pour en générer un automatiquement"
                value={church.access_code}
                onChange={e => setChurch({ ...church, access_code: e.target.value.toUpperCase() })}
                style={{ paddingLeft: 38, minHeight: 48, letterSpacing: 1.5 }}
              />
            </div>
            <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 6, lineHeight: 1.5 }}>
              Ce code sera demandé à vos membres pour accéder à la plateforme. S'il est laissé vide, il sera généré automatiquement.
            </p>
          </div>

          {error && (
            <div style={{ background: "var(--red-bg)", border: "1px solid color-mix(in srgb, var(--red) 32%, var(--border))", borderRadius: 10, padding: "12px 16px", color: "var(--red)", fontSize: 13.5, fontWeight: 550 }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: "100%", minHeight: 50, justifyContent: "center", fontSize: 15, fontWeight: 680, marginTop: 6 }}
            disabled={loading}
          >
            {loading ? <Loader2 className="animate-spin" size={20} /> : "Enregistrer mon église"}
          </button>
        </form>

        <p style={{ fontSize: 12.5, color: "var(--muted)", textAlign: "center", marginTop: 22 }}>
          En enregistrant votre église, vous rejoignez l'espace pastoral Poimén.
        </p>
      </div>

      <style jsx global>{`
        .animate-spin { animation: spin 1s linear infinite; }
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}

export default function SetupChurchPage() {
  return (
    <Suspense fallback={
      <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <PoimenLoader variant="page" label="Chargement de l’installation…" />
      </div>
    }>
      <SetupChurchContent />
    </Suspense>
  );
}
