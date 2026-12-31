#!/usr/bin/env python3
"""Garmin Personal API check for Running Tracker (phase 1: validate).

Reads your key from the environment (never from the command line), then:
  1. exchanges it for a 24 h access token,
  2. lists your recent activities,
  3. downloads the newest run's file and checks it for per-km split data,
  4. probes how far back the date-range endpoint answers.
It writes report.txt with activity IDs and training metrics. The raw files stay in the
output folder so you can inspect them; delete that folder when you are done.

  export GARMIN_PERSONAL_API_KEY='...'      # or: --key-file path (chmod 600)
  python3 validate.py
"""
import argparse
import datetime as dt
import io
import json
import os
import re
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

from fit_min import analyze

BASE = os.environ.get('GARMIN_PERSONAL_BASE', 'https://personal.connectapi.garmin.com').rstrip('/')
TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token'
PAUSE_S = 0.6
lines = []
USE_CURL = False   # set when this Python's TLS is too old for Garmin; requests then go through curl


def say(text=''):
    print(text)
    lines.append(text)


def call_curl(method, url, headers):
    """Same request through the curl on this machine. Headers (incl. the key) go in on stdin, not argv."""
    cfg = ''.join(f'header = "{k}: {v}"\n' for k, v in headers.items())
    with tempfile.TemporaryDirectory() as d:
        hp, bp = os.path.join(d, 'h'), os.path.join(d, 'b')
        cmd = ['curl', '-sS', '--max-time', '60', '-K', '-', '-D', hp, '-o', bp, '-w', '%{http_code}', '-X', method, url]
        if method == 'POST':
            cmd += ['--data-raw', '']
        try:
            r = subprocess.run(cmd, input=cfg, capture_output=True, text=True, timeout=90)
        except FileNotFoundError:
            return 0, {}, b'curl is not installed'
        if r.returncode != 0:
            return 0, {}, r.stderr.strip().encode()
        hdrs = {}
        for ln in open(hp, errors='replace').read().replace('\r', '').split('\n\n')[0].split('\n')[1:]:
            if ':' in ln:
                k, v = ln.split(':', 1)
                hdrs[k.strip()] = v.strip()
        return int(r.stdout.strip() or 0), hdrs, open(bp, 'rb').read()


def call(method, path, headers, query=None):
    global USE_CURL
    url = BASE + path + ('?' + urllib.parse.urlencode(query) if query else '')
    if USE_CURL:
        time.sleep(PAUSE_S)
        return call_curl(method, url, headers)
    req = urllib.request.Request(url, method=method, headers={'User-Agent': 'running-tracker-validate/0.1', **headers},
                                 data=b'' if method == 'POST' else None)
    time.sleep(PAUSE_S)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers or {}), e.read() or b''
    except urllib.error.URLError as e:
        if isinstance(e.reason, ssl.SSLError):
            USE_CURL = True
            say(f'   (This Python could not set up TLS: {e.reason}. Using curl instead.)')
            return call_curl(method, url, headers)
        return 0, {}, str(e.reason).encode()


def as_json(body):
    try:
        return json.loads(body.decode('utf-8'))
    except Exception:
        return None


TOKEN_NAMES = ('access_token', 'accessToken', 'token', 'id_token', 'bearer', 'jwt')
TOKEN_SHAPE = re.compile(r'[A-Za-z0-9._~+/=-]{20,}')


