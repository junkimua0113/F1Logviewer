import type {
  Driver, IntervalData, LapData, PitData, PositionData, RaceControlData, SessionResult, StintData,
} from '../api/openf1.ts';
import { upperBound } from './locationStore.ts';

export interface RawData {
  drivers: Driver[];
  laps: LapData[];
  position: PositionData[];
  intervals: IntervalData[];
  stints: StintData[];
  pit: PitData[];
  race_control: RaceControlData[];
  session_result: SessionResult[];
}

export const EMPTY_RAW: RawData = {
  drivers: [], laps: [], position: [], intervals: [], stints: [], pit: [], race_control: [], session_result: [],
};

/** purple=全体ベスト green=自己ベスト yellow=更新なし */
export type Mark = 'purple' | 'green' | 'yellow';

export interface Lap {
  driver: number;
  n: number;
  start: number;
  /** 各セクター通過時刻。不明なら Infinity (=まだ表示しない) */
  ends: [number, number, number];
  sectors: [number | null, number | null, number | null];
  duration: number | null;
  segments: number[][];
  sectorMarks: (Mark | null)[];
  lapMark: Mark | null;
  /** トラックリミット等で抹消された時刻。抹消されていなければ Infinity */
  deletedAt: number;
}

interface Series<T> { t: number[]; v: T[] }

export interface TimingModel {
  isRace: boolean;
  drivers: Driver[];
  laps: Map<number, Lap[]>;
  allLaps: Lap[];
  position: Map<number, Series<number>>;
  intervals: Map<number, Series<IntervalData>>;
  stints: Map<number, StintData[]>;
  pits: Map<number, { from: number; to: number; at: number }[]>;
  results: Map<number, SessionResult>;
  control: { t: number; row: RaceControlData }[];
  /** 予選 Q1/Q2/Q3 の開始時刻 */
  phases: number[];
  hasSegments: boolean;
  totalLaps: number;
  finished: boolean;
}

export interface SectorCell { time: number | null; mark: Mark | null; segments: number[]; stale: boolean }

export interface TowerRow {
  driver: Driver;
  position: number | null;
  lap: number;
  gap: string;
  interval: string;
  last: number | null;
  lastMark: Mark | null;
  best: number | null;
  isFastest: boolean;
  sectors: SectorCell[];
  compound: string | null;
  tyreAge: number | null;
  pitCount: number;
  status: '' | 'PIT' | 'OUT' | 'FIN';
}

const sec = (v: number | null | undefined) => (typeof v === 'number' && v > 0 ? v : null);

function groupBy<T extends { driver_number: number }>(rows: T[]): Map<number, T[]> {
  const m = new Map<number, T[]>();
  for (const r of rows) {
    const list = m.get(r.driver_number);
    if (list) list.push(r);
    else m.set(r.driver_number, [r]);
  }
  return m;
}

function toSeries<T extends { driver_number: number; date: string }, V>(rows: T[], pick: (r: T) => V) {
  const out = new Map<number, Series<V>>();
  for (const [d, list] of groupBy(rows)) {
    const s = list.map(r => ({ t: Date.parse(r.date), v: pick(r) })).sort((a, b) => a.t - b.t);
    out.set(d, { t: s.map(p => p.t), v: s.map(p => p.v) });
  }
  return out;
}

function seriesAt<T>(s: Series<T> | undefined, t: number): T | undefined {
  return s?.v[upperBound(s.t, t) - 1];
}

