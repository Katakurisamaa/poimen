export type PollType = "poll" | "quiz" | "open";
export type PollOption = { id: string; text: string };
export type PollDraft = {
  id?: string; type: PollType; question: string; options: PollOption[];
  correctOptionId?: string; explanation: string; durationSeconds: number;
  trainingId?: string;
};
export type PollVote = { voterId: string; name: string; optionId?: string; text?: string; at: number };
/** Server storage only; use PollSnapshot for client responses. */
export type StoredPoll = PollDraft & {
  id: string; status: "draft" | "open" | "closed"; createdAt: number;
  startedAt?: number; closesAt?: number; revealResults: boolean; revealAnswer: boolean; ballots: PollVote[];
};
export type PollTraining = { id: string; title: string };
export type PollState = { polls: StoredPoll[]; trainings?: PollTraining[] };
export type PollView = Omit<StoredPoll, "ballots"> & {
  totalVotes: number; counts?: Record<string, number>; answers?: { name: string; text: string }[];
  myVote?: { optionId?: string; text?: string };
  anonymous?: boolean;
};
export type TrainingSummary = PollTraining & { participants: number };
export type TrainingAudience = PollTraining & { step: number; totalQuestions: number };
export type PollSnapshot = {
  canManage: boolean; polls: PollView[]; serverTime: number; score: { correct: number; answered: number };
  trainings?: TrainingSummary[]; training?: TrainingAudience;
};
export type PollCommand =
  | { action: "save"; draft: PollDraft }
  | { action: "launch" | "close" | "reopen" | "results" | "answer" | "publish-correction" | "duplicate" | "remove"; pollId: string }
  | { action: "create-training"; title: string; template?: "integration" }
  | { action: "duplicate-training"; trainingId: string; title: string }
  | { action: "rename-training"; trainingId: string; title: string }
  | { action: "remove-training"; trainingId: string }
  | { action: "move-training-question"; pollId: string; direction: "up" | "down" }
  | { action: "vote"; pollId: string; optionId?: string; text?: string; name: string };
