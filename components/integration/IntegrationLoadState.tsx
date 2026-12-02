import { AlertCircle, LoaderCircle } from "lucide-react";
import styles from "./IntegrationLoadState.module.css";

export default function IntegrationLoadState({ title, loading, onRetry }: {
  title: string;
  loading: boolean;
  onRetry: () => void;
}) {
  return (
    <section className={styles.state} aria-labelledby="integration-load-title">
      <h1 className="page-title" id="integration-load-title">{title}</h1>
      {loading ? (
        <p role="status"><LoaderCircle size={18} className={styles.spinner} aria-hidden="true" /> Chargement…</p>
      ) : (
        <>
          <p role="alert"><AlertCircle size={18} aria-hidden="true" /> Impossible de charger les données pour la période choisie.</p>
          <button type="button" className="btn btn-outline" onClick={onRetry}>Réessayer</button>
        </>
      )}
    </section>
  );
}

export function IntegrationSaveWarning() {
  return (
    <p className={styles.warning} role="alert">
      <AlertCircle size={18} aria-hidden="true" />
      <span>Brouillon conservé sur cet appareil. Échec du partage avec l’équipe. Réessaie d’enregistrer.</span>
    </p>
  );
}
