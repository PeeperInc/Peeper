import { useEffect, useState } from 'react';
import * as api from '../api.js';
import { resource } from '../utils/tabResource.mjs';

export function createTabData() {
  return {
    gift: resource(async () => (await api.getGiftCatalog()).gifts ?? [], 60000),
    longevity: resource(async () => (await api.getLongevityBoard()).leaderboard ?? [], 15000),
    gifts: resource(async () => (await api.getGiftsBoard()).leaderboard ?? [], 15000),
    families: resource(async () => (await api.getFamilyLeaderboard(50)).leaderboard ?? [], 15000),
  };
}

export function useTabData<T>(source: ReturnType<typeof resource<T>>) {
  const [data, setData] = useState(source.peek);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    source.load().then(result => {
      if (!cancelled) setData(result);
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => { cancelled = true; };
  }, [source, attempt]);
  return { data, failed, retry: () => { setFailed(false); setAttempt(n => n + 1); } };
}
