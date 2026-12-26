import type { RunnerCredential } from './config';
import { Decoder, Profile, Stream } from '@garmin/fitsdk';
import { unzipSync } from 'fflate';

const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';
const PAGE_SIZE = 99;
const MAX_PAGES_PER_REQUEST = 20;

export type ActivityRow = {
  runner_id: string;
  garmin_activity_id: number;
  activity_type: string;
  start_time_local: string;
  distance_m: number;
  duration_s: number;
  avg_hr: number | null;
  max_hr: number | null;
  raw: Record<string, string | number>;
};

function tokenFrom(value: unknown): string | null {
  if (typeof value === 'string' && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/.test(value.trim())) return value.trim();
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) { const token = tokenFrom(item); if (token) return token; }
    return null;
  }
  for (const [key, item] of Object.entries(value)) {
    if (/token/i.test(key) && typeof item === 'string' && item.trim()) return item.trim();
    const nested = tokenFrom(item); if (nested) return nested;
  }
  return null;
}

async function request(url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(25_000) });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error('Garmin rejected this runner’s API key.');
    if (response.status === 429 || response.status >= 500) throw new Error('Garmin is temporarily unavailable. Try syncing again later.');
    throw new Error(`Garmin returned an error (${response.status}).`);
  }
  return response;
}

export async function fetchRunningActivities(base: string, credential: RunnerCredential, startDate: string, endDate: string, token: string): Promise<ActivityRow[]> {

  const rows: ActivityRow[] = [];
  for (let page = 0; page < MAX_PAGES_PER_REQUEST; page += 1) {
    const url = new URL(`${base}/activitylist-service/activities/search/activities`);
    url.search = new URLSearchParams({ start: String(page * PAGE_SIZE), limit: String(PAGE_SIZE), activityType: 'running', startDate, endDate }).toString();
    const response = await request(url.toString(), {
      headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'garmin-runner-sync/0.1' },
    });
    const items: unknown = await response.json();
    if (!Array.isArray(items)) throw new Error('Garmin returned an unexpected activity list.');
    for (const item of items) { const row = toActivityRow(item, credential.runnerId); if (row) rows.push(row); }
    if (items.length < PAGE_SIZE) return rows;
  }
  throw new Error('This runner has a large backlog. Reduce the initial backfill window before syncing.');
}

export async function fetchActivitySplits(base: string, token: string, activityId: number): Promise<number[]> {
  const response = await request(`${base}/download-service/files/activity/${activityId}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/x-zip-compressed', 'User-Agent': 'garmin-runner-sync/0.1' },
  });
  const zipped = new Uint8Array(await response.arrayBuffer());
  if (zipped.byteLength > 55 * 1024 * 1024) throw new Error('FIT download is too large to process.');
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(zipped); } catch { throw new Error('Garmin returned an invalid FIT archive.'); }
  const fit = Object.entries(files).find(([name]) => name.toLowerCase().endsWith('.fit'))?.[1];
  if (!fit) throw new Error('Garmin activity archive did not contain a FIT file.');
  if (fit.byteLength > 50 * 1024 * 1024) throw new Error('FIT file is too large to process.');
  const stream = Stream.fromBuffer(Buffer.from(fit));
  if (!Decoder.isFIT(stream)) throw new Error('Garmin returned an invalid FIT file.');
  const decoder = new Decoder(stream);
  const samples: Array<{ time: number; distance: number }> = [];
  const { errors } = decoder.read({
    mesgListener: (messageNumber, message) => {
      if (messageNumber !== Profile.MesgNum.RECORD) return;
      const fields = message as unknown as Record<string, unknown>;
      const t = fields.timestamp;
      const time = t instanceof Date ? t.getTime() / 1000 : Number(t);
      const distance = Number(fields.distance);
      if (Number.isFinite(time) && Number.isFinite(distance) && distance >= 0) samples.push({ time, distance });
    },
  });
  if (errors?.length) throw new Error('Could not decode Garmin FIT records.');
  samples.sort((a, b) => a.time - b.time);
  const splits: number[] = [];
  if (!samples.length) return splits;
  let previousBoundary = samples[0].time;
  let km = 1;
  let i = 1;
  while (i < samples.length) {
    const before = samples[i - 1];
    const after = samples[i];
    const target = km * 1000;
    if (after.distance >= target && after.distance > before.distance) {
      const crossingTime = before.time + (after.time - before.time) * (target - before.distance) / (after.distance - before.distance);
      const seconds = Math.round((crossingTime - previousBoundary) * 10) / 10;
      if (seconds > 0 && seconds < 10_000) splits.push(seconds);
      previousBoundary = crossingTime;
      km += 1;
    } else i += 1;
  }
  return splits;
}

export async function authenticateGarmin(base: string, apiKey: string): Promise<string> {
  const response = await request(`${base}${TOKEN_PATH}`, {
    method: 'POST', headers: { Authorization: `ApiKey ${apiKey}`, 'User-Agent': 'garmin-runner-sync/0.1' },
  });
  const body = await response.text();
  let token = tokenFrom(body);
  if (!token) { try { token = tokenFrom(JSON.parse(body)); } catch { /* handled below */ } }
  if (!token) throw new Error('Garmin did not return an access token.');
  return token;
}

function toActivityRow(value: unknown, runnerId: string): ActivityRow | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  const type = item.activityType && typeof item.activityType === 'object'
    ? String((item.activityType as Record<string, unknown>).typeKey || 'unknown') : 'unknown';
  if (!type.toLowerCase().includes('running')) return null;
  const id = Number(item.activityId);
  const distance = Number(item.distance);
  const duration = Number(item.duration);
  const start = String(item.startTimeLocal || '').slice(0, 19).replace('T', ' ');
  if (!Number.isSafeInteger(id) || id < 1 || !Number.isFinite(distance) || distance < 0 ||
      !Number.isFinite(duration) || duration < 0 || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(start)) return null;
  const hr = (v: unknown): number | null => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= 30 && n <= 240 ? n : null;
  };
  const raw: Record<string, string | number> = {};
  for (const key of ['movingDuration', 'elapsedDuration', 'lapCount', 'fastestSplit_1000', 'fastestSplit_5000', 'eventType']) {
    const v = item[key];
    if (typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))) raw[key] = v;
  }
  return {
    runner_id: runnerId, garmin_activity_id: id, activity_type: type.slice(0, 40),
    start_time_local: start, distance_m: Math.round(distance * 10) / 10,
    duration_s: Math.round(duration * 10) / 10,
    avg_hr: hr(item.averageHR), max_hr: hr(item.maxHR), raw,
  };
}

export function utcDate(daysAgo = 0): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}
