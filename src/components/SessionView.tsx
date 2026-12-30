import { useEffect, useMemo, useState } from 'react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import type { Session } from '../api/openf1.ts';
import { PlaybackClock } from '../lib/clock.ts';
import { CHUNK_MS, LocationStore } from '../lib/locationStore.ts';
import { buildModel, leaderLaps, referenceLap, snapshot, trackStatus } from '../lib/timing.ts';
import type { TimingModel } from '../lib/timing.ts';
import { useCarData, useCircuit, useSessionData } from '../lib/useSessionData.ts';
import { useMessages } from '../lib/i18n.ts';
import { sessionLabel } from '../lib/labels.ts';
import { Leaderboard } from './Leaderboard.tsx';
import { Results } from './Results.tsx';
import { TelemetryChart } from './TelemetryChart.tsx';
import { TrackMap } from './TrackMap.tsx';

const SPEEDS = [1, 2, 5, 10, 20, 50];
const WINDOWS = [10, 30, 60]; // グラフの範囲(前後の秒数)

function rangeOf(session: Session, m: TimingModel): [number, number] {
  let min = Date.parse(session.date_start);
  let max = Date.parse(session.date_end);
  if (m.allLaps.length) {
    const starts = m.allLaps.map(l => l.start);
    const first = starts.reduce((a, b) => Math.min(a, b));
    max = m.allLaps.reduce((a, l) => Math.max(a, l.ends[2] < Infinity ? l.ends[2] : l.start), 0) + 30_000;
    min = m.isRace ? first - 10_000 : Math.min(min, first);
  }
  return [min, max];
}

function Loading() {
  const msg = useMessages();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(id);
  }, []);
  return (
    <main className="blank" role="status">
      {msg.loadingTiming}
      {slow && ` ${msg.loadingSlow}`}
    </main>
  );
}

interface Props { session: Session; live: boolean; view: 'replay' | 'result' }

