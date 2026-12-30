import { useEffect, useMemo, useRef, useState } from 'react';
import type { Driver } from '../api/openf1.ts';
import type { PlaybackClock } from '../lib/clock.ts';
import { LabelPlacer } from '../lib/labelPlacer.ts';
import type { LocationStore } from '../lib/locationStore.ts';

export interface CircuitPoint { x: number; y: number; sector: number }

interface Props {
  circuit: CircuitPoint[];
  drivers: Driver[];
  store: LocationStore;
  clock: PlaybackClock;
  /** 順位順のドライバー番号。ラベルは上位から優先して配置する */
  order: number[];
  retired: Set<number>;
  selected: number | null;
  onSelect: (driver: number) => void;
}

const SECTOR_COLORS = ['#ff4b4b', '#3d9bff', '#ffd93d'];
const PADDING = 44;
const TOOLS = 30; // 右端の操作ボタンの分だけコースを左へ寄せる

export function TrackMap({ circuit, drivers, store, clock, order, retired, selected, onSelect }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLCanvasElement>(null);
  const carsRef = useRef<HTMLCanvasElement>(null);
  const dotsRef = useRef<{ d: number; x: number; y: number }[]>([]);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>()); // 触れている指(マウスは1点)
  const [labels] = useState(() => new LabelPlacer());
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [turn, setTurn] = useState<number | null>(null); // null = 自動
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(boxRef.current!);
    return () => ro.disconnect();
  }, []);

  const project = useMemo(() => {
    if (circuit.length < 2 || !size.w || !size.h) return null;
    const fit = (deg: number) => {
      const c = Math.cos((deg * Math.PI) / 180);
      const s = Math.sin((deg * Math.PI) / 180);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of circuit) {
        const x = p.x * c - p.y * s;
        const y = -(p.x * s + p.y * c);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      const scale = Math.min((size.w - PADDING * 2 - TOOLS) / (x1 - x0), (size.h - PADDING * 2) / (y1 - y0));
      return { c, s, scale, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
    };
    let f = fit(turn ?? 0);
    if (turn === null) {
      const side = fit(90);
      if (side.scale > f.scale) f = side;
    }
    const k = Math.max(f.scale, 1e-6) * view.zoom;
    return (x: number, y: number): [number, number] => [
      (size.w - TOOLS) / 2 + view.x + (x * f.c - y * f.s - f.cx) * k,
      size.h / 2 + view.y + (-(x * f.s + y * f.c) - f.cy) * k,
    ];
  }, [circuit, size, turn, view]);

  // コース(静的レイヤー)
  useEffect(() => {
    const ctx = prepare(trackRef.current, size);
    if (!ctx || !project) return;
    const pts = circuit.map(p => project(p.x, p.y));
    const closed = [...pts, pts[0]];
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const [width, color] of [[15, '#3b414d'], [11, '#14161b']] as const) {
      ctx.beginPath();
      smooth(ctx, closed);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    ctx.font = '700 12px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const sector of [0, 1, 2]) {
      const from = circuit.findIndex(p => p.sector === sector);
      if (from < 0) continue;
      let to = from;
      while (to < circuit.length && circuit[to].sector === sector) to++;
      const part = closed.slice(from, to + 1);
      ctx.beginPath();
      smooth(ctx, part);
      ctx.lineWidth = 3;
      ctx.strokeStyle = SECTOR_COLORS[sector];
      ctx.stroke();
      // セクター境界線
      const [a, b] = [part[0], part[Math.min(2, part.length - 1)]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const n = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
      ctx.beginPath();
      ctx.moveTo(a[0] + n[0] * 12, a[1] + n[1] * 12);
      ctx.lineTo(a[0] - n[0] * 12, a[1] - n[1] * 12);
      ctx.lineWidth = sector === 0 ? 4 : 2.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      const mid = part[Math.floor(part.length / 2)];
      const next = part[Math.min(Math.floor(part.length / 2) + 1, part.length - 1)];
      const ml = Math.hypot(next[0] - mid[0], next[1] - mid[1]) || 1;
      let nx = -(next[1] - mid[1]) / ml;
      let ny = (next[0] - mid[0]) / ml;
      // ラベルはコースの外側へ
      if (nx * (mid[0] - size.w / 2) + ny * (mid[1] - size.h / 2) < 0) { nx = -nx; ny = -ny; }
      ctx.fillStyle = SECTOR_COLORS[sector];
      ctx.fillText(`S${sector + 1}`, mid[0] + nx * 26, mid[1] + ny * 26);
    }
  }, [circuit, project, size]);

  // 車両(毎フレーム)
  useEffect(() => {
    if (!project) return;
    const byNumber = new Map(drivers.map(d => [d.driver_number, d]));
    const queue = [...order].sort((a, b) => Number(b === selected) - Number(a === selected));
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const ctx = prepare(carsRef.current, size);
      if (!ctx) return;
      const t = clock.now();
      const dots: { d: number; x: number; y: number }[] = [];
      for (const d of queue) {
        const p = retired.has(d) ? null : store.at(d, t);
        if (!p) continue;
        const [x, y] = project(p.x, p.y);
        dots.push({ d, x, y });
      }
      dotsRef.current = dots;
      for (const { d, x, y } of [...dots].reverse()) {
        const r = d === selected ? 9 : 7;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = `#${byNumber.get(d)?.team_colour || '888888'}`;
        ctx.fill();
        ctx.lineWidth = d === selected ? 3 : 1.5;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const font = (d: number) => `700 ${d === selected ? 13 : 11}px Inter, system-ui, sans-serif`;
      const name = (d: number) => byNumber.get(d)?.name_acronym ?? String(d);
      const targets = dots.map(p => {
        ctx.font = font(p.d);
        return { ...p, hw: ctx.measureText(name(p.d)).width / 2 + 3 };
      });
      // 優先度の高いラベルが上に重なるよう、逆順に描く
      for (const { d, x, y, hw, alpha } of labels.place(targets, performance.now(), selected).reverse()) {
        const sel = d === selected;
        ctx.globalAlpha = alpha;
        ctx.font = font(d);
        ctx.fillStyle = sel ? '#ffffff' : 'rgba(15,17,21,.78)';
        ctx.fillRect(x - hw, y - 7, hw * 2, 14);
        ctx.fillStyle = sel ? '#0f1115' : '#ffffff';
        ctx.fillText(name(d), x, y + 0.5);
      }
      ctx.globalAlpha = 1;
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [clock, drivers, labels, order, project, retired, selected, size, store]);

  // Reactの onWheel は passive で preventDefault できないため直接登録する
  useEffect(() => {
    const box = boxRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = box.getBoundingClientRect();
      const px = e.clientX - rect.left - rect.width / 2;
      const py = e.clientY - rect.top - rect.height / 2;
      setView(v => {
        const zoom = Math.min(10, Math.max(0.5, v.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
        const k = zoom / v.zoom; // カーソル位置を中心に拡大
        return { zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
      });
    };
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  }, []);

  const zoomBy = (k: number) => setView(v => {
    const zoom = Math.min(10, Math.max(0.5, v.zoom * k));
    return { zoom, x: v.x * (zoom / v.zoom), y: v.y * (zoom / v.zoom) };
  });

  return (
    <div className="map">
      <div
        ref={boxRef}
        className="map-surface"
        onPointerDown={e => {
          if (e.button !== 0) return;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          // 2本目以降の指はピンチの開始なので、タップ選択にはしない
          drag.current = { x: e.clientX, y: e.clientY, moved: pointers.current.size > 1 };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={e => {
          const s = drag.current;
          if (!s || !pointers.current.has(e.pointerId)) return;
          if (pointers.current.size > 1) {
            const before = pinch(pointers.current);
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const after = pinch(pointers.current);
            const rect = e.currentTarget.getBoundingClientRect();
            const ox = rect.left + rect.width / 2;
            const oy = rect.top + rect.height / 2;
            setView(v => {
              const zoom = Math.min(10, Math.max(0.5, v.zoom * (after.dist / before.dist)));
              const k = zoom / v.zoom; // 2本の指の中点を中心に拡大し、中点の移動にも追従
              return {
                zoom,
                x: after.x - ox - (before.x - ox - v.x) * k,
                y: after.y - oy - (before.y - oy - v.y) * k,
              };
            });
            return;
          }
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const dx = e.clientX - s.x;
          const dy = e.clientY - s.y;
          if (!s.moved && Math.hypot(dx, dy) < 4) return;
          drag.current = { x: e.clientX, y: e.clientY, moved: true };
          setView(v => ({ ...v, x: v.x + dx, y: v.y + dy }));
        }}
        onPointerUp={e => {
          if (!pointers.current.delete(e.pointerId)) return;
          const rest = [...pointers.current.values()][0];
          if (rest) {
            drag.current = { ...rest, moved: true }; // 残った指で移動を続ける
            return;
          }
          if (drag.current && !drag.current.moved) {
            const rect = e.currentTarget.getBoundingClientRect();
            const hit = dotsRef.current
              .map(p => ({ d: p.d, r: Math.hypot(p.x - (e.clientX - rect.left), p.y - (e.clientY - rect.top)) }))
              .sort((a, b) => a.r - b.r)[0];
            if (hit && hit.r < 16) onSelect(hit.d);
          }
          drag.current = null;
        }}
        onPointerCancel={e => {
          pointers.current.delete(e.pointerId);
          const rest = [...pointers.current.values()][0];
          drag.current = rest ? { ...rest, moved: true } : null;
        }}
      >
        <canvas ref={trackRef} />
        <canvas ref={carsRef} />
      </div>
      {!project && <p className="map-empty">コース図は、最初の計測ラップが記録されると表示されます。</p>}
      <div className="map-tools">
        <button type="button" title="拡大" aria-label="拡大" onClick={() => zoomBy(1.25)}>+</button>
        <button type="button" title="縮小" aria-label="縮小" onClick={() => zoomBy(0.8)}>−</button>
        <button type="button" title="30度回転" aria-label="30度回転" onClick={() => setTurn(t => ((t ?? 0) + 30) % 360)}>↻</button>
        <button
          type="button"
          title="表示をリセット"
          aria-label="表示をリセット"
          onClick={() => { setView({ zoom: 1, x: 0, y: 0 }); setTurn(null); }}
        >⤢</button>
      </div>
    </div>
  );
}

/** 先に触れた2本の指の中点と間隔 */
function pinch(points: Map<number, { x: number; y: number }>) {
  const [a, b] = [...points.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1) };
}

function prepare(canvas: HTMLCanvasElement | null, { w, h }: { w: number; h: number }) {
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx || !w || !h) return null;
  const dpr = window.devicePixelRatio || 1;
  const [pw, ph] = [Math.round(w * dpr), Math.round(h * dpr)];
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

/** 測位点の間を中点補間でなめらかに結ぶ */
function smooth(ctx: CanvasRenderingContext2D, pts: [number, number][]) {
  ctx.moveTo(...pts[0]);
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i];
    const [nx, ny] = pts[i + 1];
    ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  ctx.lineTo(...pts[pts.length - 1]);
}
