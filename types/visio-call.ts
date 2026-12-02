export type CallScene =
  | { kind: "automatic" | "gallery" }
  | { kind: "screen"; peerId?: string }
  | { kind: "speaker"; peerId: string }
  | { kind: "quiz" | "correction"; pollId: string };

export type CallMember = { id: string; peerId: string; name: string; handAt?: number; isOrganizer: boolean };
export type CallQuestion = { id: string; text: string; author: string; createdAt: number; answered: boolean; votes: number; myVote: boolean; isMine: boolean };

export type CallSnapshot = {
  version: number;
  key: string;
  me: string;
  joined: boolean;
  canManage: boolean;
  isOrganizer: boolean;
  cohostId: string | null;
  muteOnEntry: boolean;
  scene: CallScene;
  members: CallMember[];
  questions: CallQuestion[];
};

export type CallCommand =
  | { action: "open" | "join" | "heartbeat"; name: string; peerId: string }
  | { action: "leave" }
  | { action: "mute-on-entry" | "hand"; enabled: boolean }
  | { action: "cohost"; memberId: string | null }
  | { action: "clear-hand"; memberId: string }
  | { action: "scene"; scene: CallScene }
  | { action: "ask"; id: string; text: string }
  | { action: "vote" | "answer"; id: string; enabled: boolean };
