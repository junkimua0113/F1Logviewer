import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useMessages } from '../lib/i18n.ts';

export interface CarPointRow { t: number; speed: number; throttle: number; brake: number; n_gear: number }

interface Props {
  title: string;
  data: CarPointRow[];
  dataKey: 'speed' | 'throttle' | 'brake' | 'n_gear';
  color: string;
  domain: [number, number];
  /** 表示範囲と、横軸0秒とする時刻 */
  from: number;
  to: number;
  now: number;
}

export function TelemetryChart({ title, data, dataKey, color, domain, from, to, now }: Props) {
  const msg = useMessages();
  const [collapsed, setCollapsed] = useState(false);
  const rows = useMemo(() => {
    const slice = data.filter(d => d.t >= from && d.t <= to);
    const step = Math.max(1, Math.ceil(slice.length / 1200));
    return slice.filter((_, i) => i % step === 0).map(d => ({ s: (d.t - from) / 1000, v: d[dataKey] }));
  }, [data, dataKey, from, to]);
  const current = rows.findLast(r => r.s <= (now - from) / 1000)?.v;

  return (
    <section className="chart">
      <button type="button" className="chart-title" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
        <span>{title}</span>
        <b style={{ color }}>{current ?? '–'}</b>
        <span>{collapsed ? '▼' : '▲'}</span>
      </button>
      {!collapsed && (
        <div className="chart-body">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 4, right: 8, left: -22, bottom: 0 }}>
              <CartesianGrid stroke="#2a2f3a" vertical={false} />
              <XAxis dataKey="s" type="number" domain={[0, (to - from) / 1000]} hide />
              <YAxis domain={domain} tick={{ fill: '#a0a6b1', fontSize: 11 }} stroke="#2a2f3a" tickCount={3} />
              <Tooltip
                contentStyle={{ background: '#1a1d24', border: '1px solid #2a2f3a', borderRadius: 6 }}
                labelFormatter={s => msg.seconds(Number(s).toFixed(1))}
                formatter={v => [String(v), title]}
              />
              <Line type={dataKey === 'n_gear' ? 'stepAfter' : 'linear'} dataKey="v" stroke={color} strokeWidth={1.75} dot={false} isAnimationActive={false} />
              <ReferenceLine x={(now - from) / 1000} stroke="#f0f2f5" strokeDasharray="3 3" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
