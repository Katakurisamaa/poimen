"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { reminderHistoryKey } from "@/lib/counselor-whatsapp-notifications";

const TABLE = "counselor_whatsapp_reminder_log";

export function useCounselorWhatsAppReminderLog(churchId?: string | null) {
  const [latestByGuestAndCounselor, setLatestByGuestAndCounselor] = useState<Record<string, string>>({});
  const [latestActorByGuestAndCounselor, setLatestActorByGuestAndCounselor] = useState<Record<string, string>>({});
  const [available, setAvailable] = useState(true);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!churchId) {
      setLatestByGuestAndCounselor({});
      setLatestActorByGuestAndCounselor({});
      setAvailable(true);
      setLoading(false);
      return;
    }

    void (async () => {
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from(TABLE)
          .select("guest_id, counselor_id, sent_at, sent_by")
          .eq("church_id", churchId)
          .order("sent_at", { ascending: false })
          .limit(1000);

        if (cancelled) return;
        if (error) {
          setAvailable(false);
          setLatestByGuestAndCounselor({});
          setLatestActorByGuestAndCounselor({});
          setLoading(false);
          return;
        }

        const actorIds = [...new Set((data || []).map(row => row.sent_by).filter(Boolean))];
        const actorNames: Record<string, string> = {};
        if (actorIds.length > 0) {
          const { data: profiles } = await supabase.from("profiles").select("id, display_name").in("id", actorIds);
          for (const profile of profiles || []) {
            if (profile.id && profile.display_name) actorNames[profile.id] = profile.display_name;
          }
        }
        if (cancelled) return;

        const next: Record<string, string> = {};
        const nextActors: Record<string, string> = {};
        for (const row of data || []) {
          if (row.guest_id && row.counselor_id && row.sent_at) {
            const key = reminderHistoryKey(row.guest_id, row.counselor_id);
            if (!next[key]) {
              next[key] = row.sent_at;
              nextActors[key] = actorNames[row.sent_by] || "Équipe d’intégration";
            }
          }
        }
        setAvailable(true);
        setLoading(false);
        setLatestByGuestAndCounselor(next);
        setLatestActorByGuestAndCounselor(nextActors);
      } catch {
        if (cancelled) return;
        setAvailable(false);
        setLatestByGuestAndCounselor({});
        setLatestActorByGuestAndCounselor({});
        setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [churchId]);

  const recordSent = useCallback(async (params: {
    guestIds: string[];
    counselorId: string;
    actorId: string;
    actorName?: string;
  }) => {
    if (!churchId || !params.counselorId || !params.actorId || params.guestIds.length === 0) {
      return { success: false, error: "Les informations nécessaires à l'historique sont incomplètes." };
    }

    const sentAt = new Date().toISOString();
    const rows = [...new Set(params.guestIds)].map(guestId => ({
      church_id: churchId,
      guest_id: guestId,
      counselor_id: params.counselorId,
      sent_by: params.actorId
    }));
    const { error } = await supabase.from(TABLE).insert(rows);
    if (error) return { success: false, error: error.message };

    setLatestByGuestAndCounselor(prev => {
      const next = { ...prev };
      rows.forEach(row => { next[reminderHistoryKey(row.guest_id, row.counselor_id)] = sentAt; });
      return next;
    });
    setLatestActorByGuestAndCounselor(prev => {
      const next = { ...prev };
      rows.forEach(row => { next[reminderHistoryKey(row.guest_id, row.counselor_id)] = params.actorName || "Équipe d’intégration"; });
      return next;
    });
    return { success: true as const };
  }, [churchId]);

  return { latestByGuestAndCounselor, latestActorByGuestAndCounselor, available, loading, recordSent };
}
