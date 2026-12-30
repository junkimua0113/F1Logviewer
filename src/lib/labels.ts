import type { Session } from '../api/openf1.ts';
import type { Messages } from './i18n.ts';

export const sessionLabel = (s: Session, m: Messages) => m.sessions[s.session_name] ?? s.session_name;
export const courseLabel = (s: Session, m: Messages) => m.courseName(s.circuit_short_name, s.country_name);
