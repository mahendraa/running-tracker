export type RunnerCredential = { email: string; runnerId: string; apiKey: string };

export function getConfig() {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const apiBase = (process.env.GARMIN_API_BASE || 'https://personal.connectapi.garmin.com').replace(/\/$/, '');
  if (!url || !anonKey || !serviceRoleKey) throw new Error('Server configuration is incomplete.');
  if (!apiBase.startsWith('https://')) throw new Error('Garmin API base must use HTTPS.');
  return { url, anonKey, serviceRoleKey, apiBase };
}

export function getRunnerCredentialById(runnerId: string): RunnerCredential | null {
  const raw = process.env.RUNNER_CREDENTIALS_JSON;
  if (!raw) throw new Error('Runner credentials are not configured.');
  let entries: unknown;
  try { entries = JSON.parse(raw); } catch { throw new Error('Runner credential configuration is invalid.'); }
  if (!Array.isArray(entries)) throw new Error('Runner credential configuration must be a JSON array.');
  const matches = entries.filter((entry): entry is RunnerCredential =>
    !!entry && typeof entry === 'object' &&
    typeof (entry as RunnerCredential).runnerId === 'string' &&
    (entry as RunnerCredential).runnerId.toLowerCase() === runnerId.toLowerCase());
  if (matches.length > 1) throw new Error('Runner ID is configured more than once.');
  const item = matches[0];
  if (!item) return null;
  if (!item.email?.trim() || !item.apiKey?.trim()) throw new Error('Runner credential entry is incomplete.');
  return { email: item.email, runnerId: item.runnerId, apiKey: item.apiKey.trim() };
}

export function getRunnerCredentialByEmail(email: string): RunnerCredential | null {
  const raw = process.env.RUNNER_CREDENTIALS_JSON;
  if (!raw) throw new Error('Runner credentials are not configured.');
  let entries: unknown;
  try { entries = JSON.parse(raw); } catch { throw new Error('Runner credential configuration is invalid.'); }
  if (!Array.isArray(entries)) throw new Error('Runner credential configuration must be a JSON array.');
  const wanted = email.trim().toLowerCase();
  const matches = entries.filter((entry): entry is RunnerCredential =>
    !!entry && typeof entry === 'object' && typeof (entry as RunnerCredential).email === 'string' &&
    (entry as RunnerCredential).email.trim().toLowerCase() === wanted);
  if (matches.length > 1) throw new Error('Runner email is configured more than once.');
  const item = matches[0];
  if (!item) return null;
  if (!/^[0-9a-f-]{36}$/i.test(item.runnerId) || !item.apiKey?.trim()) {
    throw new Error('Runner credential entry is incomplete.');
  }
  return { email: item.email, runnerId: item.runnerId, apiKey: item.apiKey.trim() };
}
