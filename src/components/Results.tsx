import { useMessages } from '../lib/i18n.ts';
import { fmtLap } from '../lib/timing.ts';
import type { TimingModel } from '../lib/timing.ts';

const fmtTotal = (v: number) => {
  const h = Math.floor(v / 3600);
  const rest = fmtLap(v - h * 3600);
  return h ? `${h}:${rest.padStart(9, '0')}` : rest;
};
const fmtGap = (g: number | string | null | undefined) =>
  typeof g === 'number' ? (g > 0 ? `+${g.toFixed(3)}` : '') : (g ?? '');

/** セッション終了後の公式結果 */
export function Results({ model }: { model: TimingModel }) {
  const msg = useMessages();
  if (!model.results.size) return <main className="blank">{msg.noResult}</main>;

  const list = [...model.results.values()].sort((a, b) => (a.position ?? 99) - (b.position ?? 99) || (b.number_of_laps ?? 0) - (a.number_of_laps ?? 0));
  const knockout = list.some(r => Array.isArray(r.duration));
  const best = (d: number) => (model.laps.get(d) ?? [])
    .reduce((m, l) => (l.duration && l.deletedAt === Infinity ? Math.min(m, l.duration) : m), Infinity);
  const fastest = Math.min(...list.map(r => best(r.driver_number)));
  const phaseBest = [0, 1, 2].map(q => Math.min(...list.map(r => (Array.isArray(r.duration) ? r.duration[q] : null) ?? Infinity)));

  return (
    <main className="results">
      <div className="card">
        <table className="tower">
          <thead>
            <tr>
              <th className="pos">{msg.pos}</th>
              <th className="drv">{msg.driver}</th>
              <th className="drv">{msg.team}</th>
              {knockout
                ? <><th>Q1</th><th>Q2</th><th>Q3</th></>
                : <><th>{model.isRace ? msg.timeGap : msg.gap}</th><th>{msg.best}</th></>}
              <th>{msg.laps}</th>
              {model.isRace && <th>PIT</th>}
            </tr>
          </thead>
          <tbody>
            {list.map((r, i) => {
              const d = model.drivers.find(x => x.driver_number === r.driver_number);
              const out = r.dsq ? msg.dsq : r.dns ? msg.dns : r.dnf ? msg.dnf : '';
              const lap = best(r.driver_number);
              const gap = Array.isArray(r.gap_to_leader) ? null : r.gap_to_leader;
              return (
                <tr key={r.driver_number} className={out ? 'out' : ''}>
                  <td className="pos">{r.position ?? '–'}</td>
                  <td className="drv">
                    <span className="team" style={{ background: `#${d?.team_colour || '888888'}` }} />
                    <b>{d?.name_acronym ?? r.driver_number}</b> <span className="full">{d?.full_name}</span>
                  </td>
                  <td className="drv">{d?.team_name}</td>
                  {Array.isArray(r.duration) || knockout
                    ? [0, 1, 2].map(q => {
                      const v = Array.isArray(r.duration) ? r.duration[q] : null;
                      return <td key={q} className={v && v === phaseBest[q] ? 'time purple' : ''}>{fmtLap(v ?? null)}</td>;
                    })
                    : (
                      <>
                        <td>{out || (i === 0 && model.isRace && typeof r.duration === 'number' ? fmtTotal(r.duration) : fmtGap(gap))}</td>
                        <td className={lap === fastest ? 'time purple' : ''}>{lap < Infinity ? fmtLap(lap) : ''}</td>
                      </>
                    )}
                  <td>{r.number_of_laps ?? ''}</td>
                  {model.isRace && <td>{model.pits.get(r.driver_number)?.length ?? 0}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </main>
  );
}
