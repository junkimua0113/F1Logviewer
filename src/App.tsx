import { useCallback, useEffect, useMemo, useState } from 'react';
import { LIVE_ENABLED, RestrictedError, fetchRows } from './api/openf1.ts';
import type { Session } from './api/openf1.ts';
import { SessionView } from './components/SessionView.tsx';
import './App.css';

const FIRST_YEAR = 2023; // OpenF1 の提供開始年
const LIVE_MARGIN = 30 * 60_000; // 開始30分前〜終了30分後はライブ扱い(無料枠の対象外)
const REFRESH_MS = 5 * 60_000;

const inWindow = (s: Session, now: number) =>
  now >= Date.parse(s.date_start) - LIVE_MARGIN && now <= Date.parse(s.date_end) + LIVE_MARGIN;

/** いま表示できる最新セッション */
function latestOf(sessions: Session[], now: number) {
  return sessions.find(s => (LIVE_ENABLED ? Date.parse(s.date_start) - LIVE_MARGIN : Date.parse(s.date_end) + LIVE_MARGIN) <= now);
}

async function loadYear(year: number): Promise<Session[]> {
  const rows = await fetchRows<Session>('sessions', `year=${year}`, { priority: 0 });
  return rows.filter(s => !s.is_cancelled).sort((a, b) => Date.parse(b.date_start) - Date.parse(a.date_start));
}

export default function App() {
  const [thisYear] = useState(() => new Date().getFullYear());
  const [year, setYear] = useState(thisYear);
  const [auto, setAuto] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [byYear, setByYear] = useState<Record<number, Session[]>>({});
  const [picked, setPicked] = useState<Session | null>(null);
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async (target: number, follow: boolean) => {
    try {
      let y = target;
      let rows = await loadYear(y);
      let latest = latestOf(rows, Date.now());
      // 年明けなど、今季にまだ終わったセッションがなければ昨季を見る
      if (follow && !latest && y > FIRST_YEAR) {
        const thisRows = rows;
        setByYear(m => ({ ...m, [target]: thisRows }));
        y -= 1;
        rows = await loadYear(y);
        latest = latestOf(rows, Date.now());
      }
      const loaded = rows;
      setByYear(m => ({ ...m, [y]: loaded }));
      setNow(Date.now());
      setNotice('');
      if (follow) {
        setYear(y);
        if (latest) setPicked(p => (p?.session_key === latest.session_key ? p : latest));
      } else {
        setPicked(p => (p?.year === y ? p : latest ?? null));
      }
    } catch (e) {
      setNotice(e instanceof RestrictedError
        ? 'セッション開催中は無料枠でデータを取得できません。終了の約30分後から自動で再開します。'
        : `セッション一覧を取得できませんでした。5分ごとに再試行します。(${e instanceof Error ? e.message : String(e)})`);
    }
  }, []);

  // 「最新を自動表示」中は5分ごとに確認し、新しいセッションが出たら切り替える
  useEffect(() => {
    if (!auto) return;
    const run = () => void refresh(thisYear, true);
    const first = setTimeout(run, 0);
    const id = setInterval(run, REFRESH_MS);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [auto, refresh, thisYear]);

  const available = useMemo(() => (byYear[year] ?? []).filter(s => latestOf([s], now)), [byYear, year, now]);

  const chooseYear = (y: number) => {
    setAuto(false);
    setYear(y);
    void refresh(y, false);
  };

  return (
    <div className="app">
      <header>
        <h1>F1 Log Viewer</h1>
        <select id="year" aria-label="年" value={year} onChange={e => chooseYear(Number(e.target.value))}>
          {Array.from({ length: thisYear - FIRST_YEAR + 1 }, (_, i) => thisYear - i).map(y => <option key={y}>{y}</option>)}
        </select>
        <select
          id="session"
          aria-label="セッション"
          value={picked?.session_key ?? ''}
          disabled={!available.length}
          onChange={e => {
            setAuto(false);
            setPicked(available.find(s => s.session_key === Number(e.target.value)) ?? null);
          }}
        >
          {!available.length && <option value="">セッションなし</option>}
          {available.map(s => (
            <option key={s.session_key} value={s.session_key}>
              {`${s.circuit_short_name}(${s.country_name}) ${s.session_name}`}
            </option>
          ))}
        </select>
        <label className="auto">
          <input id="auto" type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} />
          最新を自動表示
        </label>
      </header>
      {notice && <p className="notice" role="status">{notice}</p>}
      {picked
        ? <SessionView key={picked.session_key} session={picked} live={LIVE_ENABLED && inWindow(picked, now)} />
        : <main className="blank">{notice ? '' : 'セッション一覧を読み込んでいます…'}</main>}
    </div>
  );
}
