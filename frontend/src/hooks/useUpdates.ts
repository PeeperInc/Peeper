import { useEffect, useRef } from 'react';
import { sessionExpired, updatesTicket } from '../api.js';

type Topic = 'global' | 'family' | 'arena' | 'gifts';
type Wake = (topic?: Topic) => void;
const listeners = new Set<Wake>();
let linked = false;

function available() {
  return !document.hidden && navigator.onLine !== false && !sessionExpired();
}

export function useUpdates(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let generation = 0;
    let retry = 1000;
    let timer: number | undefined;
    let socket: WebSocket | undefined;
    function reset() {
      generation++;
      linked = false;
      clearTimeout(timer);
      socket?.close();
      socket = undefined;
    }
    function reconnect() {
      reset();
      if (!available()) return;
      timer = window.setTimeout(connect, retry + Math.random() * 500);
      retry = Math.min(60000, retry * 2);
    }
    async function connect() {
      reset();
      if (!available() || !window.WebSocket) return;
      const attempt = generation;
      try {
        const { ticket } = await updatesTicket();
        if (attempt !== generation || !available()) return;
        const url = new URL('/api/frontier/live', location.href);
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(url);
        socket = ws;
        timer = window.setTimeout(reconnect, 10000);
        ws.onopen = () => { if (attempt === generation) ws.send(JSON.stringify({ type: 'auth', ticket })); };
        ws.onclose = () => { if (attempt === generation) reconnect(); };
        ws.onmessage = ({ data }) => {
          if (attempt !== generation) return;
          let msg;
          try { msg = JSON.parse(data); } catch { return; }
          if (msg.type === 'subscribed') {
            clearTimeout(timer);
            retry = 1000;
            linked = true;
            listeners.forEach(wake => wake());
          } else if (msg.type === 'invalidate' && linked) {
            listeners.forEach(wake => wake(msg.topic));
          }
        };
      } catch { if (attempt === generation) reconnect(); }
    }
    const events = ['online', 'offline', 'peeper:expired'];
    events.forEach(event => window.addEventListener(event, connect));
    document.addEventListener('visibilitychange', connect);
    connect();
    return () => {
      events.forEach(event => window.removeEventListener(event, connect));
      document.removeEventListener('visibilitychange', connect);
      reset();
    };
  }, [enabled]);
}

// One in-flight refresh per hook. Coalesce bursts and keep polling as a fallback.
export function useRefresh(task: () => unknown, enabled: boolean, delay: number, topic?: Topic) {
  const latest = useRef(task);
  latest.current = task;
  useEffect(() => {
    if (!enabled) return;
    let stopped = false, running = false, dirty = false;
    let timer: number | undefined;
    async function refresh() {
      clearTimeout(timer);
      if (stopped || !available()) return;
      if (running) { dirty = true; return; }
      running = true;
      try { await latest.current(); }
      catch { /* The next refresh reconciles transient failures. */ }
      finally {
        running = false;
        if (!stopped && available()) {
          const period = linked && topic ? Math.max(delay, 30000) : delay;
          timer = window.setTimeout(refresh, dirty ? 250 : period);
          dirty = false;
        }
      }
    }
    const wake = (changed?: Topic) => {
      if (changed && changed !== topic) return;
      clearTimeout(timer);
      timer = window.setTimeout(refresh, 200);
    };
    if (topic) listeners.add(wake);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    refresh();
    return () => {
      stopped = true;
      listeners.delete(wake);
      clearTimeout(timer);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled, delay, topic]);
}
