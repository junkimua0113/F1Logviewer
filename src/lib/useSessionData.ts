import { useEffect, useState } from 'react';
import { LIVE_ENABLED, fetchRows, iso } from '../api/openf1.ts';
import type { CarData, LapData, LocationData, Session } from '../api/openf1.ts';
import type { CarPointRow } from '../components/TelemetryChart.tsx';
import type { CircuitPoint } from '../components/TrackMap.tsx';
import type { LocationStore } from './locationStore.ts';
import { EMPTY_RAW } from './timing.ts';
import type { Lap, RawData } from './timing.ts';

/** 終了したセッションの基本データ。切り替えて戻った時に、回数制限のあるAPIを再び呼ばないために保持する */
const finished = new Map<string, unknown[]>();

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface SessionData { raw: RawData; loading: boolean; error: string }

/** セッション1つ分のタイミングデータ。live の間は差分をポーリングする */
export function useSessionData(session: Session, live: boolean, store: LocationStore): SessionData {
  const [state, setState] = useState<SessionData>({ raw: EMPTY_RAW, loading: true, error: '' });

  useEffect(() => {
    const ctrl = new AbortController();
    const { signal } = ctrl;
    const key = `session_key=${session.session_key}`;
    const raw: RawData = { ...EMPTY_RAW };
    const put = <K extends keyof RawData>(name: K, rows: RawData[K]) => {
      raw[name] = rows;
      setState(s => ({ ...s, raw: { ...raw } }));
    };

    const load = async <K extends keyof RawData>(name: K, priority: number) => {
      const id = `${name}?${key}`;
      const rows = finished.get(id) ?? (await fetchRows(name, key, { signal, priority }));
      if (!live && rows.length) finished.set(id, rows);
      if (!signal.aborted) put(name, rows as RawData[K]);
    };

    // 最後に受け取った時刻より後だけを取得して追記する
    const append = async <K extends 'position' | 'intervals' | 'race_control' | 'pit'>(name: K) => {
      const have = raw[name] as { date: string | null }[];
      const since = have.reduce((m, r) => (r.date ? Math.max(m, Date.parse(r.date)) : m), 0);
      const q = since ? `${key}&date>=${iso(since)}` : key;
      const rows = await fetchRows<{ date: string }>(name, q, { signal });
      const fresh = rows.filter(r => Date.parse(r.date) > since);
      if (fresh.length && !signal.aborted) put(name, [...have, ...fresh] as RawData[K]);
    };

    const updateLaps = async () => {
      const from = raw.laps.reduce((m, l) => Math.max(m, l.lap_number), 0) - 3;
      const rows = await fetchRows<LapData>('laps', from > 0 ? `${key}&lap_number>=${from}` : key, { signal });
      if (signal.aborted) return;
      const id = (l: LapData) => `${l.driver_number}-${l.lap_number}`;
      const merged = new Map(raw.laps.map(l => [id(l), l]));
      for (const l of rows) merged.set(id(l), l);
      put('laps', [...merged.values()]);
    };

    const every = (ms: number, job: () => Promise<unknown>) => {
      const loop = async () => {
        while (!signal.aborted) {
          await new Promise(r => setTimeout(r, ms));
          if (signal.aborted) return;
          await job().catch(e => { if (!signal.aborted) console.warn('ライブ更新に失敗', e); });
        }
      };
      void loop();
    };

    (async () => {
      try {
        await Promise.all([load('drivers', 0), load('laps', 0), load('position', 0)]);
        if (signal.aborted) return;
        setState(s => ({ ...s, loading: false }));
        // 補助データは失敗しても本体の表示を止めない
        const extra = (['session_result', 'race_control', 'stints', 'pit', 'intervals'] as const)
          .filter(n => n !== 'intervals' || session.session_type === 'Race');
        await Promise.all(extra.map(n => load(n, 2).catch(e => {
          if (!signal.aborted) console.warn(`${n} を取得できませんでした`, e);
        })));
        if (!live || !LIVE_ENABLED || signal.aborted) return;

        let since = Date.now() - 20_000;
        store.liveFrom = since;
        every(3000, async () => {
          const rows = await fetchRows<LocationData>('location', `${key}&date>=${iso(since)}`, { signal, priority: 0 });
          since = Math.max(since, store.add(rows));
        });
        every(8000, updateLaps);
        every(10_000, () => append('position'));
        every(10_000, () => append('intervals'));
        every(12_000, () => append('race_control'));
        every(30_000, () => Promise.all([append('pit'), load('stints', 5)]));
      } catch (e) {
        if (!signal.aborted) setState(s => ({ ...s, loading: false, error: message(e) }));
      }
    })();
    return () => ctrl.abort();
  }, [session.session_key, session.session_type, live, store]);

  return state;
}

