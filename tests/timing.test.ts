import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PlaybackClock } from '../src/lib/clock.ts';
import { EMPTY_RAW, buildModel, fmtLap, snapshot } from '../src/lib/timing.ts';
import type { RawData } from '../src/lib/timing.ts';

const T0 = Date.parse('2026-01-01T00:00:00Z');
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const driver = (n: number) => ({ driver_number: n, full_name: `D${n}`, name_acronym: `D${n}`, team_name: 'T', team_colour: null });
const lap = (d: number, n: number, start: number | null, s: [number, number, number]) => ({
  driver_number: d, lap_number: n, date_start: start === null ? null : at(start),
  duration_sector_1: s[0], duration_sector_2: s[1], duration_sector_3: s[2],
  lap_duration: s[0] + s[1] + s[2], is_pit_out_lap: false,
});
const raw = (r: Partial<RawData>): RawData => ({ ...EMPTY_RAW, drivers: [driver(1), driver(2)], ...r });

test('周回が終わるまでタイムを先出ししない', () => {
  const m = buildModel(raw({ laps: [lap(1, 1, 0, [30, 30, 30])] }), true, false);
  const mid = snapshot(m, T0 + 45_000)[0];
  assert.deepEqual(mid.sectors.map(s => s.time), [30, null, null]);
  assert.equal(mid.last, null);
  assert.equal(mid.best, null);
  assert.equal(snapshot(m, T0 + 90_000)[0].last, 90);
});

test('決勝はベストラップ順ではなく position 順に並ぶ', () => {
  const m = buildModel(raw({
    laps: [lap(1, 1, 0, [31, 31, 31]), lap(2, 1, 0, [30, 30, 30])],
    position: [{ date: at(0), driver_number: 1, position: 1 }, { date: at(0), driver_number: 2, position: 2 }],
    intervals: [{ date: at(5), driver_number: 2, gap_to_leader: 1.2, interval: '+1 LAP' }],
  }), true, false);
  const rows = snapshot(m, T0 + 100_000);
  assert.deepEqual(rows.map(r => r.driver.driver_number), [1, 2]);
  assert.deepEqual([rows[0].gap, rows[1].gap, rows[1].interval], ['LEADER', '+1.200', '+1 LAP']);
});

test('全体ベストは紫、自己ベストは緑、更新なしは黄', () => {
  const m = buildModel(raw({
    laps: [lap(1, 1, 0, [30, 30, 30]), lap(2, 1, 1, [32, 30, 30]), lap(2, 2, 93, [31, 30, 30]), lap(2, 3, 184, [33, 30, 30])],
  }), true, false);
  assert.equal(m.laps.get(1)![0].sectorMarks[0], 'purple');
  assert.deepEqual(m.laps.get(2)!.slice(1).map(l => l.sectorMarks[0]), ['green', 'yellow']);
});

test('開始時刻が欠けた周は前後の周から補う', () => {
  const m = buildModel(raw({ laps: [lap(1, 1, null, [30, 30, 30]), lap(1, 2, 90, [30, 30, 30])] }), true, false);
  assert.equal(m.laps.get(1)![0].start, T0);
});

test('予選は最新フェーズのベストで差を計算する', () => {
  const rc = (s: number, q: number) => ({ date: at(s), category: 'SessionStatus', flag: null, scope: null, message: '', driver_number: null, qualifying_phase: q });
  const m = buildModel(raw({
    laps: [lap(1, 1, 0, [29, 30, 30]), lap(2, 1, 0, [30, 30, 30]), lap(2, 2, 200, [29, 30, 31.5]), lap(1, 2, 200, [30, 30, 30])],
    race_control: [rc(0, 1), rc(150, 2)],
  }), false, false);
  const one = snapshot(m, T0 + 400_000).find(r => r.driver.driver_number === 1)!;
  assert.equal(one.best, 90);
});

test('抹消されたタイムはベストから外し、復活したら戻す', () => {
  const rc = (s: number, message: string) => ({ date: at(s), category: 'Other', flag: null, scope: null, message, driver_number: null });
  const laps = [lap(1, 1, 0, [30, 30, 30]), lap(1, 2, 90, [29, 29, 29])];
  const del = rc(200, 'CAR 1 (AAA) TIME 1:27.000 DELETED - TRACK LIMITS AT TURN 1 LAP 2 18:08:22');
  const best = (control: ReturnType<typeof rc>[], t: number) =>
    snapshot(buildModel(raw({ laps, race_control: control }), false, false), T0 + t * 1000).find(r => r.driver.driver_number === 1)!.best;
  assert.equal(best([del], 190), 87);
  assert.equal(best([del], 210), 90);
  assert.equal(best([del, rc(220, 'CAR 1 (AAA) LAP 2 WILL BE REINSTATED')], 230), 87);
});

test('再生中のシークが有効で、終端から再生すると先頭に戻る', () => {
  const c = new PlaybackClock();
  c.setRange(1000, 100_000);
  c.seek(1000);
  c.play();
  c.seek(50_000);
  assert.ok(Math.abs(c.now() - 50_000) < 100);
  assert.ok(c.playing);
  c.seek(100_000);
  c.pause();
  c.play();
  assert.ok(c.now() < 1100);
});

test('ラップタイムの繰り上がりを正しく表示する', () => {
  assert.equal(fmtLap(59.9996), '1:00.000');
  assert.equal(fmtLap(83.4), '1:23.400');
});
