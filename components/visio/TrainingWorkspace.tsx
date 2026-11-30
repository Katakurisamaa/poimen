import { useState } from "react";
import Image from "next/image";
import { ArrowDown, ArrowLeft, ArrowUp, BarChart3, Check, Copy, GraduationCap, MonitorUp, Pencil, Play, Plus, QrCode, Trash2, Users } from "lucide-react";
import { useFeedback } from "@/components/experience/FeedbackProvider";
import type { PollCommand, PollSnapshot, PollType, PollView } from "@/types/visio-poll";
import { useTrainingLinks, useTrainingQr } from "./training-qr";
import styles from "./InteractivePollPanel.module.css";
import trainingStyles from "./TrainingWorkspace.module.css";

const questionType: Record<PollType, string> = { poll: "Sondage", quiz: "Quiz", open: "Question libre" };
const voteLabel = (count: number) => `${count} réponse${count === 1 ? "" : "s"}`;

function quizPercentage(question: PollView) {
  if (question.type !== "quiz" || !question.correctOptionId || !question.totalVotes) return null;
  return Math.round((question.counts?.[question.correctOptionId] || 0) / question.totalVotes * 100);
}

type Props = {
  roomName: string;
  data: PollSnapshot | null;
  selectedId: string | null;
  select: (id: string | null) => void;
  busy: boolean;
  send: (command: PollCommand, message: string) => Promise<PollSnapshot | null>;
  edit: (question?: PollView, trainingId?: string) => void;
  launch: (question: PollView) => Promise<void>;
  review: (question: PollView) => void;
  remove: (question: PollView) => Promise<void>;
  live: () => void;
};

type TitleDraft = { mode: "rename" | "copy"; trainingId: string; title: string };

