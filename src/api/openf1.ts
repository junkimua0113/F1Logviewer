// OpenF1 API (https://openf1.org) の型定義と取得処理。
// 無料枠のレート制限 (3 req/秒・30 req/分) を超えないよう、全リクエストを1つのキューに通す。

export interface Session {
  session_key: number;
  session_name: string;
  session_type: string;
  date_start: string;
  date_end: string;
  gmt_offset: string;
  meeting_key: number;
  location: string;
  country_name: string;
  circuit_key: number;
  circuit_short_name: string;
  year: number;
  is_cancelled?: boolean;
}

export interface Driver {
  driver_number: number;
  full_name: string;
  name_acronym: string;
  team_name: string;
  team_colour: string | null;
}

export interface CarData {
  date: string;
  driver_number: number;
  rpm: number;
  speed: number;
  n_gear: number;
  throttle: number;
  brake: number;
}

export interface LocationData {
  date: string;
  driver_number: number;
  x: number;
  y: number;
}

export interface LapData {
  driver_number: number;
  lap_number: number;
  date_start: string | null;
  lap_duration: number | null;
  duration_sector_1: number | null;
  duration_sector_2: number | null;
  duration_sector_3: number | null;
  segments_sector_1?: (number | null)[] | null;
  segments_sector_2?: (number | null)[] | null;
  segments_sector_3?: (number | null)[] | null;
  is_pit_out_lap: boolean;
}

export interface PositionData { date: string; driver_number: number; position: number }

export interface IntervalData {
  date: string;
  driver_number: number;
  gap_to_leader: number | string | null;
  interval: number | string | null;
}

export interface StintData {
  driver_number: number;
  stint_number: number;
  compound: string | null;
  lap_start: number;
  lap_end: number;
  tyre_age_at_start: number | null;
}

export interface PitData {
  date: string | null;
  driver_number: number;
  lap_number: number;
  lane_duration?: number | null;
}

export interface RaceControlData {
  date: string;
  category: string;
  flag: string | null;
  scope: string | null;
  message: string;
  driver_number: number | null;
  qualifying_phase?: number | null;
}

export interface SessionResult {
  driver_number: number;
  position: number | null;
  dnf?: boolean;
  dns?: boolean;
  dsq?: boolean;
  number_of_laps?: number | null;
  /** レースは合計タイム、フリー走行はベスト。予選は [Q1, Q2, Q3] */
  duration?: number | (number | null)[] | null;
  gap_to_leader?: number | string | (number | string | null)[] | null;
}

// ローカルで `npm run dev` し、.env.local に OpenF1 の有料アカウントを設定した時だけ true (vite.config.ts)
declare const __LIVE_PROXY__: boolean;
export const LIVE_ENABLED = typeof __LIVE_PROXY__ !== 'undefined' && __LIVE_PROXY__;

const BASE_URL = LIVE_ENABLED ? `${import.meta.env.BASE_URL}openf1/v1` : 'https://api.openf1.org/v1';
const PER_SECOND = LIVE_ENABLED ? 6 : 3;
const PER_MINUTE = LIVE_ENABLED ? 58 : 29;

/** セッション開催中など、無料アクセスが制限されている */
export class RestrictedError extends Error {}

/** 画面の言語を切り替えても訳し直せるよう、文言ではなく種類で持つ */
export interface LoadError { restricted: boolean; detail: string }
export const toLoadError = (e: unknown): LoadError => ({
  restricted: e instanceof RestrictedError,
  detail: e instanceof Error ? e.message : String(e),
});

interface Job { priority: number; signal?: AbortSignal; run: () => void; cancel: () => void }

const queue: Job[] = [];
const sent: number[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

function pump() {
  clearTimeout(timer);
  for (let i = queue.length - 1; i >= 0; i--) {
    if (queue[i].signal?.aborted) queue.splice(i, 1)[0].cancel();
  }
  while (queue.length) {
    const now = Date.now();
    while (sent.length && now - sent[0] > 61_000) sent.shift();
    const lastSecond = sent.filter(t => now - t < 1100);
    let wait = 0;
    if (sent.length >= PER_MINUTE) wait = sent[0] + 61_000 - now;
    else if (lastSecond.length >= PER_SECOND) wait = lastSecond[0] + 1100 - now;
    if (wait > 0) {
      timer = setTimeout(pump, wait + 5);
      return;
    }
    let next = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].priority < queue[next].priority) next = i;
    sent.push(now);
    queue.splice(next, 1)[0].run();
  }
}

function slot(priority: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(new DOMException('Aborted', 'AbortError'));
    queue.push({ priority, signal, run: resolve, cancel });
    pump();
  });
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export interface FetchOptions { signal?: AbortSignal; priority?: number }

/**
 * query は `session_key=1&date>=2026-...` のような OpenF1 形式の文字列。
 * 範囲指定は必ず `>=` `<=` を使う。`date<...` は途中の経路で無視され、全件が返ることがある。
 */
export async function fetchRows<T>(endpoint: string, query: string, opt: FetchOptions = {}): Promise<T[]> {
  for (let attempt = 0; ; attempt++) {
    await slot(opt.priority ?? 5, opt.signal);
    const res = await fetch(`${BASE_URL}/${endpoint}?${query}`, { signal: opt.signal });
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await sleep(2 ** attempt * 1500);
      continue;
    }
    if (res.status === 404) return []; // OpenF1 は該当データなしを 404 で返す
    if (res.status === 401 || res.status === 403) {
      throw new RestrictedError(`HTTP ${res.status}`);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data: unknown = await res.json();
    return Array.isArray(data) ? (data as T[]) : [];
  }
}

export const iso = (ms: number) => new Date(ms).toISOString().replace('Z', '');
