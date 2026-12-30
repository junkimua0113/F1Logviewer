import { useMessages } from '../lib/i18n.ts';
import { fmtLap } from '../lib/timing.ts';
import type { SectorCell, TowerRow } from '../lib/timing.ts';

interface Props {
  rows: TowerRow[];
  isRace: boolean;
  hasSegments: boolean;
  selected: number | null;
  onSelect: (driver: number) => void;
}

const SEGMENT: Record<number, string> = { 2048: 'yellow', 2049: 'green', 2051: 'purple', 2064: 'pit' };
const TYRES: Record<string, string> = { SOFT: 'S', MEDIUM: 'M', HARD: 'H', INTERMEDIATE: 'I', WET: 'W' };

function Sector({ cell, hasSegments }: { cell: SectorCell; hasSegments: boolean }) {
  return (
    <td className={`sector ${cell.stale ? 'stale' : ''}`}>
      <span className={`time ${cell.mark ?? ''}`}>{cell.time?.toFixed(3) ?? '–'}</span>
      {hasSegments && (
        <span className="segments">
          {cell.segments.map((s, i) => <i key={i} className={SEGMENT[s] ?? ''} />)}
        </span>
      )}
    </td>
  );
}

export function Leaderboard({ rows, isRace, hasSegments, selected, onSelect }: Props) {
  const msg = useMessages();
  return (
    <table className="tower">
      <thead>
        <tr>
          <th className="pos">{msg.pos}</th>
          <th className="drv">{msg.driver}</th>
          <th>{isRace ? msg.gapLeader : msg.gapBest}</th>
          <th>{msg.interval}</th>
          <th>S1</th>
          <th>S2</th>
          <th>S3</th>
          <th>{msg.last}</th>
          <th>{msg.best}</th>
          <th className="mid">{msg.tyre}</th>
          <th className="mid">{isRace ? 'PIT' : msg.laps}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => {
          const num = r.driver.driver_number;
          const tyre = r.compound ? TYRES[r.compound] : undefined;
          return (
            <tr
              key={num}
              className={`${num === selected ? 'selected' : ''} ${r.status === 'OUT' ? 'out' : ''}`}
              onClick={() => onSelect(num)}
            >
              <td className="pos">{r.position ?? i + 1}</td>
              <td className="drv">
                <button type="button" title={`${r.driver.full_name} (${r.driver.team_name})`}>
                  <span className="team" style={{ background: `#${r.driver.team_colour || '888888'}` }} />
                  {r.driver.name_acronym}
                </button>
                {r.status && <span className={`status ${r.status}`}>{r.status}</span>}
              </td>
              <td>{r.status === 'OUT' ? '' : r.gap}</td>
              <td>{r.status === 'OUT' ? '' : r.interval}</td>
              {r.sectors.map((c, k) => <Sector key={k} cell={c} hasSegments={hasSegments} />)}
              <td className={`time ${r.lastMark ?? ''}`}>{fmtLap(r.last)}</td>
              <td className={`time ${r.isFastest ? 'purple' : ''}`}>{fmtLap(r.best)}</td>
              <td className="mid">
                {tyre && <span className={`tyre ${tyre}`} title={r.compound ?? ''}>{tyre}</span>}
                {r.tyreAge !== null && <small>{r.tyreAge}</small>}
              </td>
              <td className="mid">{isRace ? r.pitCount : r.lap || ''}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