/** 欠けている開始時刻・通過時刻を前後の周から補う */
function normalizeLaps(rows: LapData[], isRace: boolean): Lap[] {
  const src = [...rows].sort((a, b) => a.lap_number - b.lap_number);
  const start = src.map(l => (l.date_start ? Date.parse(l.date_start) : NaN));
  for (let i = 1; i < src.length; i++) {
    const d = sec(src[i - 1].lap_duration);
    if (isNaN(start[i]) && d) start[i] = start[i - 1] + d * 1000;
  }
  for (let i = src.length - 2; i >= 0; i--) {
    const d = sec(src[i].lap_duration);
    if (isNaN(start[i]) && d) start[i] = start[i + 1] - d * 1000;
  }
  const laps: Lap[] = [];
  src.forEach((l, i) => {
    if (isNaN(start[i])) return;
    const s1 = sec(l.duration_sector_1);
    const s2 = sec(l.duration_sector_2);
    const s3 = sec(l.duration_sector_3);
    const duration = sec(l.lap_duration);
    let e3 = duration ? start[i] + duration * 1000 : NaN;
    if (isNaN(e3) && s1 && s2 && s3) e3 = start[i] + (s1 + s2 + s3) * 1000;
    if (isNaN(e3) && isRace && i + 1 < src.length) e3 = start[i + 1];
    let e2 = s1 && s2 ? start[i] + (s1 + s2) * 1000 : NaN;
    if (isNaN(e2) && s3) e2 = e3 - s3 * 1000;
    let e1 = s1 ? start[i] + s1 * 1000 : NaN;
    if (isNaN(e1) && s2) e1 = e2 - s2 * 1000;
    const known = (v: number) => (isNaN(v) ? Infinity : v);
    laps.push({
      driver: l.driver_number,
      n: l.lap_number,
      start: start[i],
      ends: [known(e1), known(e2), known(e3)],
      sectors: [s1, s2, s3],
      duration,
      segments: [l.segments_sector_1, l.segments_sector_2, l.segments_sector_3]
        .map(s => (s ?? []).map(v => v ?? 0)),
      sectorMarks: [null, null, null],
      lapMark: null,
      deletedAt: Infinity,
    });
  });
  return laps;
}

/**
 * レースコントロールの通知から、抹消・復活したタイムを反映する。
 * 通知の周番号は計測データの周番号とずれることがあるため、ラップの特定にはタイムを使う。
 */
function applyDeletions(laps: Map<number, Lap[]>, control: TimingModel['control']) {
  const deleted = new Map<string, Lap>();
  for (const { t, row } of control) {
    const msg = row.message ?? '';
    const car = Number(msg.match(/^CAR (\d+)\b/)?.[1]);
    const id = `${car}-${msg.match(/\bLAP (\d+)\b/)?.[1]}`;
    if (/\bREINSTATED\b/.test(msg)) {
      const lap = deleted.get(id);
      if (lap) lap.deletedAt = Infinity;
      continue;
    }
    const time = msg.match(/\bTIME (\d+:\d\d\.\d{3}) DELETED\b/)?.[1];
    const lap = time && laps.get(car)?.find(l => fmtLap(l.duration) === time);
    if (!lap) continue;
    lap.deletedAt = t;
    deleted.set(id, lap);
  }
}

/** 記録された順に見て、その時点での全体ベスト/自己ベストを判定する */
function markBests(all: Lap[]) {
  const run = (time: (l: Lap) => number | null, at: (l: Lap) => number, set: (l: Lap, m: Mark) => void) => {
    let overall = Infinity;
    const personal = new Map<number, number>();
    const done = all.filter(l => time(l) !== null && at(l) < Infinity).sort((a, b) => at(a) - at(b));
    for (const l of done) {
      const v = time(l) as number;
      const pb = personal.get(l.driver) ?? Infinity;
      set(l, v <= overall ? 'purple' : v <= pb ? 'green' : 'yellow');
      overall = Math.min(overall, v);
      personal.set(l.driver, Math.min(pb, v));
    }
  };
  for (const i of [0, 1, 2]) run(l => l.sectors[i], l => l.ends[i], (l, m) => { l.sectorMarks[i] = m; });
  run(l => (l.deletedAt < Infinity ? null : l.duration), l => l.ends[2], (l, m) => { l.lapMark = m; });
}