def extract_token(body, ctype=''):
    """Find the access token in the token endpoint's answer. Returns (token or None, description).
    The description says what the answer looked like, never what it contained."""
    text = body.decode('utf-8', 'replace').strip()
    data = as_json(body)
    notes = []

    def walk(o, depth=0):
        if isinstance(o, dict):
            for n in TOKEN_NAMES:
                if isinstance(o.get(n), str) and o[n]:
                    return o[n]
            if depth < 2:
                for v in o.values():
                    t = walk(v, depth + 1)
                    if t:
                        return t
        return None

    if isinstance(data, dict):
        notes.append('JSON object with fields: ' + ', '.join(sorted(data)))
        for k in ('expires_in', 'expiresIn', 'expires_at', 'expiresAt'):
            if data.get(k) is not None:
                notes.append(f'{k} = {data[k]}')
        tok = walk(data)
    elif isinstance(data, str):
        notes.append('JSON string')
        tok = data.strip() if TOKEN_SHAPE.fullmatch(data.strip()) else None
    elif data is None and TOKEN_SHAPE.fullmatch(text):
        notes.append('plain-text body')
        tok = text
    else:
        kind_ = type(data).__name__ if data is not None else 'non-JSON text'
        notes.append(f'{kind_}, {len(text)} characters')
        tok = None
    if tok:
        notes.append(f'token is {len(tok)} characters' + (', JWT-shaped (3 dot-separated parts)' if tok.count('.') == 2 else ''))
    if ctype:
        notes.append(f'content type {ctype}')
    return tok, '; '.join(notes)


def first_list(obj):
    if isinstance(obj, list):
        return obj
    if isinstance(obj, dict):
        for v in obj.values():
            if isinstance(v, list):
                return v
    return None


def pick(d, *names):
    for n in names:
        if isinstance(d, dict) and d.get(n) is not None:
            return d[n]
    return None


def kind(a):
    t = pick(a, 'activityType', 'activityTypeDTO', 'type')
    return (t.get('typeKey') if isinstance(t, dict) else t) or 'unknown'


