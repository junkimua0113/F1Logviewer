import { useSyncExternalStore } from 'react';

export type Lang = 'en' | 'ja';

const en = {
  // ヘッダー
  year: 'Year',
  course: 'Circuit',
  session: 'Session',
  view: 'View',
  language: 'Language',
  noSessions: 'No sessions',
  replay: 'Replay',
  result: 'Results',
  autoLatest: 'Auto-show latest',
  restrictedList: 'Data is not available on the free tier while a session is running. Updates resume automatically about 30 minutes after it ends.',
  listFailed: (detail: string) => `Could not load the session list. Retrying every 5 minutes. (${detail})`,
  loadingList: 'Loading sessions…',
  // セッション名
  sessions: {
    'Practice 1': 'FP1', 'Practice 2': 'FP2', 'Practice 3': 'FP3',
    'Sprint Qualifying': 'Sprint Quali', 'Sprint Shootout': 'Sprint Quali',
  } as Record<string, string>,
  courseName: (circuit: string, country: string) => `${circuit} (${country})`,
  // 読み込みとエラー
  loadingTiming: 'Loading timing data…',
  loadingSlow: 'This can take up to a minute because of rate limits at the data provider.',
  restricted: 'Free access to OpenF1 is currently restricted.',
  loadFailed: (detail: string) => `Could not load the data. (${detail})`,
  noData: 'Data for this session has not been published yet.',
  noResult: 'Results have not been published yet.',
  buffering: 'Loading positions…',
  // 状況表示
  flags: { none: '', green: 'Green', yellow: 'Yellow', sc: 'Safety Car', vsc: 'VSC', red: 'Red Flag', chequered: 'Chequered' },
  clock: (track: string, japan: string) => `Track ${track} / Japan ${japan}`,
  raceControl: 'Race Control',
  // 表
  pos: 'Pos',
  driver: 'Driver',
  team: 'Team',
  gapLeader: 'Gap',
  gapBest: 'Gap',
  interval: 'Int',
  last: 'Last',
  best: 'Best',
  tyre: 'Tyre',
  laps: 'Laps',
  timeGap: 'Time / Gap',
  gap: 'Gap',
  dsq: 'DSQ',
  dns: 'DNS',
  dnf: 'DNF',
  // テレメトリー
  lapN: (n: number) => `Lap ${n}`,
  chartRange: 'Chart range',
  spanLap: 'Current lap',
  spanSeconds: (n: number) => `±${n} s`,
  spanAll: 'Full session',
  carFailed: 'Could not load telemetry.',
  carLoading: 'Loading telemetry…',
  carNone: 'No telemetry for this car.',
  speed: 'Speed km/h',
  throttle: 'Throttle %',
  brake: 'Brake',
  gear: 'Gear',
  seconds: (s: string) => `${s} s`,
  // 再生
  play: 'Play',
  pause: 'Pause',
  prevLap: 'Prev lap',
  nextLap: 'Next lap',
  playSpeed: 'Playback speed',
  times: (n: number) => `${n}×`,
  position: 'Playback position',
  // マップ
  mapEmpty: 'The track map appears once the first timed lap is recorded.',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  rotate: 'Rotate 30°',
  resetView: 'Reset view',
};

export type Messages = typeof en;

const ja: Messages = {
  year: '年',
  course: 'コース',
  session: 'セッション',
  view: '表示',
  language: '言語',
  noSessions: 'セッションなし',
  replay: 'リプレイ',
  result: '結果',
  autoLatest: '最新を自動表示',
  restrictedList: 'セッション開催中は無料枠でデータを取得できません。終了の約30分後から自動で再開します。',
  listFailed: detail => `セッション一覧を取得できませんでした。5分ごとに再試行します。(${detail})`,
  loadingList: 'セッション一覧を読み込んでいます…',
  sessions: {
    'Practice 1': 'FP1', 'Practice 2': 'FP2', 'Practice 3': 'FP3', Qualifying: '予選',
    'Sprint Qualifying': 'スプリント予選', 'Sprint Shootout': 'スプリント予選', Sprint: 'スプリント', Race: '決勝',
  },
  courseName: (circuit, country) => `${circuit}(${country})`,
  loadingTiming: 'タイミングデータを読み込んでいます…',
  loadingSlow: 'データ提供元の回数制限により、最大1分ほどかかることがあります。',
  restricted: 'OpenF1の無料アクセスが制限されています。',
  loadFailed: detail => `データを取得できませんでした。(${detail})`,
  noData: 'このセッションのデータはまだ公開されていません。',
  noResult: '結果はまだ公開されていません。',
  buffering: '位置データを読み込み中…',
  flags: { none: '', green: 'グリーン', yellow: 'イエロー', sc: 'セーフティカー', vsc: 'VSC', red: '赤旗', chequered: 'チェッカー' },
  clock: (track, japan) => `現地 ${track} / 日本 ${japan}`,
  raceControl: 'レースコントロール',
  pos: '順位',
  driver: 'ドライバー',
  team: 'チーム',
  gapLeader: '首位差',
  gapBest: 'ベスト差',
  interval: '前車差',
  last: 'ラスト',
  best: 'ベスト',
  tyre: 'タイヤ',
  laps: '周回',
  timeGap: 'タイム / 差',
  gap: '差',
  dsq: '失格',
  dns: '不出走',
  dnf: 'リタイア',
  lapN: n => `${n}周目`,
  chartRange: 'グラフの範囲',
  spanLap: '現在の周',
  spanSeconds: n => `前後${n}秒`,
  spanAll: '全体',
  carFailed: 'テレメトリーを取得できませんでした。',
  carLoading: 'テレメトリーを読み込んでいます…',
  carNone: 'この車のテレメトリーはありません。',
  speed: '速度 km/h',
  throttle: 'スロットル %',
  brake: 'ブレーキ',
  gear: 'ギア',
  seconds: s => `${s}秒`,
  play: '再生',
  pause: '一時停止',
  prevLap: '前の周',
  nextLap: '次の周',
  playSpeed: '再生速度',
  times: n => `${n}倍速`,
  position: '再生位置',
  mapEmpty: 'コース図は、最初の計測ラップが記録されると表示されます。',
  zoomIn: '拡大',
  zoomOut: '縮小',
  rotate: '30度回転',
  resetView: '表示をリセット',
};

const MESSAGES: Record<Lang, Messages> = { en, ja };
const KEY = 'f1lv-lang';

function saved(): Lang {
  try {
    return localStorage.getItem(KEY) === 'ja' ? 'ja' : 'en';
  } catch {
    return 'en'; // 保存領域が使えない環境では既定の英語
  }
}

let lang = saved();
const listeners = new Set<() => void>();
document.documentElement.lang = lang;

export function setLang(next: Lang) {
  lang = next;
  document.documentElement.lang = next;
  try { localStorage.setItem(KEY, next); } catch { /* 保存できなくても切り替えは有効 */ }
  for (const f of listeners) f();
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => { listeners.delete(f); };
};

export const useLang = () => useSyncExternalStore(subscribe, () => lang);
export const useMessages = () => MESSAGES[useLang()];