export function buildModel(raw: RawData, isRace: boolean, finished: boolean): TimingModel {
  const laps = new Map<number, Lap[]>();
  for (const [d, rows] of groupBy(raw.laps)) laps.set(d, normalizeLaps(rows, isRace));
  const allLaps = [...laps.values()].flat();
  const control = raw.race_control
    .map(row => ({ t: Date.parse(row.date), row }))
    .sort((a, b) => a.t - b.t);
  applyDeletions(laps, control);
  markBests(allLaps);

  const pits: TimingModel['pits'] = new Map();
  for (const [d, rows] of groupBy(raw.pit)) {
    pits.set(d, rows.filter(p => p.date).map(p => {
      // date は滞在時間が確定した時刻 = ピットレーン出口。そこから逆算する
      const at = Date.parse(p.date as string);
      return { from: at - Math.min(p.lane_duration ?? 25, 90) * 1000, to: at, at };
    }));
  }

  const phases: number[] = [];
  for (const c of control) {
    const q = c.row.qualifying_phase;
    if (q && phases[q - 1] === undefined) phases[q - 1] = c.t;
  }

  return {
    isRace,
    drivers: raw.drivers,
    laps,
    allLaps,
    position: toSeries(raw.position, r => r.position),
    intervals: toSeries(raw.intervals, r => r),
    stints: new Map([...groupBy(raw.stints)].map(([d, s]) => [d, s.sort((a, b) => a.lap_start - b.lap_start)])),
    pits,
    results: new Map(raw.session_result.map(r => [r.driver_number, r])),
    control,
    phases: phases.filter(p => p !== undefined),
    hasSegments: allLaps.some(l => l.segments.some(s => s.some(v => v > 0))),
    totalLaps: allLaps.reduce((m, l) => Math.max(m, l.n), 0),
    finished,
  };
}

const fmtGap = (v: number | string | null | undefined) =>
  typeof v === 'number' ? `+${v.toFixed(3)}` : (v ?? '');

export function snapshot(m: TimingModel, t: number): TowerRow[] {
  let phase = -1;
  if (!m.isRace) m.phases.forEach((p, i) => { if (p <= t) phase = i; });
  const phaseOf = (time: number) => m.phases.reduce((acc, p, i) => (p <= time ? i : acc), 0);

  const rows = m.drivers.map(driver => {
    const d = driver.driver_number;
    const laps = m.laps.get(d) ?? [];
    let ci = -1;
    while (ci + 1 < laps.length && laps[ci + 1].start <= t) ci++;
    const cur = laps[ci];
    const prev = laps[ci - 1];

    let last: Lap | undefined;
    let best: Lap | undefined;
    let bestPhase = -1;
    for (let i = 0; i <= ci; i++) {
      const l = laps[i];
      if (l.ends[2] > t || !l.duration) continue;
      last = l;
      if (l.deletedAt <= t) continue;
      // 予選は直近に走ったフェーズ(Q1/Q2/Q3)のベストを採用
      const ph = phase >= 0 ? phaseOf(l.start) : 0;
      if (!best || ph > bestPhase || l.duration < (best.duration as number)) {
        best = l;
        bestPhase = ph;
      }
    }

    const sectors: SectorCell[] = [0, 1, 2].map(i => {
      const stale = !cur || cur.ends[i] > t;
      const l = stale ? prev : cur;
      const shown = l && l.ends[i] <= t ? l : undefined;
      return {
        time: shown?.sectors[i] ?? null,
        mark: shown?.sectorMarks[i] ?? null,
        segments: shown?.segments[i] ?? [],
        stale,
      };
    });

    const stints = m.stints.get(d) ?? [];
    const stint = cur && stints.filter(s => s.lap_start <= cur.n).at(-1);
    const pits = m.pits.get(d) ?? [];
    const res = m.results.get(d);
    const finalLap = laps[laps.length - 1];
    let status: TowerRow['status'] = '';
    if (pits.some(p => p.from <= t && t < p.to)) status = 'PIT';
    if (m.isRace && m.finished && finalLap) {
      const end = finalLap.ends[2];
      if (res?.dnf && t > Math.min(end, finalLap.start + 180_000)) status = 'OUT';
      else if (!res?.dnf && t >= end) status = 'FIN';
    }
    if (res?.dns || (m.finished && m.laps.size > 0 && !laps.length)) status = 'OUT';

    const iv = seriesAt(m.intervals.get(d), t);
    return {
      bestPhase,
      row: {
        driver,
        position: seriesAt(m.position.get(d), t) ?? null,
        lap: cur?.n ?? 0,
        gap: fmtGap(iv?.gap_to_leader),
        interval: fmtGap(iv?.interval),
        last: last?.duration ?? null,
        lastMark: last?.lapMark ?? null,
        best: best?.duration ?? null,
        isFastest: false,
        sectors,
        compound: stint?.compound ?? null,
        tyreAge: cur && stint ? (stint.tyre_age_at_start ?? 0) + cur.n - stint.lap_start : null,
        pitCount: pits.filter(p => p.at <= t).length,
        status,
      } satisfies TowerRow as TowerRow,
    };
  });

  rows.sort((a, b) =>
    (a.row.position ?? 99) - (b.row.position ?? 99) ||
    (m.isRace ? b.row.lap - a.row.lap : 0) ||
    (a.row.best ?? Infinity) - (b.row.best ?? Infinity) ||
    a.row.driver.driver_number - b.row.driver.driver_number);

  const fastest = Math.min(...rows.map(r => r.row.best ?? Infinity));
  const topPhase = Math.max(...rows.map(r => r.bestPhase));
  const leader = Math.min(...rows.filter(r => r.bestPhase === topPhase).map(r => r.row.best ?? Infinity));
  rows.forEach(({ row, bestPhase }, i) => {
    row.isFastest = row.best !== null && row.best === fastest;
    if (m.isRace) {
      if (i === 0 && row.lap > 0) {
        row.gap = 'LEADER';
        row.interval = '';
      }
    } else if (row.best !== null && bestPhase === topPhase) {
      row.gap = row.best === leader ? '' : `+${(row.best - leader).toFixed(3)}`;
      const ahead = rows[i - 1];
      row.interval = ahead?.row.best && ahead.bestPhase === topPhase && row.best >= ahead.row.best
        ? `+${(row.best - ahead.row.best).toFixed(3)}` : '';
    }
  });
  return rows.map(r => r.row);
}