export default function TrainingWorkspace({ roomName, data, selectedId, select, busy, send, edit, launch, review, remove, live }: Props) {
  const { confirm } = useFeedback();
  const [title, setTitle] = useState("");
  const [titleDraft, setTitleDraft] = useState<TitleDraft | null>(null);
  const trainings = data?.trainings || [];
  const selected = trainings.find(training => training.id === selectedId);
  const manageable = Boolean(data?.canManage);

  async function createTraining(template?: "integration") {
    const result = await send({ action: "create-training", title: title.trim() || "Accueil et suivi des invités", template }, "Parcours créé.");
    const created = result?.trainings?.at(-1);
    if (created) { setTitle(""); select(created.id); }
  }

  async function saveTitle(draft: TitleDraft) {
    const isCopy = draft.mode === "copy";
    const result = await send({
      action: isCopy ? "duplicate-training" : "rename-training",
      trainingId: draft.trainingId,
      title: draft.title.trim(),
    }, isCopy ? "Parcours dupliqué avec des réponses vierges." : "Nom du parcours modifié.");
    if (!result) return;
    setTitleDraft(null);
    const copy = isCopy ? result.trainings?.at(-1) : undefined;
    if (copy) select(copy.id);
  }

  if (!selected) return <div className={trainingStyles.workspace}>
    <header className={trainingStyles.hero}>
      <span className={trainingStyles.heroIcon}><GraduationCap size={26} aria-hidden="true" /></span>
      <div><h4>Parcours de formation</h4><p>Préparez votre séquence, puis lancez les questions une à une.</p></div>
    </header>
    <form className={trainingStyles.create} onSubmit={event => {
      event.preventDefault();
      if (!busy && manageable && title.trim()) void createTraining();
    }}>
      <label className={styles.field}>Nom du parcours
        <input value={title} maxLength={100} placeholder="Ex. Accueillir et accompagner les nouveaux invités" onChange={event => setTitle(event.target.value)} />
      </label>
      <button className={styles.primary} type="submit" disabled={busy || !manageable || !title.trim()}><Plus size={17} /> Créer</button>
    </form>
    {trainings.length === 0 && <button className={`${styles.secondary} ${trainingStyles.template}`} type="button" disabled={busy || !manageable}
      onClick={() => void createTraining("integration")}><GraduationCap size={17} /> Partir de l’exemple « Accueil et suivi »</button>}
    {trainings.length > 0 && <div className={trainingStyles.library} aria-label="Parcours enregistrés">
      {trainings.map(training => {
        const questions = data?.polls.filter(poll => poll.trainingId === training.id) || [];
        const inProgress = questions.some(question => question.status === "open");
        const complete = questions.length > 0 && questions.every(question => question.status === "closed");
        return <button className={trainingStyles.libraryCard} type="button" key={training.id} onClick={() => select(training.id)}>
          <span className={trainingStyles.heroIcon}><GraduationCap size={19} aria-hidden="true" /></span>
          <span><strong>{training.title}</strong><small>{questions.length} question{questions.length === 1 ? "" : "s"}</small></span>
          <span className={trainingStyles.status} data-live={inProgress}>{inProgress ? "En direct" : complete ? "Terminée" : "À préparer"}</span>
        </button>;
      })}
    </div>}
  </div>;

  const questions = data?.polls.filter(poll => poll.trainingId === selected.id) || [];
  const prepared = questions.filter(question => question.status === "draft");
  const closed = questions.filter(question => question.status === "closed");
  const running = questions.find(question => question.status === "open");
  const results = closed.map(question => ({ question, percentage: quizPercentage(question) }));
  const lowestQuiz = Math.min(100, ...results.map(result => result.percentage ?? 100));
  const activeTitleDraft = titleDraft?.trainingId === selected.id ? titleDraft : null;
  const changingTitle = activeTitleDraft?.mode === "rename";
  const canSaveTitle = Boolean(activeTitleDraft?.title.trim()) && (!changingTitle || activeTitleDraft?.title.trim() !== selected.title);

  function startTitleEdit(mode: TitleDraft["mode"], trainingId: string, currentTitle: string) {
    setTitleDraft(current => current?.mode === mode && current.trainingId === trainingId
      ? null
      : { mode, trainingId, title: mode === "copy" ? `${currentTitle.slice(0, 92).trim()} (copie)` : currentTitle });
  }

  async function removeTraining(trainingId: string, name: string, inProgress: boolean) {
    const effect = inProgress ? " Le vote en cours sera arrêté." : "";
    const message = `Supprimer définitivement « ${name} » ? Ses questions et ses réponses seront effacées et son lien de participation ne sera plus utilisable.${effect}`;
    if (!await confirm(message, { title: "Supprimer le parcours ?", confirmLabel: "Supprimer définitivement", tone: "danger" })) return;
    if (await send({ action: "remove-training", trainingId }, "Parcours supprimé.")) {
      setTitleDraft(null);
      select(null);
    }
  }

  return <div className={trainingStyles.workspace}>
    <button type="button" className={styles.textButton} disabled={busy} onClick={() => { setTitleDraft(null); select(null); }}><ArrowLeft size={16} /> Tous les parcours</button>
    <header className={trainingStyles.hero}>
      <span className={trainingStyles.heroIcon}><GraduationCap size={26} aria-hidden="true" /></span>
      <div><h4>{selected.title}</h4><p>{questions.length} question{questions.length === 1 ? "" : "s"} · {closed.length} clôturée{closed.length === 1 ? "" : "s"}</p></div>
    </header>
    <div className={styles.actions} role="group" aria-label="Gérer le parcours">
      <button type="button" className={styles.secondary} disabled={busy} aria-expanded={changingTitle}
        onClick={() => startTitleEdit("rename", selected.id, selected.title)}><Pencil size={16} /> Modifier le parcours</button>
      <button type="button" className={styles.secondary} disabled={busy} aria-expanded={activeTitleDraft?.mode === "copy"}
        onClick={() => startTitleEdit("copy", selected.id, selected.title)}><Copy size={16} /> Dupliquer le parcours</button>
      <button type="button" className={`${styles.secondary} ${styles.dangerAction}`} disabled={busy}
        onClick={() => void removeTraining(selected.id, selected.title, Boolean(running))}><Trash2 size={16} /> Supprimer le parcours</button>
    </div>
    {activeTitleDraft && <form key={activeTitleDraft.mode} className={trainingStyles.create} onSubmit={event => {
      event.preventDefault();
      if (!busy && canSaveTitle) void saveTitle(activeTitleDraft);
    }}>
      <label className={styles.field}>{changingTitle ? "Nom du parcours" : "Nom de la copie"}
        <input value={activeTitleDraft.title} maxLength={100} disabled={busy} autoFocus
          onChange={event => setTitleDraft({ ...activeTitleDraft, title: event.target.value })} />
      </label>
      <button className={styles.primary} type="submit" disabled={busy || !canSaveTitle}>{changingTitle ? <Check size={16} /> : <Copy size={16} />}{changingTitle ? "Enregistrer le nom" : "Créer la copie"}</button>
      <button className={styles.secondary} type="button" disabled={busy} onClick={() => setTitleDraft(null)}>Annuler</button>
    </form>}
    <TrainingShare key={selected.id} roomName={roomName} trainingId={selected.id} />
    <div className={styles.actions}>
      <button type="button" className={styles.primary} disabled={busy} onClick={() => edit(undefined, selected.id)}><Plus size={17} /> Ajouter une question</button>
      {running && <button type="button" className={styles.secondary} onClick={live}><BarChart3 size={16} /> Suivre les réponses</button>}
      {!running && prepared[0] && <button type="button" className={styles.secondary} disabled={busy} onClick={() => void launch(prepared[0])}><Play size={16} /> {closed.length ? "Reprendre le parcours" : "Démarrer le parcours"}</button>}
    </div>
    {questions.length ? <ol className={trainingStyles.steps} aria-label="Ordre des questions">
      {questions.map((question, index) => (
        <li className={trainingStyles.step} key={question.id}>
          <span className={trainingStyles.stepIndex}>{index + 1}</span>
          <div className={trainingStyles.stepCopy}>
            <small>{questionType[question.type]} · {question.status === "draft" ? "À lancer" : question.status === "open" ? "En cours" : voteLabel(question.totalVotes)}</small>
            <strong>{question.question}</strong>
          </div>
          <div className={trainingStyles.stepOrder}>
            <button type="button" className={styles.iconButton} disabled={busy || index === 0} onClick={() => void send({ action: "move-training-question", pollId: question.id, direction: "up" }, "Ordre enregistré.")} aria-label={`Monter la question ${index + 1}`}><ArrowUp size={15} /></button>
            <button type="button" className={styles.iconButton} disabled={busy || index === questions.length - 1} onClick={() => void send({ action: "move-training-question", pollId: question.id, direction: "down" }, "Ordre enregistré.")} aria-label={`Descendre la question ${index + 1}`}><ArrowDown size={15} /></button>
          </div>
          <div className={`${styles.actions} ${trainingStyles.stepActions}`}>
            {question.status === "draft" ? <>
              <button type="button" className={styles.secondary} disabled={busy} onClick={() => void launch(question)}><Play size={14} /> Lancer</button>
              <button type="button" className={styles.secondary} disabled={busy} onClick={() => edit(question)}><Pencil size={14} /> Modifier</button>
              <button type="button" className={styles.secondary} disabled={busy} onClick={() => void remove(question)} aria-label={`Supprimer la question ${index + 1}`}><Trash2 size={14} /></button>
            </> : question.status === "open" ? <button type="button" className={styles.secondary} onClick={live}><BarChart3 size={14} /> Voir le direct</button>
              : <button type="button" className={styles.secondary} onClick={() => review(question)}><BarChart3 size={14} /> Voir les résultats</button>}
          </div>
        </li>
      ))}
    </ol> : <p className={trainingStyles.empty}>Ajoutez une première question pour lancer le parcours.</p>}
    {!!closed.length && <section className={trainingStyles.summary} aria-label="Bilan du parcours">
      <h5><BarChart3 size={18} /> Bilan du parcours</h5>
      <div className={trainingStyles.metrics}>
        <p><strong>{selected.participants}</strong><span><Users size={15} /> Participant{selected.participants === 1 ? "" : "s"} ayant répondu</span></p>
        <p><strong>{closed.length}/{questions.length}</strong><span><Check size={15} /> Questions clôturées</span></p>
      </div>
      {results.map(({ question, percentage }) => {
        return <div className={trainingStyles.result} key={question.id}>
          <button className={styles.textButton} type="button" onClick={() => review(question)}>{question.question}</button>
          <span>{voteLabel(question.totalVotes)}{percentage !== null && ` · ${percentage} % de bonnes réponses`}{percentage === lowestQuiz && lowestQuiz < 100 && " · Score le plus bas"}</span>
          {percentage !== null && <progress max={100} value={percentage} aria-label={`${percentage} % de bonnes réponses`} />}
        </div>;
      })}
    </section>}
  </div>;
}