/** 基準ラップ1周分の軌跡からコース図を作る。サーキットごとにブラウザへ保存して再利用する */
export function useCircuit(session: Session, ref: Lap | undefined): CircuitPoint[] {
  const cacheKey = `circuit-${session.circuit_key}-${session.year}`;
  const [points, setPoints] = useState<CircuitPoint[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(cacheKey) ?? '[]') as CircuitPoint[];
    } catch {
      return [];
    }
  });
  const have = points.length > 0;

  useEffect(() => {
    if (!ref || have) return;
    const ctrl = new AbortController();
    const [e1, e2, e3] = ref.ends;
    const q = `session_key=${session.session_key}&driver_number=${ref.driver}&date>=${iso(ref.start)}&date<=${iso(e3)}`;
    fetchRows<LocationData>('location', q, { signal: ctrl.signal, priority: 0 })
      .then(rows => {
        const next = rows
          .filter(r => r.x !== 0 || r.y !== 0)
          .map(r => ({ ...r, t: Date.parse(r.date) }))
          .sort((a, b) => a.t - b.t)
          .map(r => ({ x: r.x, y: r.y, sector: r.t < e1 ? 0 : r.t < e2 ? 1 : 2 }));
        if (next.length < 50 || ctrl.signal.aborted) return;
        setPoints(next);
        try {
          localStorage.setItem(cacheKey, JSON.stringify(next));
        } catch { /* 保存できなくても表示には影響しない */ }
      })
      .catch(e => { if (!ctrl.signal.aborted) console.warn('コース図を取得できませんでした', e); });
    return () => ctrl.abort();
  }, [ref, have, session.session_key, cacheKey]);

  return points;
}

/** 選択中ドライバーのテレメトリー(1台につき1リクエスト) */
export function useCarData(sessionKey: number, driver: number | null, version: number) {
  const [cache, setCache] = useState<Record<number, CarPointRow[]>>({});
  const [failed, setFailed] = useState<number | null>(null);
  const cached = driver !== null && cache[driver] !== undefined;
  const wanted = driver !== null && (version > 0 || !cached);

  useEffect(() => {
    if (driver === null || !wanted) return;
    const ctrl = new AbortController();
    fetchRows<CarData>('car_data', `session_key=${sessionKey}&driver_number=${driver}`, { signal: ctrl.signal, priority: 3 })
      .then(rows => {
        const data = rows
          .map(r => ({ t: Date.parse(r.date), speed: r.speed, throttle: Math.min(100, r.throttle), brake: r.brake, n_gear: r.n_gear }))
          .sort((a, b) => a.t - b.t);
        setFailed(null);
        setCache(c => ({ ...c, [driver]: data }));
      })
      .catch(() => { if (!ctrl.signal.aborted) setFailed(driver); });
    return () => ctrl.abort();
  }, [sessionKey, driver, version, wanted]);

  return {
    data: driver === null ? undefined : cache[driver],
    failed: driver !== null && failed === driver && !cached,
  };
}
