"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Circle, Users } from "lucide-react";
import { listIntegrationPresenceMembers } from "@/app/actions/auth";
import { getActiveUserInfo } from "@/lib/client-session";
import { getSafeSession, supabase } from "@/lib/supabase";
import styles from "./IntegrationPresence.module.css";

type PresenceMember = { id: string; name: string; role: string };
type PresencePayload = { user_id?: string; name?: string; role?: string };
type ConnectionState = "connecting" | "connected" | "unavailable";

export default function IntegrationPresence() {
  const [members, setMembers] = useState<PresenceMember[]>([]);
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let mounted = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const start = async () => {
      const session = await getSafeSession();
      const user = session?.user;
      const activeUser = getActiveUserInfo();
      let churchId = activeUser?.church_id;
      if (!churchId) {
        try {
          churchId = JSON.parse(localStorage.getItem("selected_church") || "null")?.id;
        } catch {
          churchId = null;
        }
      }
      if (!user?.id || !churchId || !mounted) {
        if (mounted) setConnection("unavailable");
        return;
      }

      const roster = await listIntegrationPresenceMembers(churchId);
      if (!mounted) return;
      const currentMember: PresenceMember = {
        id: user.id,
        name: activeUser?.firstName
          ? [activeUser.firstName, activeUser.lastName].filter(Boolean).join(" ")
          : activeUser?.display_name || user.email?.split("@")[0] || "Vous",
        role: activeUser?.role || "integration_conseiller"
      };
      const byId = new Map<string, PresenceMember>();
      for (const member of roster.members || []) byId.set(member.id, member);
      if (!byId.has(user.id)) byId.set(user.id, currentMember);
      setMembers([...byId.values()]);

      channel = supabase.channel(`integration-presence:${churchId}`, {
        config: { private: true, presence: { key: user.id } }
      });

      channel
        .on("presence", { event: "sync" }, () => {
          if (!mounted || !channel) return;
          const state = channel.presenceState<PresencePayload>();
          const nextOnline = new Set<string>();
          const liveMembers: PresenceMember[] = [];
          for (const [key, presences] of Object.entries(state)) {
            const entry = presences[0];
            const id = entry?.user_id || key;
            nextOnline.add(id);
            if (!byId.has(id) && entry) {
              liveMembers.push({
                id,
                name: entry.name || "Membre de l’équipe",
                role: entry.role || "integration_conseiller"
              });
            }
          }
          setOnlineIds(nextOnline);
          if (liveMembers.length) {
            setMembers(current => {
              const knownIds = new Set(current.map(member => member.id));
              return [...current, ...liveMembers.filter(member => !knownIds.has(member.id))];
            });
          }
        })
        .subscribe(async status => {
          if (!mounted) return;
          if (status === "SUBSCRIBED") {
            setConnection("connected");
            const result = await channel?.track({
              user_id: user.id,
              name: byId.get(user.id)?.name || currentMember.name,
              role: byId.get(user.id)?.role || currentMember.role
            }) || { error: new Error("Canal indisponible") };
            if (typeof result === "object" && result !== null && "error" in result && result.error && mounted) setConnection("unavailable");
          } else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(status)) {
            setConnection("unavailable");
            setOnlineIds(new Set());
          }
        });
    };

    void start().catch(() => {
      if (mounted) setConnection("unavailable");
    });

    return () => {
      mounted = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, []);

  const onlineCount = useMemo(() => onlineIds.size, [onlineIds]);
  const statusText = connection === "connected"
    ? `${onlineCount} en ligne · ${members.length} membres`
    : connection === "connecting" ? "Connexion en cours…" : "Présence indisponible";
  return (
    <section className={styles.presence} aria-label="Présence de l’équipe Intégration">
      <div className={styles.header}>
        <Users size={17} className={styles.icon} aria-hidden="true" />
        <div className={styles.copy}>
          <strong>Équipe Intégration</strong>
          <span className={styles.status} data-connected={connection === "connected"} role="status">{statusText}</span>
        </div>
        {members.length > 0 && (
          <button type="button" className={styles.toggle} aria-expanded={expanded} aria-controls="integration-presence-members" onClick={() => setExpanded(value => !value)}>
            {expanded ? "Masquer l’équipe" : "Voir l’équipe"}
            <ChevronDown size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      <ul className={styles.members} id="integration-presence-members" hidden={!expanded}>
        {members.map(member => {
          const online = connection === "connected" && onlineIds.has(member.id);
          const status = online ? "En ligne" : connection === "connected" ? "Hors ligne" : "Statut inconnu";
          return (
            <li key={member.id} className={styles.member}>
              <Circle size={9} fill={online ? "currentColor" : "none"} className={styles.dot} data-online={online} aria-hidden="true" />
              <span>{member.name}</span>
              <small>{status}</small>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
