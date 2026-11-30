"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { FeedbackProvider } from "@/components/experience/FeedbackProvider";
import InteractivePollPanel from "@/components/visio/InteractivePollPanel";
import { TrainingAudience } from "@/components/visio/TrainingAudience";
import { TRAINING_ID_PATTERN, TRAINING_ROOM_PATTERN } from "@/lib/visio-training";

export default function FormationPage() {
  return <FeedbackProvider><Suspense fallback={null}><FormationContent /></Suspense></FeedbackProvider>;
}

function FormationContent() {
  const params = useSearchParams();
  const roomName = params.get("room") || "";
  const trainingId = params.get("training") || "";
  const projection = params.get("view") === "projection";

  if (!TRAINING_ROOM_PATTERN.test(roomName) || !TRAINING_ID_PATTERN.test(trainingId)) {
    return <TrainingAudience roomName="" trainingId="" projection={false}
      error="Ce lien est incomplet. Demandez le lien de participation à votre animateur." />;
  }

  return <InteractivePollPanel roomName={roomName} trainingId={trainingId} projection={projection} />;
}
