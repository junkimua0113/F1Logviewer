export interface LabelTarget { d: number; x: number; y: number; hw: number }
export interface PlacedLabel { d: number; x: number; y: number; hw: number; alpha: number }

const HOLD = 600; // ms。重なり(または空き)がこの時間続いたときだけ、位置や表示を変える
const GLIDE = 90; // ms。位置の移動とフェードの時定数
const HALF_HEIGHT = 7;
const HIDDEN = -1;

type Box = [number, number, number, number];
interface State { slot: number; since: number | null; dx: number; dy: number; alpha: number }

const offsets = (hw: number): [number, number][] => [
  [0, -18], [0, 18], [hw + 11, 0], [-hw - 11, 0],
  [hw + 8, -14], [-hw - 8, -14], [hw + 8, 14], [-hw - 8, 14],
];

/**
 * 車のラベル位置を決める。毎フレーム最適な位置を選び直すとちらつくので、
 * 一度決めた位置を保ち、重なりが続いたときだけ滑らかに移す。
 */
export class LabelPlacer {
  private states = new Map<number, State>();
  private last: number | null = null;

  /** targets は優先順。now は実時間(ms) */
  place(targets: LabelTarget[], now: number, selected: number | null): PlacedLabel[] {
    const ease = this.last === null ? 1 : 1 - Math.exp(-Math.max(0, now - this.last) / GLIDE);
    this.last = now;
    const present = new Set(targets.map(t => t.d));
    for (const d of this.states.keys()) if (!present.has(d)) this.states.delete(d);

    const used: Box[] = targets.map(t => [t.x - 7, t.y - 7, t.x + 7, t.y + 7]);
    // 選択中 → 表示中 → 非表示の順に場所を確保し、順位の入れ替わりで追い出されないようにする
    const rank = (d: number) => (d === selected ? 0 : (this.states.get(d)?.slot ?? HIDDEN) >= 0 ? 1 : 2);
    const queue = [...targets].sort((a, b) => rank(a.d) - rank(b.d));
    const out: PlacedLabel[] = [];
    for (const t of queue) {
      const spots = offsets(t.hw);
      const box = ([dx, dy]: [number, number]): Box =>
        [t.x + dx - t.hw, t.y + dy - HALF_HEIGHT, t.x + dx + t.hw, t.y + dy + HALF_HEIGHT];
      const free = (i: number) => {
        const b = box(spots[i]);
        return !used.some(u => b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1]);
      };
      const best = spots.findIndex((_, i) => free(i));
      let s = this.states.get(t.d);
      if (!s) {
        const [dx, dy] = spots[Math.max(best, 0)];
        s = { slot: best, since: null, dx, dy, alpha: best < 0 ? 0 : 1 };
        this.states.set(t.d, s);
      } else if (s.slot >= 0 ? free(s.slot) : best < 0) {
        s.since = null; // 今の状態のままでよい
      } else {
        s.since ??= now;
        if (now - s.since >= HOLD) {
          if (s.slot < 0) [s.dx, s.dy] = spots[best]; // 再表示はその場でフェードイン
          s.slot = best < 0 && t.d === selected ? s.slot : best; // 選択中の車は隠さない
          s.since = null;
        }
      }
      if (t.d === selected && s.slot < 0) s.slot = 0;
      if (s.slot >= 0) {
        const [dx, dy] = spots[s.slot];
        s.dx += (dx - s.dx) * ease;
        s.dy += (dy - s.dy) * ease;
        used.push(box([dx, dy]));
      }
      s.alpha += ((s.slot >= 0 ? 1 : 0) - s.alpha) * ease;
      if (s.alpha > 0.02) out.push({ d: t.d, x: t.x + s.dx, y: t.y + s.dy, hw: t.hw, alpha: Math.min(1, s.alpha) });
    }
    return out;
  }
}
