import type { ReactNode } from "react";
import Image from "next/image";
import { CheckCircle2, GraduationCap, Radio, Users } from "lucide-react";
import type { PollView, TrainingAudience as TrainingInfo } from "@/types/visio-poll";
import { useTrainingLinks, useTrainingQr } from "./training-qr";
import styles from "./TrainingAudience.module.css";

export function TrainingAudience({ roomName, trainingId, training, poll, projection, error, retry, children }: {
  roomName: string;
  trainingId: string;
  training?: TrainingInfo;
  poll?: PollView;
  projection: boolean;
  error: string;
  retry?: () => void;
  children?: ReactNode;
}) {
  const links = useTrainingLinks(roomName, trainingId);
  const qr = useTrainingQr(projection && training ? links.participant : "");
  return <main className={`${styles.page} ${projection ? styles.projection : ""}`}>
    <header className={styles.heading}>
      <span className={styles.icon}><GraduationCap aria-hidden="true" size={27} /></span>
      <div><p>{projection ? "Écran de projection" : "Formation interactive"}</p><h1>{training?.title || "Formation"}</h1></div>
      {training && poll && <span className={styles.step}>Question {training.step} / {training.totalQuestions}</span>}
    </header>
    {error && <div className={styles.error} role="alert"><p>{error}</p>{retry && <button type="button" onClick={retry}>Réessayer</button>}</div>}
    <div className={styles.layout}>
      <section className={styles.question} aria-label="Question en cours">
        {poll ? projection ? <ProjectedQuestion poll={poll} /> : children : <div className={styles.waiting}>
          <Radio size={32} aria-hidden="true" />
          <h2>{training ? "En attente de la première question" : error ? "Formation indisponible" : "Connexion à la formation…"}</h2>
          {training && <p>La question apparaîtra ici dès que l’animateur la lancera.</p>}
        </div>}
      </section>
      {projection && training && <aside className={styles.join} aria-label="Rejoindre avec un téléphone">
        <h2>À vous de jouer</h2>
        <p>Scannez le QR code pour répondre.</p>
        {qr ? <Image src={qr} unoptimized width={380} height={380} alt="QR code pour rejoindre cette formation" /> : <p role="status">{qr === null ? "QR code indisponible." : "Préparation du QR code…"}</p>}
        <a href={links.participant} target="_blank" rel="noopener noreferrer">Ouvrir le lien de participation</a>
        {links.local && <p>Utilisez une adresse de Poimén accessible depuis les téléphones des participants.</p>}
      </aside>}
    </div>
  </main>;
}

function ProjectedQuestion({ poll }: { poll: PollView }) {
  const canSeeResults = poll.revealResults;
  return <div className={styles.projectedQuestion}>
    <div className={styles.responseStatus}>
      <span data-open={poll.status === "open"}>{poll.status === "open" ? "Réponses ouvertes" : "Réponses clôturées"}</span>
      <span><Users size={18} aria-hidden="true" /> {poll.totalVotes} réponse{poll.totalVotes === 1 ? "" : "s"}</span>
    </div>
    <h2 data-long={poll.question.length > 90}>{poll.question}</h2>
    {poll.type === "open" && canSeeResults && poll.answers?.length ? <div className={styles.reactions}>
      {poll.answers.slice(0, 6).map((answer, index) => <blockquote key={index}>{answer.text}</blockquote>)}
      {poll.answers.length > 6 && <p>+ {poll.answers.length - 6} autre{poll.answers.length === 7 ? "" : "s"} réponse{poll.answers.length === 7 ? "" : "s"}</p>}
    </div> : null}
    {poll.options.length > 0 && <ol className={styles.choices}>
      {poll.options.map((option, index) => {
        const percentage = poll.totalVotes ? Math.round((poll.counts?.[option.id] || 0) / poll.totalVotes * 100) : 0;
        const correct = poll.revealAnswer && poll.correctOptionId === option.id;
        return <li key={option.id} data-correct={correct}>
          <span>{String.fromCharCode(65 + index)}</span><strong>{option.text}</strong>
          {canSeeResults && poll.counts && <span>{percentage} %</span>}
          {correct && <CheckCircle2 aria-label="Bonne réponse" size={21} />}
          {canSeeResults && poll.counts && <progress max={100} value={percentage} aria-label={`${option.text} : ${percentage} %`} />}
        </li>;
      })}
    </ol>}
    {poll.revealAnswer && poll.explanation && <div className={styles.correction}><strong>Correction</strong><p>{poll.explanation}</p></div>}
  </div>;
}