export type TrackStatus = 'none' | 'green' | 'yellow' | 'sc' | 'vsc' | 'red' | 'chequered';

export function trackStatus(m: TimingModel, t: number): TrackStatus {
  let s: TrackStatus = 'none';
  for (const { t: at, row } of m.control) {
    if (at > t) break;
    const msg = (row.message ?? '').toUpperCase();
    if (row.category === 'SafetyCar') {
      if (msg.includes('DEPLOYED') && !msg.includes('MEDICAL')) s = msg.includes('VIRTUAL') || msg.includes('VSC') ? 'vsc' : 'sc';
    } else if (row.scope === 'Track' || row.flag === 'CHEQUERED') {
      if (row.flag === 'RED') s = 'red';
      else if (row.flag === 'CHEQUERED') s = 'chequered';
      else if (row.flag === 'GREEN' || row.flag === 'CLEAR') s = 'green';
      else if (row.flag?.includes('YELLOW') && s !== 'sc' && s !== 'vsc') s = 'yellow';
    }
  }
  return s;
}

/** 各周を最初に始めた車のラップ(レースの周送り用) */
export function leaderLaps(m: TimingModel): Lap[] {
  const first = new Map<number, Lap>();
  for (const l of m.allLaps) {
    const f = first.get(l.n);
    if (!f || l.start < f.start) first.set(l.n, l);
  }
  return [...first.values()].sort((a, b) => a.start - b.start);
}

/** コース図の元にする、全セクターが揃った最速ラップ */
export function referenceLap(m: TimingModel): Lap | undefined {
  let ref: Lap | undefined;
  for (const l of m.allLaps) {
    if (l.duration && l.sectors.every(Boolean) && (!ref || l.duration < (ref.duration as number))) ref = l;
  }
  return ref;
}

export function fmtLap(v: number | null): string {
  if (v === null) return '';
  const ms = Math.round(v * 1000);
  const min = Math.floor(ms / 60_000);
  const s = ((ms % 60_000) / 1000).toFixed(3);
  return min ? `${min}:${s.padStart(6, '0')}` : s;
}
