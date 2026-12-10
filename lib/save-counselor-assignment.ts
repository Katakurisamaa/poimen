"use client";

import { assignCounselorToGuest } from "@/app/actions/auth";
import { supabase } from "@/lib/supabase";

export async function saveCounselorAssignment(
  guestId: string,
  counselorId: string | null,
  churchId: string | null,
  responsible: string,
) {
  let serverError: string | undefined;
  if (churchId) {
    const result = await assignCounselorToGuest({ churchId, guestId, counselorId }).catch(() => null);
    if (result?.success) return result;
    serverError = result?.error;
  }

  const assignment = { assigned_to: counselorId, responsible };
  const updateInvite = (values: typeof assignment & { statut_affectation?: string }) => {
    const update = supabase.from("invites").update(values).eq("id", guestId);
    return (churchId ? update.eq("church_id", churchId) : update).select().maybeSingle();
  };

  let { data: saved, error } = await updateInvite({ ...assignment, statut_affectation: counselorId ? "en_attente_contact" : "a_affecter" });
  if (error?.message.includes("statut_affectation")) ({ data: saved, error } = await updateInvite(assignment));

  if (error || !saved || saved.assigned_to !== counselorId) {
    return { success: false, error: serverError || error?.message || "L’affectation n’a pas été enregistrée." } as const;
  }
  return { success: true, responsible: saved.responsible ?? responsible, assignedAt: saved.assigned_at || undefined } as const;
}
