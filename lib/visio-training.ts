import { shortTrainingUrl } from "@/lib/short-links";

export const TRAINING_ID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const TRAINING_ROOM_PATTERN = /^[a-z0-9-]{3,180}$/;

export function trainingUrl(room: string, training: string, origin = "", projection = false) {
  return shortTrainingUrl(room, training, origin, projection);
}
