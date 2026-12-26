import { createClient } from '@supabase/supabase-js';
import { getConfig, getRunnerCredentialByEmail, getRunnerCredentialById } from '../../../lib/config';
import { authenticateGarmin, fetchActivitySplits, fetchRunningActivities, utcDate } from '../../../lib/garmin';

export const runtime = 'nodejs';
export const maxDuration = 300;

function json(body: unknown, status = 200, origin?: string | null) {
  const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  if (origin) { headers.set('Access-Control-Allow-Origin', origin); headers.set('Vary', 'Origin'); }
  return new Response(JSON.stringify(body), { status, headers });
}

function safeError(error: unknown): string {
  return error instanceof Error ? error.message : 'Sync failed. Try again later.';
}

function allowedOrigin(origin: string | null) {
  return !!origin && (process.env.TRACKER_ORIGIN || '').split(',').map((value) => value.trim()).includes(origin);
}

export async function OPTIONS(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && !allowedOrigin(origin)) return json({ error: 'Origin not allowed.' }, 403);
  const response = new Response(null, { status: 204 });
  if (origin && allowedOrigin(origin)) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    response.headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    response.headers.set('Access-Control-Max-Age', '600');
    response.headers.set('Vary', 'Origin');
  }
  return response;
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && !allowedOrigin(origin)) return json({ error: 'Origin not allowed.' }, 403);
  const match = (request.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
  if (!match) return json({ error: 'A signed-in tracker session is required.' }, 401, origin);

  let body: { runnerId?: unknown } = {};
  try { body = await request.json(); } catch { return json({ error: 'Request body must be valid JSON.' }, 400, origin); }
  const requestedRunnerId = typeof body.runnerId === 'string' ? body.runnerId : undefined;
  let config;
  try { config = getConfig(); } catch (error) { return json({ error: safeError(error) }, 500, origin); }
  const userClient = createClient(config.url, config.anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${match[1]}` } },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(match[1]);
  const user = authData.user;
  if (authError || !user || !user.email) return json({ error: 'Tracker session is invalid.' }, 401, origin);

  let target: ReturnType<typeof getRunnerCredentialById>;
  try {
    target = requestedRunnerId ? getRunnerCredentialById(requestedRunnerId) : getRunnerCredentialByEmail(user.email);
  } catch (error) { return json({ error: safeError(error) }, 500, origin); }
  if (!target) return json({ error: 'No Garmin connection is configured for that runner.' }, 404, origin);
  const [owns, manages] = await Promise.all([
    userClient.rpc('owns_runner', { rid: target.runnerId }),
    userClient.rpc('can_manage_runner', { rid: target.runnerId }),
  ]);
  if (owns.error || manages.error) return json({ error: 'Could not verify access to this runner.' }, 500, origin);
  if (owns.data !== true && manages.data !== true) return json({ error: 'You cannot sync this runner.' }, 403, origin);

  const db = createClient(config.url, config.serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: connection } = await db.from('garmin_connections').select('sync_cursor')
    .eq('runner_id', target.runnerId).maybeSingle();
  const configuredBackfill = Number(process.env.GARMIN_BACKFILL_DAYS || 365) || 365;
  const backfill = Math.min(3650, Math.max(1, configuredBackfill));
  const cursor = connection?.sync_cursor ? new Date(connection.sync_cursor) : null;
  const startDate = cursor && !Number.isNaN(cursor.valueOf())
    ? utcDate(Math.max(0, Math.floor((Date.now() - cursor.valueOf()) / 86_400_000) + 3))
    : utcDate(backfill);
  const { data: syncRequest, error: insertRequestError } = await db.from('sync_requests').insert({
    runner_id: target.runnerId, requested_by: user.id, source: 'app', status: 'running', started_at: new Date().toISOString(),
  }).select('id').single();
  if (insertRequestError || !syncRequest) {
    const code = insertRequestError?.code || 'unknown';
    const message = code === '23505' ? 'A sync request is already queued.'
      : 'Could not create the sync request. Check the service database configuration.';
    return json({ error: `${message} (Code: ${code})` }, code === '23505' ? 409 : 500, origin);
  }
  const requestId = syncRequest.id as string;

  try {
    const endDate = utcDate();
    const garminToken = await authenticateGarmin(config.apiBase, target.apiKey);
    const activities = await fetchRunningActivities(config.apiBase, target, startDate, endDate, garminToken);
    let upserted = 0;
    const stored: Array<{ id: string; garmin_activity_id: number }> = [];
    for (let i = 0; i < activities.length; i += 100) {
      const { data, error } = await db.from('activities').upsert(activities.slice(i, i + 100), {
        onConflict: 'runner_id,garmin_activity_id', ignoreDuplicates: false,
      }).select('id,garmin_activity_id');
      if (error) throw new Error('Could not save synced runs to the tracker.');
      if (data) stored.push(...data);
      upserted += Math.min(100, activities.length - i);
    }
    const candidateIds = new Set(activities.filter((row) =>
      (row.distance_m >= 5000 && row.distance_m < 5600) || (row.distance_m >= 10000 && row.distance_m < 10800))
      .map((row) => row.garmin_activity_id));
    const storedCandidates = stored.filter((row) => candidateIds.has(row.garmin_activity_id));
    const { data: existingSplits, error: splitLookupError } = storedCandidates.length
      ? await db.from('activity_splits').select('activity_id').in('activity_id', storedCandidates.map((row) => row.id))
      : { data: [], error: null };
    if (splitLookupError) throw new Error('Could not check existing time-trial splits.');
    const hasSplits = new Set((existingSplits || []).map((row: { activity_id: string }) => row.activity_id));
    let splitsCreated = 0;
    for (const activity of storedCandidates) {
      if (hasSplits.has(activity.id)) continue;
      try {
        const splits = await fetchActivitySplits(config.apiBase, garminToken, activity.garmin_activity_id);
        if (!splits.length) continue;
        const splitRows = splits.map((split_sec, index) => ({
          activity_id: activity.id, km_index: index + 1, split_sec, source: 'fit_records',
        }));
        const { error } = await db.from('activity_splits').upsert(splitRows, {
          onConflict: 'activity_id,km_index', ignoreDuplicates: true,
        });
        if (!error) splitsCreated += splitRows.length;
      } catch {
        // A bad or unavailable FIT file should not block the runner's activity summaries.
      }
    }
    const newest = activities.reduce<string | null>((latest, row) =>
      !latest || row.start_time_local > latest ? row.start_time_local : latest, null);
    const connectionUpdate: Record<string, unknown> = {
      runner_id: target.runnerId, route: 'personal_api', status: 'active',
      last_synced_at: new Date().toISOString(), last_error: null,
    };
    if (newest) connectionUpdate.sync_cursor = `${newest}+00`;
    const { error: connectionError } = await db.from('garmin_connections').upsert(connectionUpdate, { onConflict: 'runner_id' });
    if (connectionError) throw new Error('Runs were fetched, but sync status could not be saved.');
    await db.from('sync_requests').update({ status: 'done', finished_at: new Date().toISOString(), error: null }).eq('id', requestId);
    return json({ ok: true, runnerId: target.runnerId, activitiesSynced: upserted, splitsCreated, startDate, endDate }, 200, origin);
  } catch (error) {
    const message = safeError(error).slice(0, 300);
    await Promise.all([
      db.from('garmin_connections').upsert({ runner_id: target.runnerId, route: 'personal_api', status: 'error', last_error: message }, { onConflict: 'runner_id' }),
      db.from('sync_requests').update({ status: 'error', finished_at: new Date().toISOString(), error: message }).eq('id', requestId),
    ]);
    return json({ error: message, requestId }, 502, origin);
  }
}
