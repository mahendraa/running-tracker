export type GarminUnit = 'km' | 'mi';
export type GarminActivity = { type: string; date: string; distance: number };
export type GarminDay = { date: string; km: number; activities: number };
export type GarminImportPreview = {
  days: GarminDay[];
  runningActivities: number;
  skippedActivities: number;
  invalidActivities: number;
};

function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '');
  const firstLine = source.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = [',', ';', '\t'].map((d) => ({ d, count: firstLine.split(d).length - 1 })).sort((a, b) => b.count - a.count)[0]?.d ?? ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '"') {
      if (quoted && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (ch === delimiter && !quoted) {
      row.push(cell);
      cell = '';
    } else if ((ch === '\n' || ch === '\r') && !quoted) {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== '')) rows.push(row);
  return rows;
}

function toDistance(raw: string): number | null {
  let value = raw.trim().replace(/\s/g, '');
  if (!value) return null;
  if (value.includes(',') && value.includes('.')) {
    value = value.lastIndexOf(',') > value.lastIndexOf('.')
      ? value.replace(/\./g, '').replace(',', '.')
      : value.replace(/,/g, '');
  } else if (value.includes(',')) {
    value = value.replace(',', '.');
  }
  const result = Number(value);
  return Number.isFinite(result) && result >= 0 ? result : null;
}

function toIsoDate(raw: string): string | null {
  const value = raw.trim();
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!iso) return null;
  const date = `${iso[1]}-${iso[2]}-${iso[3]}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
}

export function readGarminActivities(text: string): GarminActivity[] {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('The CSV file has no activity rows.');
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const typeIndex = headers.indexOf('activity type');
  const dateIndex = headers.indexOf('date');
  const distanceIndex = headers.indexOf('distance');
  if (typeIndex < 0 || dateIndex < 0 || distanceIndex < 0) {
    throw new Error('Could not find the required Activity Type, Date, and Distance columns in this Garmin CSV.');
  }
  return rows.slice(1).map((row) => ({
    type: (row[typeIndex] ?? '').trim(),
    date: (row[dateIndex] ?? '').trim(),
    distance: toDistance(row[distanceIndex] ?? '') ?? Number.NaN,
  }));
}

export function prepareGarminImport(activities: GarminActivity[], unit: GarminUnit): GarminImportPreview {
  const byDate = new Map<string, GarminDay>();
  let runningActivities = 0;
  let skippedActivities = 0;
  let invalidActivities = 0;
  for (const activity of activities) {
    if (!/run/i.test(activity.type)) {
      skippedActivities++;
      continue;
    }
    runningActivities++;
    const date = toIsoDate(activity.date);
    if (!date || !Number.isFinite(activity.distance)) {
      invalidActivities++;
      continue;
    }
    const km = activity.distance * (unit === 'mi' ? 1.609344 : 1);
    const day = byDate.get(date) ?? { date, km: 0, activities: 0 };
    day.km += km;
    day.activities++;
    byDate.set(date, day);
  }
  const days = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).map((day) => ({
    ...day,
    km: Math.round(day.km * 10) / 10,
  }));
  return { days, runningActivities, skippedActivities, invalidActivities };
}
