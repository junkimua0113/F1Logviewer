import { fetchRows, iso } from '../api/openf1.ts';
import type { LocationData } from '../api/openf1.ts';

export const CHUNK_MS = 180_000;
const MAX_GAP_MS = 2500;

interface Track { t: number[]; x: number[]; y: number[] }
type Chunk = Map<number, Track>;

export interface CarPoint { x: number; y: number }

/**
 * 全車の位置を3分単位で取得・保持する。
 * 1台ずつ全セッション分を取る方式に比べ、再生開始が早くリクエスト数も少ない。
 */
export class LocationStore {
  private chunks = new Map<number, Chunk>();
  private pending = new Set<number>();
  private retryAt = new Map<number, number>();
  private sessionKey: number;
  /** ライブ時、この時刻以降はポーリングで届く */
  liveFrom = Infinity;

  constructor(sessionKey: number) {
    this.sessionKey = sessionKey;
  }

  private index(t: number) {
    return Math.floor(t / CHUNK_MS);
  }

  isReady(t: number) {
    const i = this.index(t);
    return this.chunks.has(i) || i * CHUNK_MS >= this.liveFrom;
  }

  /** t を含む区間と、その先 ahead 個を必要なら取得する */
  ensure(t: number, ahead: number, max: number, signal: AbortSignal) {
    const first = this.index(t);
    for (let i = first; i <= first + ahead && i * CHUNK_MS <= max; i++) {
      if (this.pending.size >= 2) return;
      if (this.chunks.has(i) || this.pending.has(i) || i * CHUNK_MS >= this.liveFrom) continue;
      if ((this.retryAt.get(i) ?? 0) > Date.now()) continue;
      void this.load(i, i === first ? 1 : 4, signal);
    }
  }

  private async load(i: number, priority: number, signal: AbortSignal) {
    this.pending.add(i);
    try {
      const q = `session_key=${this.sessionKey}&date>=${iso(i * CHUNK_MS)}&date<=${iso((i + 1) * CHUNK_MS)}`;
      const rows = await fetchRows<LocationData>('location', q, { signal, priority });
      this.chunks.set(i, new Map());
      this.add(rows);
    } catch (e) {
      if (!signal.aborted) {
        console.warn('位置データの取得に失敗。10秒後に再試行します', e);
        this.retryAt.set(i, Date.now() + 10_000);
      }
    } finally {
      this.pending.delete(i);
    }
  }

  /** 行を追加し、最も新しい時刻を返す */
  add(rows: LocationData[]): number {
    let latest = 0;
    const parsed = rows.map(r => ({ r, t: Date.parse(r.date) })).sort((a, b) => a.t - b.t);
    for (const { r, t } of parsed) {
      latest = t;
      if (r.x === 0 && r.y === 0) continue; // 0,0 は「位置なし」
      const i = this.index(t);
      let chunk = this.chunks.get(i);
      if (!chunk) this.chunks.set(i, (chunk = new Map()));
      let tr = chunk.get(r.driver_number);
      if (!tr) chunk.set(r.driver_number, (tr = { t: [], x: [], y: [] }));
      if (tr.t.length && t <= tr.t[tr.t.length - 1]) continue;
      tr.t.push(t);
      tr.x.push(r.x);
      tr.y.push(r.y);
    }
    return latest;
  }

  at(driver: number, t: number): CarPoint | null {
    const i = this.index(t);
    const cur = this.chunks.get(i)?.get(driver);
    const k = cur ? upperBound(cur.t, t) : 0; // cur.t[k-1] <= t < cur.t[k]
    const [a, ai] = cur && k > 0 ? [cur, k - 1] : lastOf(this.chunks.get(i - 1)?.get(driver));
    const [b, bi] = cur && k < cur.t.length ? [cur, k] : firstOf(this.chunks.get(i + 1)?.get(driver));
    if (!a) return b && b.t[bi] - t < MAX_GAP_MS ? { x: b.x[bi], y: b.y[bi] } : null;
    // 欠測が長い区間は補間せず最後の位置で止める(コース外を横切るのを防ぐ)
    if (!b || b.t[bi] - a.t[ai] > MAX_GAP_MS) return { x: a.x[ai], y: a.y[ai] };
    const f = (t - a.t[ai]) / (b.t[bi] - a.t[ai]);
    return { x: a.x[ai] + (b.x[bi] - a.x[ai]) * f, y: a.y[ai] + (b.y[bi] - a.y[ai]) * f };
  }
}

const lastOf = (tr?: Track): [Track | undefined, number] => [tr, tr ? tr.t.length - 1 : 0];
const firstOf = (tr?: Track): [Track | undefined, number] => [tr, 0];

/** arr[i] > t となる最初の i */
export function upperBound(arr: number[], t: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
