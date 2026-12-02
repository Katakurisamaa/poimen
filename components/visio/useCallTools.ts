"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CallCommand, CallSnapshot } from "@/types/visio-call";

export function useCallTools({ room, peerId, name, isHost, enabled }: { room: string; peerId: string; name: string; isHost: boolean; enabled: boolean }) {
  const [snapshot, setSnapshot] = useState<CallSnapshot | null>(null);
  const [error, setError] = useState("");
  const [offeredKey, setOfferedKey] = useState("");
  const latest = useRef<CallSnapshot | null>(null);
  const endpoint = `/api/visio/call?room=${encodeURIComponent(room)}`;

  const commit = useCallback((next: CallSnapshot, onlyKey?: string) => {
    const previous = latest.current;
    if (onlyKey && previous?.key !== onlyKey) return;
    if (previous && next.version < previous.version) return;
    if (previous?.key === next.key && previous.version === next.version && previous.members.length === next.members.length && previous.joined === next.joined) return;
    latest.current = next;
    setSnapshot(next);
  }, []);

  const request = useCallback(async (key?: string, command?: CallCommand, signal?: AbortSignal): Promise<CallSnapshot | null> => {
    const response = await fetch(endpoint, {
      cache: "no-store", signal, keepalive: command?.action === "leave",
      method: command ? "POST" : "GET",
      headers: { ...(command ? { "Content-Type": "application/json" } : {}), ...(key ? { "X-Visio-Call": key } : {}) },
      body: command ? JSON.stringify(command) : undefined,
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.error || "Les outils d’appel sont indisponibles.");
    return body;
  }, [endpoint]);

  const offerKey = useCallback((key: string) => {
    if (/^[a-f0-9-]{36}$/i.test(key) && latest.current?.key !== key) setOfferedKey(key);
  }, []);

  useEffect(() => {
    if (!enabled || (!isHost && !offeredKey)) return;
    const controller = new AbortController();
    let refreshing = false;
    let lastHeartbeat = 0;
    const { signal } = controller;
    const refresh = async () => {
      if (refreshing) return;
      const before = latest.current;
      refreshing = true;
      try {
        const key = offeredKey || before?.key;
        let next = await request(key, undefined, signal);
        if (!next && before && key !== before.key) next = await request(before.key, undefined, signal);
        if (!next && isHost && (!offeredKey || before?.isOrganizer)) {
          next = await request(undefined, { action: "open", name, peerId }, signal);
          lastHeartbeat = Date.now();
        } else if (next) {
          const member = next.members.find(entry => entry.id === next?.me);
          if (!member || member.peerId !== peerId || Date.now() - lastHeartbeat > 30_000) {
            next = await request(next.key, { action: member ? "heartbeat" : "join", name, peerId }, signal);
            lastHeartbeat = Date.now();
          }
        }
        if (signal.aborted) return;
        if (next) {
          commit(next);
          setError("");
          if (offeredKey && next.key !== offeredKey) setOfferedKey(next.key);
        } else if (latest.current === before) {
          latest.current = null;
          setSnapshot(null);
          setOfferedKey("");
        }
      } catch (reason) {
        if (!signal.aborted) setError(reason instanceof Error ? reason.message : "Les outils d’appel sont indisponibles.");
      } finally {
        refreshing = false;
      }
    };
    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 3200);
    window.addEventListener("online", refresh);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener("online", refresh);
    };
  }, [enabled, isHost, offeredKey, name, peerId, request, commit]);

  const send = useCallback(async (command: CallCommand) => {
    const existing = latest.current;
    if (!existing) return false;
    try {
      const next = await request(existing.key, command);
      if (next) commit(next, existing.key);
      setError("");
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "L’action n’a pas été enregistrée.");
      return false;
    }
  }, [request, commit]);

  const leave = useCallback(() => {
    const existing = latest.current;
    if (existing) void request(existing.key, { action: "leave" }).catch(() => {});
  }, [request]);

  return { snapshot: enabled ? snapshot : null, error, send, leave, offerKey, setError };
}
