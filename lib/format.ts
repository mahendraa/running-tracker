// Date and time helpers. All dates are plain YYYY-MM-DD strings handled in UTC,
// so server and browser render identical text.

export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DAY = 86400000;

export const pad = (n: number) => String(n).padStart(2, '0');
export const isoOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
export const msOf = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
/** Today in the viewer's own time zone. */
export const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
/** Monday of the week containing `iso`. */
export const weekOf = (iso: string) => {
  const ms = msOf(iso);
  const dow = (new Date(ms).getUTCDay() + 6) % 7;
  return isoOf(ms - dow * DAY);
};
export const addDays = (iso: string, n: number) => isoOf(msOf(iso) + n * DAY);
export const fmtDay = (iso: string) => {
  const d = new Date(msOf(iso));
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
};
export const fmtDate = (iso: string) => `${fmtDay(iso)} ${iso.slice(0, 4)}`;
export const isIso = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(msOf(s));
export const fmtKm = (k: number) => String(Math.round(k * 10) / 10);

/** Seconds to m:ss, or h:mm:ss from one hour. */
export const fmtT = (sec: number) => {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const x = s % 60;
  return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`;
};
/** Signed seconds difference, e.g. +3 s or −12 s. */
export const fmtD = (d: number) => {
  const r = Math.round(d);
  return r === 0 ? '0 s' : `${r > 0 ? '+' : '−'}${Math.abs(r)} s`;
};

/** "4:05", "4:05.5" or phone keypad input "405" to seconds; NaN when invalid. */
export function parseTime(v: string): number {
  const t = v.trim();
  let m = t.match(/^(\d{1,2}):([0-5]?\d)(?:\.(\d+))?$/);
  if (m) return +m[1] * 60 + +m[2] + (m[3] ? +`0.${m[3]}` : 0);
  m = t.match(/^(\d{1,2})(\d{2})$/);
  if (!m || +m[2] > 59) return NaN;
  return +m[1] * 60 + +m[2];
}
