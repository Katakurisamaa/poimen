"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, ArrowUp, Check, Download, Hand, LayoutGrid, MicOff, Monitor, Presentation, Radio, Send, User, X } from "lucide-react";
import type { CallCommand, CallScene, CallSnapshot } from "@/types/visio-call";
import type { PollView } from "@/types/visio-poll";
import type { CallDiagnostics } from "@/lib/visio-call-media";
import styles from "./CallToolsPanel.module.css";

export type CallToolsTab = "training" | "questions" | "quality";
const sceneLabels: Record<CallScene["kind"], string> = { automatic: "Vue libre", gallery: "Galerie", screen: "Écran partagé", speaker: "Intervenant", quiz: "Question", correction: "Correction" };

type Props = {
  initialTab: CallToolsTab; close: () => void; light: boolean;
  call: CallSnapshot | null; error: string; connectedIds: string[];
  send: (command: CallCommand) => Promise<boolean>;
  poll: PollView | null; canPublishPoll: boolean; project: (scene: CallScene) => Promise<boolean>;
  openPolls: () => void; shareScreen: () => void; isSharing: boolean;
  diagnostics: CallDiagnostics; automaticVideo: boolean; onAutomaticVideo: (enabled: boolean) => void; signalingInterrupted: boolean;
};

export default function CallToolsPanel(props: Props) {
  const { call, error, close, light, send, project, poll, diagnostics, connectedIds } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState(props.initialTab);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const pendingAsk = useRef<{ id: string; text: string } | null>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);

  const run = async (action: () => Promise<boolean>) => {
    setBusy(true);
    try { return await action(); } finally { setBusy(false); }
  };

  const members = call?.members.filter(member => connectedIds.includes(member.peerId)) ?? [];
  const hands = members.filter(member => member.handAt).sort((a, b) => a.handAt! - b.handAt!);
  const questions = [...(call?.questions ?? [])].sort((a, b) => Number(a.answered) - Number(b.answered) || b.votes - a.votes || a.createdAt - b.createdAt);
  const waitingQuestions = questions.filter(item => !item.answered).length;
  const scene = call?.scene.kind ?? "automatic";
  const speakerPeerId = call?.scene.kind === "speaker" ? call.scene.peerId : "";
  const canShowCorrection = poll?.type === "quiz" && poll.status === "closed" && (poll.revealAnswer || props.canPublishPoll);

  const exportDiagnostics = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, ...diagnostics }, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "diagnostic-visio.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <dialog ref={dialog} className={styles.dialog} data-theme={light ? "light" : "dark"} aria-labelledby="call-tools-title" onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className={styles.sheet}>
        <header className={styles.header}>
          <div className={styles.headingIcon}><Presentation size={22} /></div>
          <div><h2 id="call-tools-title">Outils de réunion</h2><p>{call?.isOrganizer ? "Organisateur" : call?.canManage ? "Coanimateur" : "Participant"}</p></div>
          <button type="button" className={styles.iconButton} onClick={close} aria-label="Fermer les outils de réunion" autoFocus><X size={20} /></button>
        </header>
        <nav className={styles.tabs} aria-label="Outils de réunion">
          <button type="button" aria-pressed={tab === "training"} onClick={() => setTab("training")}><Presentation size={16} /> Animation</button>
          <button type="button" aria-pressed={tab === "questions"} onClick={() => setTab("questions")}><Send size={16} /> Questions{waitingQuestions > 0 && <span className={styles.count}>{waitingQuestions}</span>}</button>
          <button type="button" aria-pressed={tab === "quality"} onClick={() => setTab("quality")}><Activity size={16} /> Qualité</button>
        </nav>

        <div className={styles.content}>
          {error && tab !== "quality" && <p className={styles.error} role="status">{error}</p>}
          {tab === "training" && <>
            <section className={styles.section} aria-labelledby="scene-title">
              <div className={styles.sectionHeading}><h3 id="scene-title">Scène partagée</h3><span className={styles.badge}><Radio size={13} /> {sceneLabels[scene]}</span></div>
              {call?.canManage ? <>
                <div className={styles.actions}>
                  <button type="button" disabled={busy} aria-pressed={scene === "automatic"} onClick={() => void run(() => project({ kind: "automatic" }))}><Radio size={16} /> Vue libre</button>
                  <button type="button" disabled={busy} aria-pressed={scene === "gallery"} onClick={() => void run(() => project({ kind: "gallery" }))}><LayoutGrid size={16} /> Galerie</button>
                  <button type="button" disabled={busy} aria-pressed={scene === "screen"} onClick={() => void run(() => project({ kind: "screen" }))}><Monitor size={16} /> Écran partagé</button>
                  <button type="button" onClick={props.shareScreen}><Monitor size={16} /> {props.isSharing ? "Arrêter mon partage" : "Partager mon écran"}</button>
                </div>
                <label className={styles.field}><User size={16} /><span>Mettre en avant</span><select disabled={busy} value={members.some(member => member.peerId === speakerPeerId) ? speakerPeerId : ""} onChange={event => { const peerId = event.target.value; void run(() => project(peerId ? { kind: "speaker", peerId } : { kind: "automatic" })); }}><option value="">Sélectionner un intervenant</option>{members.map(member => <option key={member.id} value={member.peerId}>{member.name}{member.id === call.me ? " (vous)" : ""}</option>)}</select></label>
                <div className={styles.lesson}>
                  <div><strong>Formation</strong><p>{poll ? poll.question : "Lancez une question depuis les sondages."}</p></div>
                  <div className={styles.actions}>
                    <button type="button" onClick={props.openPolls}>Ouvrir les sondages</button>
                    <button type="button" disabled={busy || !poll} aria-pressed={scene === "quiz"} onClick={() => { if (poll) void run(() => project({ kind: "quiz", pollId: poll.id })); }}>Projeter la question</button>
                    <button type="button" disabled={busy || !canShowCorrection} aria-pressed={scene === "correction"} onClick={() => { if (poll) void run(() => project({ kind: "correction", pollId: poll.id })); }}>Afficher la correction</button>
                  </div>
                  {poll?.type === "quiz" && poll.status === "open" && <small>Clôturez les votes pour afficher la correction.</small>}
                </div>
              </> : <p>{call ? "La scène suit les choix de l’animation." : "La scène partagée sera disponible dès que l’animation aura démarré."}</p>}
            </section>
            {call?.isOrganizer && <section className={styles.section} aria-labelledby="moderation-title">
              <h3 id="moderation-title">Accueil et animation</h3>
              <label className={styles.switch}><MicOff size={17} /><span>Couper le micro à l’arrivée</span><input type="checkbox" checked={call.muteOnEntry} disabled={busy} onChange={event => { const enabled = event.target.checked; void run(() => send({ action: "mute-on-entry", enabled })); }} /></label>
              <label className={styles.field}><User size={16} /><span>Coanimateur</span><select disabled={busy} value={call.cohostId ?? ""} onChange={event => { const memberId = event.target.value || null; void run(() => send({ action: "cohost", memberId })); }}><option value="">Aucun</option>{call.cohostId && !members.some(member => member.id === call.cohostId) && <option value={call.cohostId} disabled>Coanimateur déconnecté</option>}{members.filter(member => member.id !== call.me).map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
              <p>Le coanimateur peut gérer la scène, les mains levées et les questions.</p>
            </section>}
            <section className={styles.section} aria-labelledby="hands-title">
              <div className={styles.sectionHeading}><h3 id="hands-title"><Hand size={17} /> Mains levées</h3><span className={styles.count}>{hands.length}</span></div>
              {hands.length ? <ol className={styles.hands}>{hands.map(member => <li key={member.id}><span>{member.name}{member.id === call?.me ? " (vous)" : ""}</span>{call?.canManage && <button type="button" className={styles.textButton} disabled={busy} onClick={() => void run(() => send({ action: "clear-hand", memberId: member.id }))}>Baisser la main</button>}</li>)}</ol> : <p>Aucune main levée.</p>}
            </section>
          </>}

          {tab === "questions" && <section className={styles.section} aria-labelledby="questions-title">
            <div className={styles.sectionHeading}><h3 id="questions-title">Questions des participants</h3><span className={styles.count}>{waitingQuestions}</span></div>
            {call?.joined ? <>
              <form className={styles.questionForm} onSubmit={event => {
                event.preventDefault();
                const text = question.trim();
                if (!text || busy) return;
                const draft = pendingAsk.current?.text === text ? pendingAsk.current : { id: crypto.randomUUID(), text };
                pendingAsk.current = draft;
                void run(() => send({ action: "ask", ...draft })).then(ok => { if (ok) { setQuestion(""); pendingAsk.current = null; } });
              }}>
                <label htmlFor="call-question">Votre question</label>
                <textarea id="call-question" rows={2} maxLength={360} placeholder="Que souhaitez-vous demander ?" value={question} onChange={event => setQuestion(event.target.value)} />
                <div><small>{question.length} / 360</small><button name="send" className={styles.primary} disabled={busy || !question.trim()}><Send size={15} /> Envoyer</button></div>
              </form>
              {questions.length ? <ul className={styles.questionList}>{questions.map(item => <li key={item.id}>
                <button type="button" className={styles.vote} aria-pressed={item.myVote} aria-label={`Soutenir la question, ${item.votes} vote${item.votes === 1 ? "" : "s"}`} disabled={busy || item.answered || item.isMine} onClick={() => void run(() => send({ action: "vote", id: item.id, enabled: !item.myVote }))}><ArrowUp size={16} /><span>{item.votes}</span></button>
                <div><p>{item.text}</p><small>{item.author}{item.answered && <> · <span className={styles.answered}><Check size={13} /> Traitée</span></>}</small></div>
                {call.canManage && <button type="button" className={styles.textButton} disabled={busy} onClick={() => void run(() => send({ action: "answer", id: item.id, enabled: !item.answered }))}>{item.answered ? "Rouvrir" : "Marquer traitée"}</button>}
              </li>)}</ul> : <p>Aucune question pour l’instant.</p>}
            </> : <p>Les questions seront disponibles dès que l’animation aura démarré.</p>}
          </section>}

          {tab === "quality" && <section className={styles.section} aria-labelledby="quality-title">
            <div className={styles.sectionHeading}><h3 id="quality-title"><Activity size={17} /> Qualité de la connexion</h3><span className={styles.badge}>{props.signalingInterrupted ? "Reconnexion…" : diagnostics.adaptedPeers ? "Audio prioritaire" : "Mesures locales"}</span></div>
            <label className={styles.switch}><Monitor size={17} /><span>Alléger la vidéo si le réseau faiblit</span><input type="checkbox" checked={props.automaticVideo} onChange={event => props.onAutomaticVideo(event.target.checked)} /></label>
            <p>La qualité de la vidéo remonte automatiquement lorsque le réseau se stabilise.</p>
            <dl className={styles.metrics}>
              <div><dt>Pic de participants</dt><dd>{diagnostics.peakParticipants}</dd></div>
              <div><dt>Interruptions réseau</dt><dd>{diagnostics.reconnects}</dd></div>
              <div><dt>Latence maximale</dt><dd>{diagnostics.maxRttMs === null ? "—" : `${diagnostics.maxRttMs} ms`}</dd></div>
              <div><dt>Pertes maximales</dt><dd>{diagnostics.maxPacketLoss === null ? "—" : `${(diagnostics.maxPacketLoss * 100).toLocaleString("fr", { maximumFractionDigits: 1 })} %`}</dd></div>
            </dl>
            <button type="button" className={styles.primary} onClick={exportDiagnostics}><Download size={16} /> Télécharger le diagnostic</button>
            <small>Le fichier contient les mesures de cet appareil, sans nom ni adresse réseau.</small>
          </section>}
        </div>
      </div>
    </dialog>
  );
}
