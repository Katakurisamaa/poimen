import Link from "next/link";
import { ArrowLeft, MapPin, Users } from "lucide-react";
import { getPublicHouseCell } from "@/app/actions/cellules";
import PublicCellRequestForm from "@/app/cellules/PublicCellRequestForm";
import styles from "../PublicCellules.module.css";

export default async function PublicCellRequestPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ source?: string }> }) {
  const [{ code }, query] = await Promise.all([params, searchParams]);
  const source = query.source === "general_qr" ? "general_qr" : "cell_qr";
  const result = await getPublicHouseCell(code);
  if (!result.success || !result.cell) return <main className={styles.page}><div className={styles.notFound}><Users size={26} /><h1>Cellule introuvable</h1><p>Ce lien n’est plus actif ou le QR code n’est pas valide.</p><Link href="/cellules"><ArrowLeft size={16} />Trouver une autre cellule</Link></div></main>;
  const cell = result.cell as any;
  const churchName = Array.isArray(cell.churches) ? cell.churches[0]?.name : cell.churches?.name;
  return <main className={styles.page}>
    <header className={styles.hero}>
      <Link className={styles.backLink} href="/cellules"><ArrowLeft size={16} />Toutes les cellules</Link>
      <div className={styles.heroTop}>
        <div className={styles.logo} aria-hidden="true"><Users size={21} /></div>
        <span className={styles.kicker}>Demande pour une cellule de maison</span>
      </div>
      <h1>{cell.name}</h1>
      <p>{churchName || "Poimén"}</p>
    </header>
    <section className={styles.requestPanel}><div className={styles.cellSummary}><div><span className={styles.kicker}>Rencontre</span><h2>{cell.meeting_day ? `${cell.meeting_day}${cell.meeting_time ? ` · ${String(cell.meeting_time).slice(0, 5)}` : ""}` : "Rejoignez une rencontre"}</h2><p><MapPin size={15} />{[cell.meeting_area, cell.city].filter(Boolean).join(", ")}</p></div>{cell.description && <p className={styles.description}>{cell.description}</p>}</div><PublicCellRequestForm publicCode={String(cell.public_code)} cellName={String(cell.name)} source={source} /></section>
  </main>;
}