export function TrainingShare({ roomName, trainingId }: { roomName: string; trainingId: string }) {
  const links = useTrainingLinks(roomName, trainingId);
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const qr = useTrainingQr(showQr ? links.participant : "");

  async function copyLink() {
    try { await navigator.clipboard.writeText(links.participant); setCopied(true); }
    catch { setShowQr(true); }
  }

  return <section className={trainingStyles.share} aria-label="Inviter les participants">
    <div className={trainingStyles.shareHeading}><QrCode size={23} aria-hidden="true" /><div><strong>Inviter les participants</strong><p>Scanner pour répondre depuis son téléphone.</p></div></div>
    <div className={styles.actions}>
      <button type="button" className={styles.secondary} onClick={() => setShowQr(current => !current)} aria-expanded={showQr}><QrCode size={16} /> {showQr ? "Masquer le QR code" : "Afficher le QR code"}</button>
      <button type="button" className={styles.secondary} onClick={() => void copyLink()}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? "Lien copié" : "Copier le lien"}</button>
      <a className={styles.secondary} href={links.projection} target="_blank" rel="noopener noreferrer"><MonitorUp size={16} /> Projeter</a>
    </div>
    {showQr && <div className={trainingStyles.qrDisplay}>
      {qr ? <Image src={qr} unoptimized width={180} height={180} alt="QR code de participation à la formation" /> : <p role="status">{qr === null ? "QR code indisponible. Le lien reste utilisable." : "Préparation du QR code…"}</p>}
      <a href={links.participant} target="_blank" rel="noopener noreferrer">Ouvrir la page de participation</a>
      {links.local && <p>Pour scanner depuis un autre appareil, ouvrez Poimén avec son adresse accessible aux participants.</p>}
    </div>}
  </section>;
}
