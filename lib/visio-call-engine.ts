import type { CallCommand, CallMember, CallScene, CallSnapshot } from "@/types/visio-call";

export const CALL_LEASE_MS = 120_000;
export const CALL_MEMBER_LIFETIME_MS = 90_000;
export const CALL_ID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const CALL_PEER_PATTERN = /^peer_[a-z0-9]+_[a-z0-9]+$/i;
type StoredMember = Omit<CallMember, "isOrganizer"> & { seenAt: number };
type StoredQuestion = { id: string; author: string; authorId: string; text: string; createdAt: number; answered: boolean; voters: string[] };
export type CallState = {
  key: string;
  organizer: string;
  expiresAt: number;
  cohostId: string | null;
  muteOnEntry: boolean;
  scene: CallScene;
  members: StoredMember[];
  questions: StoredQuestion[];
};

export class CallError extends Error {
  constructor(message: string, public readonly status = 400) { super(message); }
}

export function newCall(key: string, organizer: string, now: number): CallState {
  return { key, organizer, expiresAt: now + CALL_LEASE_MS, cohostId: null, muteOnEntry: false, scene: { kind: "automatic" }, members: [], questions: [] };
}

function presentMembers(call: CallState, now: number) {
  return call.members.filter(member => now - member.seenAt < CALL_MEMBER_LIFETIME_MS);
}

export function callSnapshot(call: CallState, actor: string, version: number, now: number): CallSnapshot {
  const members = presentMembers(call, now).map(({ id, peerId, name, handAt }) => ({ id, peerId, name, handAt, isOrganizer: id === call.organizer }));
  const joined = members.some(member => member.id === actor);
  const isOrganizer = call.organizer === actor;
  return {
    key: call.key, version, me: actor, joined, isOrganizer, canManage: isOrganizer || (joined && call.cohostId === actor),
    cohostId: call.cohostId, muteOnEntry: call.muteOnEntry, scene: call.scene, members,
    questions: call.questions.map(({ id, author, authorId, text, createdAt, answered, voters }) => ({ id, author, text, createdAt, answered, votes: voters.length, myVote: voters.includes(actor), isMine: authorId === actor })),
  };
}

export function applyCallCommand(call: CallState, command: CallCommand, actor: string, now: number) {
  call.members = presentMembers(call, now);
  const member = call.members.find(entry => entry.id === actor);
  const isOrganizer = call.organizer === actor;
  const canManage = isOrganizer || (Boolean(member) && call.cohostId === actor);
  if (command.action === "open" || command.action === "join" || command.action === "heartbeat") {
    if (typeof command.peerId !== "string" || command.peerId.length > 50 || !CALL_PEER_PATTERN.test(command.peerId) || typeof command.name !== "string" || !command.name.trim()) throw new CallError("Identité d’appel invalide.");
    if (call.members.length >= 150 && !member) throw new CallError("Les outils d’animation ont atteint leur capacité.", 409);
    const updated = { id: actor, name: command.name.trim().slice(0, 80), peerId: command.peerId, seenAt: now, handAt: member?.handAt };
    if (member && (call.scene.kind === "speaker" || call.scene.kind === "screen") && call.scene.peerId === member.peerId) call.scene = { kind: call.scene.kind, peerId: command.peerId };
    if (member) Object.assign(member, updated);
    else call.members.push(updated);
    if (canManage) call.expiresAt = now + CALL_LEASE_MS;
    return;
  }
  if (!member && command.action !== "leave") throw new CallError("Rejoignez les outils de l’appel.", 409);
  switch (command.action) {
    case "leave":
      call.members = call.members.filter(entry => entry.id !== actor);
      return;
    case "hand":
      if (typeof command.enabled !== "boolean") throw new CallError("État de la main invalide.");
      member!.handAt = command.enabled ? member!.handAt ?? now : undefined;
      return;
    case "ask": {
      if (typeof command.id !== "string" || !CALL_ID_PATTERN.test(command.id) || typeof command.text !== "string" || !command.text.trim() || command.text.trim().length > 360) throw new CallError("Écrivez une question de 1 à 360 caractères.");
      if (call.questions.some(item => item.id === command.id && item.authorId === actor)) return;
      if (call.questions.some(item => item.id === command.id)) throw new CallError("Identifiant de question déjà utilisé.", 409);
      if (call.questions.length >= 100 || call.questions.filter(item => item.authorId === actor && !item.answered).length >= 5) throw new CallError("La file de questions a atteint sa limite.", 409);
      call.questions.push({ id: command.id, author: member!.name, authorId: actor, text: command.text.trim(), createdAt: now, answered: false, voters: [] });
      return;
    }
    case "vote":
    case "answer": {
      const question = call.questions.find(item => item.id === command.id);
      if (!question) throw new CallError("La question est introuvable.", 404);
      if (typeof command.enabled !== "boolean") throw new CallError("État de la question invalide.");
      if (command.action === "answer") {
        if (!canManage) throw new CallError("Cette action est réservée à l’animation.", 403);
        question.answered = command.enabled;
      } else if (!question.answered && question.authorId !== actor) {
        if (command.enabled && !question.voters.includes(actor)) question.voters.push(actor);
        if (!command.enabled) question.voters = question.voters.filter(voter => voter !== actor);
      }
      return;
    }
  }
  if (!canManage) throw new CallError("Cette action est réservée à l’animation.", 403);
  switch (command.action) {
    case "mute-on-entry":
      if (!isOrganizer) throw new CallError("Seul l’organisateur règle les arrivées.", 403);
      if (typeof command.enabled !== "boolean") throw new CallError("Réglage audio invalide.");
      call.muteOnEntry = command.enabled;
      return;
    case "cohost":
      if (!isOrganizer) throw new CallError("Seul l’organisateur choisit le coanimateur.", 403);
      if (command.memberId !== null && !call.members.some(entry => entry.id === command.memberId && entry.id !== actor)) throw new CallError("Ce participant a quitté la séance.", 404);
      call.cohostId = command.memberId;
      return;
    case "clear-hand": {
      const raised = call.members.find(entry => entry.id === command.memberId);
      if (raised) delete raised.handAt;
      return;
    }
    case "scene": {
      const scene = command.scene;
      if (scene?.kind === "automatic" || scene?.kind === "gallery") call.scene = { kind: scene.kind };
      else if (scene?.kind === "screen" && (!scene.peerId || call.members.some(entry => entry.peerId === scene.peerId))) call.scene = { kind: "screen", peerId: scene.peerId };
      else if (scene?.kind === "speaker" && call.members.some(entry => entry.peerId === scene.peerId)) call.scene = { kind: scene.kind, peerId: scene.peerId };
      else if ((scene?.kind === "quiz" || scene?.kind === "correction") && typeof scene.pollId === "string" && CALL_ID_PATTERN.test(scene.pollId)) call.scene = { kind: scene.kind, pollId: scene.pollId };
      else throw new CallError("Cette projection est indisponible.");
      return;
    }
    default: throw new CallError("Commande d’appel inconnue.");
  }
}