def mmss(sec):
    m, s = divmod(round(sec), 60)
    return f'{m}:{s:02d}'


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--key-file', help='file holding the key (instead of GARMIN_PERSONAL_API_KEY)')
    ap.add_argument('--out', default='garmin_validate_out', help='output folder (default: %(default)s)')
    ap.add_argument('--limit', type=int, default=30, help='activities to list (default: %(default)s)')
    ap.add_argument('--curl', action='store_true', help='send requests through curl (automatic if this Python\'s TLS is too old)')
    args = ap.parse_args()
    global USE_CURL
    USE_CURL = args.curl

    host = urllib.parse.urlparse(BASE)
    if host.scheme != 'https' and host.hostname not in ('127.0.0.1', 'localhost'):
        sys.exit('Refusing a non-https Garmin URL.')
    key = os.environ.get('GARMIN_PERSONAL_API_KEY')
    if args.key_file:
        key = open(args.key_file).read()
    key = (key or '').strip()
    if not key:
        sys.exit('Set GARMIN_PERSONAL_API_KEY (or use --key-file). The key is never printed or saved.')
    os.umask(0o077)  # Raw Garmin responses and FIT files are private.
    os.makedirs(args.out, mode=0o700, exist_ok=True)

    say(f'Garmin Personal API check, {dt.datetime.now().strftime("%Y-%m-%d %H:%M")} local')
    say(f'Server: {host.scheme}://{host.netloc}')
    rate_limited = []

    def get(path, query=None, token=None, accept=None):
        hdrs = {'Authorization': 'Bearer ' + token}
        if accept:
            hdrs['Accept'] = accept
        st, hd, body = call('GET', path, hdrs, query)
        if st == 429:
            rate_limited.append(hd.get('Retry-After', 'no Retry-After header'))
        return st, hd, body

    # 1. token
    say('\n1. Token')
    st, hd, body = call('POST', TOKEN_PATH, {'Authorization': 'ApiKey ' + key})
    say(f'   POST token endpoint: HTTP {st}')
    token, shape = extract_token(body, hd.get('Content-Type') or hd.get('content-type') or '')
    say(f'   Response: {shape}')
    if not token:
        say('   No access token found in the response. Stopping.')
        return finish(args.out, 1)
    say('   Token received (not shown).')

    # 2. activity list
    say('\n2. Recent activities')
    # Parameters from Garmin's Swagger page: start (offset, default 0), limit (default 99),
    # activityType (parent type key, e.g. running), sortOrder (desc default), startDate/endDate (YYYY-MM-DD, local).
    SEARCH = '/activitylist-service/activities/search/activities'
    st, hd, body = get(SEARCH, {'start': 0, 'limit': args.limit, 'activityType': 'running', 'sortOrder': 'desc'}, token)
    say(f'   GET activity search (activityType=running, start=0, limit={args.limit}): HTTP {st}')
    items = first_list(as_json(body)) if st == 200 else None
    if not items:
        say('   No activity list in the response.')
        return finish(args.out, 1)
    with open(os.path.join(args.out, 'activities.json'), 'wb') as f:
        f.write(body)
    say(f'   {len(items)} activities returned. Fields on the first one: {", ".join(sorted(items[0]))}')
    runs = [a for a in items if 'running' in str(kind(a)).lower()]
    say(f'   Running activities among them: {len(runs)}')
    for a in runs[:8]:
        dist, dur = pick(a, 'distance'), pick(a, 'duration', 'elapsedDuration')
        say(f'   - id {pick(a, "activityId", "id")}  {pick(a, "startTimeLocal", "startTimeGMT")}  {kind(a)}  '
            f'{(dist or 0) / 1000:.2f} km  {mmss(dur) if dur else "?"}  avg HR {pick(a, "averageHR", "avgHr")}')
    if not runs:
        say('   No runs in this page; cannot test the file download.')
        return finish(args.out, 0)
    # What the sync worker will rely on: paging, a larger page, and a date filter.
    st, hd, body = get(SEARCH, {'start': len(items), 'limit': 5, 'activityType': 'running'}, token)
    page2 = first_list(as_json(body)) if st == 200 else None
    say(f'   Paging (start={len(items)}, limit=5): HTTP {st}' + (f', {len(page2)} activities' if page2 is not None else ''))
    st, hd, body = get(SEARCH, {'start': 0, 'limit': 200, 'activityType': 'running'}, token)
    big = first_list(as_json(body)) if st == 200 else None
    say(f'   Large page (limit=200): HTTP {st}' + (f', {len(big)} activities returned' if big is not None else ''))
    since = (dt.date.today() - dt.timedelta(days=30)).isoformat()
    st, hd, body = get(SEARCH, {'startDate': since, 'endDate': dt.date.today().isoformat(), 'activityType': 'running', 'limit': 99}, token)
    recent = first_list(as_json(body)) if st == 200 else None
    say(f'   Date filter (startDate={since}, endDate=today): HTTP {st}' + (f', {len(recent)} runs' if recent is not None else ''))
    run_id = pick(runs[0], 'activityId', 'id')

    # 3. activity detail
    say(f'\n3. Activity detail for id {run_id}')
    st, hd, body = get(f'/activity-service/activity/{run_id}', token=token)
    say(f'   GET activity detail: HTTP {st}')
    detail = as_json(body)
    if isinstance(detail, dict):
        say(f'   Top-level fields: {", ".join(sorted(detail))}')
        def split_keys(o, path='', depth=0):
            found = []
            if isinstance(o, dict) and depth < 3:
                for k, v in o.items():
                    here = f'{path}.{k}' if path else k
                    if 'split' in k.lower() or 'lap' in k.lower():
                        found.append(here + (f' ({len(v)} items)' if isinstance(v, list) else ''))
                    found += split_keys(v, here, depth + 1)
            return found
        say(f'   Fields with "split" or "lap" in the name: {split_keys(detail) or "none"}')

    # 4. file download
    say(f'\n4. Activity file for id {run_id}')
    st, hd, body = get(f'/download-service/files/activity/{run_id}', token=token, accept='application/x-zip-compressed')
    say(f'   GET file download: HTTP {st}, {len(body)} bytes, content type {hd.get("Content-Type", "?")}')
    fit = None
    if body[:2] == b'PK':
        with zipfile.ZipFile(io.BytesIO(body)) as z:
            names = z.namelist()
            say(f'   ZIP archive containing {len(names)} entries')
            fits = [n for n in names if n.lower().endswith('.fit')]
            fit = z.read(fits[0]) if fits else None
    elif body[8:12] == b'.FIT':
        fit = body
    if fit is None:
        say('   No FIT file found.')
    else:
        with open(os.path.join(args.out, f'{run_id}.fit'), 'wb') as f:
            f.write(fit)
        try:
            r = analyze(fit)
        except Exception as e:
            say(f'   FIT file received ({len(fit)} bytes) but could not be read: {e}')
        else:
            n = r['records']
            say(f'   FIT file: {len(fit)} bytes, {r["messages"]} messages, {n} record samples, {r["laps"]} laps')
            say(f'   Samples with time: {r["records_with_time"]}, distance: {r["records_with_distance"]}, '
                f'heart rate: {r["records_with_heart_rate"]}, GPS: {r["records_with_gps"]}')
            say(f'   Sample gap: median {r["median_gap_s"]} s, longest {r["max_gap_s"]} s')
            say(f'   Last distance sample: {r["last_distance_m"]} m. Session: distance {r["session_distance_m"]} m, '
                f'timer {r["session_timer_s"]} s, elapsed {r["session_elapsed_s"]} s')
            sp = r['splits_sec']
            say(f'   Per-km splits from distance samples ({len(sp)}): {", ".join(mmss(x) for x in sp) or "none"}')
            ok = r['records_with_distance'] > 0 and r['records_with_time'] > 0
            say(f'   Per-km splits possible from this file: {"YES" if ok else "NO"}')
            say('   Compare these splits with the Garmin Connect app. A long gap above means a pause; '
                'splits that span it will look slow.')

    # 5. history depth, using the same search endpoint the sync worker will use
    say('\n5. How far back does the activity search answer?')
    today = dt.date.today()
    probes = [('last 7 days', today - dt.timedelta(days=7), today),
              ('7 days ending 1 year ago', today - dt.timedelta(days=372), today - dt.timedelta(days=365)),
              ('7 days ending 2 years ago', today - dt.timedelta(days=737), today - dt.timedelta(days=730)),
              ('7 days ending 3 years ago', today - dt.timedelta(days=1102), today - dt.timedelta(days=1095)),
              ('7 days ending 5 years ago', today - dt.timedelta(days=1832), today - dt.timedelta(days=1825)),
              ('7 days ending 8 years ago', today - dt.timedelta(days=2927), today - dt.timedelta(days=2920)),
              ('one 365-day window ending today', today - dt.timedelta(days=365), today)]
    for label, a, b in probes:
        st, hd, body = get(SEARCH, {'startDate': a.isoformat(), 'endDate': b.isoformat(), 'activityType': 'running', 'limit': 99}, token)
        lst = first_list(as_json(body)) if st == 200 else None
        extra = f', {len(lst)} runs' + (' (page is full, there may be more)' if len(lst) >= 99 else '') if lst is not None else ''
        say(f'   {label} ({a} to {b}): HTTP {st}{extra}')
    say('   A window with 0 runs may simply mean you did not run then; only an error tells you the history is not available.')

    say('\nRate limiting')
    say(f'   429 responses seen: {len(rate_limited)}' + (f' (Retry-After: {rate_limited})' if rate_limited else ''))
    say('   Garmin publishes no numeric limits; this run made about 17 requests, 0.6 s apart.')
    return finish(args.out, 0)


def finish(out, code):
    path = os.path.join(out, 'report.txt')
    with open(path, 'w') as f:
        f.write('\n'.join(lines) + '\n')
    print(f'\nReport saved to {path}. Review the report before sharing it. Delete the folder {out} when you are done.')
    return code


if __name__ == '__main__':
    sys.exit(main())
