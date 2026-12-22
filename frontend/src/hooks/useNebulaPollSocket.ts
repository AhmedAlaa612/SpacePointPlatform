import { useEffect, useRef, useState } from "react";
import { toWsBaseUrl } from "@/api/client";
import type { NebulaPollResults, NebulaPollStatus, NebulaSlide } from "@/types/nebula";

export type NebulaPollMessage =
  | {
      type: "vote_update";
      payload: {
        join_code: string;
        status: NebulaPollStatus;
        total_votes: number;
        results: NebulaPollResults;
      };
    }
  | {
      type: "poll_state";
      payload: {
        join_code: string;
        status: NebulaPollStatus;
        total_votes: number;
        question?: NebulaSlide & { pair_choices?: string[] };
        results?: NebulaPollResults | null;
      };
    };

const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 20000;

export function useNebulaPollSocket(
  joinCode: string | null | undefined,
  onMessage: (msg: NebulaPollMessage) => void,
) {
  const [connected, setConnected] = useState(false);
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  useEffect(() => {
    if (!joinCode) return;
    const code = joinCode.trim().toUpperCase();
    let cancelled = false;
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = () => {
      const url = `${toWsBaseUrl()}/ws/nebula/polls/${encodeURIComponent(code)}`;
      const socket = new WebSocket(url);
      ws = socket;

      socket.onopen = () => {
        if (cancelled) return;
        attempt = 0;
        setConnected(true);
      };

      socket.onclose = () => {
        if (cancelled) return;
        setConnected(false);
        const delay =
          Math.min(BASE_DELAY_MS * 2 ** attempt, MAX_DELAY_MS) * (0.75 + Math.random() * 0.5);
        attempt += 1;
        timer = setTimeout(connect, delay);
      };

      socket.onmessage = (ev) => {
        try {
          onMessageRef.current(JSON.parse(ev.data) as NebulaPollMessage);
        } catch {
          // Ignore malformed frame
        }
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    };
  }, [joinCode]);

  return { connected };
}