export function SessionView({ session, live, view }: Props) {
  const msg = useMessages();
  const [store] = useState(() => new LocationStore(session.session_key));
  const [clock] = useState(() => new PlaybackClock());
  const { raw, loading, error } = useSessionData(session, live, store);
  const isRace = session.session_type === 'Race';
  const model = useMemo(() => buildModel(raw, isRace, !live), [raw, isRace, live]);
  const ref = useMemo(() => referenceLap(model), [model]);
  const circuit = useCircuit(session, ref);
  const [min, max] = useMemo(() => rangeOf(session, model), [session, model]);

  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [buffering, setBuffering] = useState(false);
  const [atLive, setAtLive] = useState(live);
  const [choice, setChoice] = useState<number | null>(null);
  const [span, setSpan] = useState('lap');
  const [refreshCar, setRefreshCar] = useState(0);

  const ready = !loading && !error && model.drivers.length > 0;

  // 初期位置。レースは1周目の10秒前、それ以外はセッション開始
  useEffect(() => {
    if (!ready) return;
    const end = live ? Date.now() : max;
    const first = clock.max === 0;
    clock.setRange(min, end);
    if (first) {
      clock.seek(min);
      if (live) clock.goLive();
    }
  }, [ready, clock, min, max, live]);

  // 表は毎秒5回更新。地図は TrackMap 側で毎フレーム描画する
  useEffect(() => {
    if (!ready) return;
    const ctrl = new AbortController();
    let last = NaN;
    const id = setInterval(() => {
      if (live) clock.setRange(clock.min, Date.now());
      const t = clock.now();
      const chunk = Math.floor(t / CHUNK_MS);
      // シーク中の通過点は取得せず、止まった場所だけ取得する
      if (chunk === last || clock.playing) {
        const ahead = clock.playing ? Math.ceil((clock.speed * 15_000) / CHUNK_MS) : 0;
        store.ensure(t, ahead, clock.max, ctrl.signal);
      }
      last = chunk;
      const wait = !clock.live && !store.isReady(t);
      clock.hold(wait);
      setBuffering(wait);
      if (clock.playing && !clock.live && t >= clock.max) clock.pause();
      setPlaying(clock.playing || clock.live);
      setAtLive(clock.live);
      setNow(t);
    }, 200);
    return () => { clearInterval(id); ctrl.abort(); };
  }, [ready, clock, store, live]);

  // 結果を見ている間は再生を止める
  useEffect(() => {
    if (view === 'result' && clock.playing) clock.pause();
  }, [view, clock]);

  // ライブ中はテレメトリーを20秒ごとに取り直す
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setRefreshCar(n => n + 1), 20_000);
    return () => clearInterval(id);
  }, [live]);

  const rows = useMemo(() => snapshot(model, now), [model, now]);
  const orderKey = rows.map(r => r.driver.driver_number).join();
  const order = useMemo(() => orderKey.split(',').filter(Boolean).map(Number), [orderKey]);
  const outKey = rows.filter(r => r.status === 'OUT').map(r => r.driver.driver_number).join();
  const retired = useMemo(() => new Set(outKey.split(',').filter(Boolean).map(Number)), [outKey]);

  const selected = choice ?? model.drivers[0]?.driver_number ?? null;
  const driver = model.drivers.find(d => d.driver_number === selected);
  const car = useCarData(session.session_key, ready ? selected : null, refreshCar);

  const seek = (t: number) => {
    clock.seek(t);
    setNow(clock.now());
  };
  const toggle = () => {
    if (clock.playing || clock.live) clock.pause();
    else clock.play();
    setPlaying(clock.playing);
  };

  // 周送りは先頭車(レース)または選択中の車(それ以外)が基準
  const pace = isRace ? leaderLaps(model) : model.laps.get(selected ?? -1) ?? [];
  const lapIndex = pace.findLastIndex(l => l.start <= now);
  const jump = (dir: 1 | -1) => {
    const i = dir === 1 ? lapIndex + 1 : now - (pace[lapIndex]?.start ?? 0) > 3000 ? lapIndex : lapIndex - 1;
    if (pace[i]) seek(pace[i].start);
  };

  const lap = model.laps.get(selected ?? -1)?.findLast(l => l.start <= now);
  let from = min;
  let to = max;
  if (span === 'lap' && lap) {
    from = lap.start;
    to = lap.ends[2] < Infinity ? lap.ends[2] : Math.max(now, lap.start + 90_000);
  } else if (span !== 'all') {
    const w = span === 'lap' ? 60_000 : Number(span) * 1000;
    from = Math.floor(now / 200) * 200 - w;
    to = from + w * 2;
  }

  const status = trackStatus(model, now);
  const messages = model.control.filter(c => c.t <= now).slice(-40).reverse();
  const lead = rows.reduce((m, r) => Math.max(m, r.lap), 0);
  const [h, mi] = (session.gmt_offset ?? '00:00').split(':').map(Number);
  const local = new Date(now + (h * 60 + Math.sign(h || 1) * (mi || 0)) * 60_000);
  const hms = (d: Date) => d.toISOString().slice(11, 19);

  if (error) return <main className="blank" role="alert">{error.restricted ? msg.restricted : msg.loadFailed(error.detail)}</main>;
  if (loading) return <Loading />;
  if (!ready) return <main className="blank">{msg.noData}</main>;

  if (view === 'result') return <Results model={model} />;

  return (
    <>
      <div className="infobar">
        <strong>{session.circuit_short_name} {sessionLabel(session, msg)}</strong>
        {isRace && <span className="laps">LAP <b>{lead}</b>{!live && ` / ${model.totalLaps}`}</span>}
        {msg.flags[status] && <span className={`flag ${status}`}>{msg.flags[status]}</span>}
        {buffering && <span className="buffering">{msg.buffering}</span>}
        {now > 0 && (
          <span className="clock">
            {msg.clock(hms(local), hms(new Date(now + 9 * 3_600_000)))}
          </span>
        )}
      </div>

      <Group orientation="horizontal" className="panels">
        <Panel defaultSize="52%" minSize="25%">
          <div className="card tower-scroll">
            <Leaderboard rows={rows} isRace={isRace} hasSegments={model.hasSegments} selected={selected} onSelect={setChoice} />
          </div>
        </Panel>
        <Separator className="grip" />
        <Panel minSize="25%">
          <Group orientation="vertical">
            <Panel defaultSize="62%" minSize="25%">
              <div className="card">
                <TrackMap
                  circuit={circuit}
                  drivers={model.drivers}
                  store={store}
                  clock={clock}
                  order={order}
                  retired={retired}
                  selected={selected}
                  onSelect={setChoice}
                />
              </div>
            </Panel>
            <Separator className="grip row" />
            <Panel minSize="15%">
              <div className="lower">
                <div className="card charts">
                  <div className="charts-head">
                    <span className="team" style={{ background: `#${driver?.team_colour || '888888'}` }} />
                    <b>{driver?.name_acronym}</b>
                    <span>{lap ? msg.lapN(lap.n) : ''}</span>
                    <select id="span" aria-label={msg.chartRange} value={span} onChange={e => setSpan(e.target.value)}>
                      <option value="lap">{msg.spanLap}</option>
                      {WINDOWS.map(n => <option key={n} value={n}>{msg.spanSeconds(n)}</option>)}
                      <option value="all">{msg.spanAll}</option>
                    </select>
                  </div>
                  {!car.data && <p className="hint">{car.failed ? msg.carFailed : msg.carLoading}</p>}
                  {car.data?.length === 0 && <p className="hint">{msg.carNone}</p>}
                  {!!car.data?.length && (
                    <>
                      <TelemetryChart title={msg.speed} dataKey="speed" color="var(--speed)" domain={[0, 360]} data={car.data} from={from} to={to} now={now} />
                      <TelemetryChart title={msg.throttle} dataKey="throttle" color="var(--throttle)" domain={[0, 100]} data={car.data} from={from} to={to} now={now} />
                      <TelemetryChart title={msg.brake} dataKey="brake" color="var(--brake)" domain={[0, 100]} data={car.data} from={from} to={to} now={now} />
                      <TelemetryChart title={msg.gear} dataKey="n_gear" color="var(--gear)" domain={[0, 8]} data={car.data} from={from} to={to} now={now} />
                    </>
                  )}
                </div>
                <div className="card control">
                  <h2>{msg.raceControl}</h2>
                  <ol>
                    {messages.map((c, i) => (
                      <li key={model.control.length - i}>
                        <time>{hms(new Date(c.t + 9 * 3_600_000)).slice(0, 5)}</time>
                        <span className={(c.row.flag ?? '').split(' ').at(-1)?.toLowerCase()}>{c.row.message}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </Panel>
          </Group>
        </Panel>
      </Group>

      <footer>
        <button type="button" className="play" onClick={toggle}>{playing ? msg.pause : msg.play}</button>
        <button type="button" onClick={() => jump(-1)}>{msg.prevLap}</button>
        <button type="button" onClick={() => jump(1)}>{msg.nextLap}</button>
        <select
          id="speed"
          aria-label={msg.playSpeed}
          value={speed}
          onChange={e => {
            clock.setSpeed(Number(e.target.value));
            setSpeed(Number(e.target.value));
          }}
        >
          {SPEEDS.map(s => <option key={s} value={s}>{msg.times(s)}</option>)}
        </select>
        <input
          id="seek"
          type="range"
          aria-label={msg.position}
          min={0}
          max={Math.max(1, Math.round(((live ? now : max) - min) / 1000))}
          value={Math.max(0, Math.round((now - min) / 1000))}
          onChange={e => seek(min + Number(e.target.value) * 1000)}
        />
        <output>{hms(new Date(Math.max(0, now - min)))}</output>
        {live && (
          <button type="button" className={atLive ? 'live on' : 'live'} onClick={() => clock.goLive()}>
            LIVE
          </button>
        )}
      </footer>
    </>
  );
}
