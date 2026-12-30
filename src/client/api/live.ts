import { useEffect } from "react";

export type LiveTopic = "events" | "chat" | "social" | "crew";

/** Reloads that follow each other quickly are merged, so a busy chat stays within the limits. */
export const minReloadGapMs = 2_000;
/** While connected, a slow refresh covers what the server does not announce. */
export const connectedRefreshMs = 60_000;
/** The server sends a message at least every 30 seconds. */
const silenceMs = 75_000;
const maxRetryMs = 30_000;
const sessionEnded = 4401;

type Listener = (topic: LiveTopic | null) => void;
const listeners = new Set<Listener>();
let connected = false;

/** `null` stands for everything, after a new connection or lost hints. */
export function parseLiveMessage(data: unknown): LiveTopic | null | undefined {
  if (typeof data !== "string") return undefined;
  try {
    const message = JSON.parse(data) as { type?: unknown; topic?: unknown } | null;
    if (message?.type === "resync") return null;
    const topics: readonly unknown[] = ["events", "chat", "social", "crew"];
    if (message?.type === "changed" && topics.includes(message.topic)) {
      return message.topic as LiveTopic;
    }
  } catch {
    // Unknown messages are ignored, for example from a newer server.
  }
  return undefined;
}

export function retryDelay(attempt: number, random: number): number {
  return Math.min(maxRetryMs, 1_000 * 2 ** Math.min(attempt, 10)) * (0.5 + random / 2);
}

/** Runs at once, but at most once per gap. A call in between is made up for at its end. */
export function throttled(run: () => void, gapMs: number) {
  let last = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const call = () => {
    if (timer !== undefined) return;
    const wait = last + gapMs - Date.now();
    const fire = () => {
      timer = undefined;
      last = Date.now();
      run();
    };
    if (wait <= 0) fire();
    else timer = setTimeout(fire, wait);
  };
  return { call, cancel: () => clearTimeout(timer) };
}

/** Keeps one connection open for the whole page until the returned function is called. */
export function connectLive(onSessionEnded: () => void): () => void {
  let socket: WebSocket | null = null;
  let attempt = 0;
  let stopped = false;
  let retry: number | undefined;
  let silence: number | undefined;

  const listen = () => {
    window.clearTimeout(silence);
    const current = socket;
    silence = window.setTimeout(() => {
      // Closing a dead connection can take long, so do not wait for it.
      current?.close();
      lost(current);
    }, silenceMs);
  };
  const lost = (from: WebSocket | null) => {
    if (stopped || from !== socket) return;
    socket = null;
    connected = false;
    window.clearTimeout(silence);
    window.clearTimeout(retry);
    retry = window.setTimeout(open, retryDelay(attempt++, Math.random()));
  };
  const open = () => {
    window.clearTimeout(retry);
    if (stopped || socket) return;
    const url = new URL("/api/live", window.location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const next = new WebSocket(url);
    socket = next;
    listen();
    next.onmessage = (event) => {
      if (next !== socket) return;
      connected = true;
      attempt = 0;
      listen();
      const topic = parseLiveMessage(event.data);
      if (topic !== undefined) for (const listener of [...listeners]) listener(topic);
    };
    next.onclose = (event) => {
      if (event.code === sessionEnded && next === socket) onSessionEnded();
      lost(next);
    };
  };
  open();
  window.addEventListener("online", open);
  return () => {
    stopped = true;
    connected = false;
    window.removeEventListener("online", open);
    window.clearTimeout(retry);
    window.clearTimeout(silence);
    socket?.close();
  };
}

/**
 * Reloads when the server announces a change of one of the topics. Without a connection it
 * falls back to polling. Hidden pages catch up when they are shown again.
 */
export function useLiveReload(
  topics: readonly LiveTopic[],
  reload: () => Promise<void>,
  fallbackMs: number,
): void {
  const key = topics.join();
  useEffect(() => {
    let last = Date.now();
    const { call, cancel } = throttled(() => {
      last = Date.now();
      if (!document.hidden) void reload();
    }, minReloadGapMs);
    const listener: Listener = (topic) => {
      if (topic === null || key.split(",").includes(topic)) call();
    };
    listeners.add(listener);
    const timer = window.setInterval(
      () => {
        if (!connected || Date.now() - last >= connectedRefreshMs) call();
      },
      Math.max(fallbackMs, minReloadGapMs),
    );
    return () => {
      listeners.delete(listener);
      window.clearInterval(timer);
      cancel();
    };
  }, [key, reload, fallbackMs]);
}
