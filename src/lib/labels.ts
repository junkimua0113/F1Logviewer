import type { Session } from '../api/openf1.ts';

const NAMES: Record<string, string> = {
  'Practice 1': 'FP1',
  'Practice 2': 'FP2',
  'Practice 3': 'FP3',
  Qualifying: '予選',
  'Sprint Qualifying': 'スプリント予選',
  'Sprint Shootout': 'スプリント予選',
  Sprint: 'スプリント',
  Race: '決勝',
};

export const sessionLabel = (s: Session) => NAMES[s.session_name] ?? s.session_name;
export const courseLabel = (s: Session) => `${s.circuit_short_name}(${s.country_name})`;
