"""Self-test: builds a synthetic FIT file, checks the decoder and split maths, then runs validate.py
against a local mock of the Garmin endpoints. Run: python3 test_validate.py"""
import http.server
import io
import json
import os
import struct
import subprocess
import sys
import tempfile
import threading
import zipfile

import fit_min as F


def definition(local, gnum, fields, dev=False):
    b = bytes([0x40 | local | (0x20 if dev else 0), 0, 0]) + struct.pack('<H', gnum) + bytes([len(fields)])
    for num, size, base in fields:
        b += bytes([num, size, base])
    return b


def make_fit(pace_s_per_km=300.0, km=5.2, pause=None):
    """1 Hz samples at constant pace. pause=(after_s, length_s) inserts a recording gap."""
    speed = 1000.0 / pace_s_per_km
    total = int(km * 1000 / speed)
    t0 = 1_800_000_000
    body = definition(0, F.MSG_RECORD, [(253, 4, 0x86), (5, 4, 0x86), (3, 1, 0x02), (0, 4, 0x85), (1, 4, 0x85)])
    body += definition(1, F.MSG_RECORD, [(5, 4, 0x86), (3, 1, 0x02)])          # no timestamp: compressed headers
    # developer-field definition on local type 2, to prove it is skipped
    body += definition(2, 999, [(0, 1, 0x02)], dev=True) + bytes([1, 0, 2, 0])  # 1 dev field: num 0, size 2, idx 0
    body += bytes([2, 7]) + b'\xaa\xbb'                                          # dev-flag data message: 1 byte + 2 dev bytes
    elapsed = 0
    for i in range(total + 1):
        t = t0 + i + (pause[1] if pause and i > pause[0] else 0)
        d = i * speed
        if i == 10:   # one compressed-timestamp message (time = previous sample + 1 s)
            body += bytes([0x80 | (1 << 5) | ((t - F.FIT_EPOCH) & 0x1F)]) + struct.pack('<IB', int(d * 100), 150)
        else:
            body += bytes([0]) + struct.pack('<IIBii', t - F.FIT_EPOCH, int(d * 100), 150, 123456789, 234567890)
    body += definition(3, F.MSG_SESSION, [(9, 4, 0x86), (8, 4, 0x86), (7, 4, 0x86)])
    body += bytes([3]) + struct.pack('<III', int(total * speed * 100), total * 1000, total * 1000)
    header = struct.pack('<BBHI4s', 12, 0x20, 2000, len(body), b'.FIT')
    return header + body + b'\x00\x00'


def check_decoder():
    r = F.analyze(make_fit())
    assert r['records'] == 1561 and r['records_with_distance'] == 1561, r
    assert r['records_with_gps'] == 1560, r              # the compressed one has no GPS
    assert len(r['splits_sec']) == 5, r['splits_sec']
    assert all(abs(s - 300.0) <= 1.0 for s in r['splits_sec']), r['splits_sec']
    assert abs(r['session_distance_m'] - 5200) < 1, r
    # faster second half: 300 s/km then 270 s/km is not needed; check a different pace
    r2 = F.analyze(make_fit(pace_s_per_km=240, km=10.4))
    assert len(r2['splits_sec']) == 10 and all(abs(s - 240) <= 1.0 for s in r2['splits_sec'])
    # recording gap shows up in max gap
    r3 = F.analyze(make_fit(pause=(600, 90)))
    assert r3['max_gap_s'] == 91, r3['max_gap_s']
    try:
        F.parse_fit(b'not a fit file at all, sorry')
        raise SystemExit('should have failed')
    except ValueError:
        pass
    print('decoder + splits: OK')


FIT_ZIP = None


class Mock(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype='application/json'):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path.endswith('/personal-api-key/token') and self.headers.get('Authorization') == 'ApiKey testkey':
            return self.send(200, {'access_token': 'tok123', 'expires_in': 86400})
        self.send(401, {'error': 'server echoed private data'})

    def do_GET(self):
        if self.headers.get('Authorization') != 'Bearer tok123':
            return self.send(401, {'error': 'no token'})
        p = self.path
        if p.startswith('/activitylist-service/activities/search/activities'):
            if 'startDate=2021' in p:
                return self.send(403, {'message': 'out of range'})
            self.server.seen.append(p)
            return self.send(200, [
                {'activityId': 11, 'activityName': 'Secret name', 'activityType': {'typeKey': 'cycling'}, 'startTimeLocal': '2026-12-20 07:00:00', 'distance': 30000.0, 'duration': 3600.0},
                {'activityId': 12, 'activityName': 'Secret name', 'activityType': {'typeKey': 'running'}, 'startTimeLocal': '2026-12-19 06:30:00', 'distance': 5200.0, 'duration': 1560.0, 'averageHR': 150.0}])
        if p == '/activity-service/activity/12':
            return self.send(200, {'activityId': 12, 'summaryDTO': {}, 'splitSummaries': []})
        if p == '/download-service/files/activity/12':
            assert self.headers.get('Accept') == 'application/x-zip-compressed'
            return self.send(200, FIT_ZIP, 'application/zip')
        if p.startswith('/wellnessactivity-service/activity/summary/range/'):
            if '2021' in p or '2022' in p:
                return self.send(403, {'message': 'out of range'})
            return self.send(200, [{'activityId': 1}])
        self.send(404, {'error': p})


def check_token_shapes():
    import validate as V
    j = json.dumps
    jwt = 'aaaaaaaaaa.bbbbbbbbbbbb.cccccccccccc'
    cases = [
        (j({'access_token': jwt, 'expires_in': 86400}).encode(), jwt),
        (j({'accessToken': 'x' * 30}).encode(), 'x' * 30),
        (j({'data': {'token': 'y' * 30}}).encode(), 'y' * 30),
        (j(jwt).encode(), jwt),
        (jwt.encode(), jwt),
        (b'  ' + jwt.encode() + b'\n', jwt),
        (j({'message': 'denied'}).encode(), None),
        (b'<html>oops</html>', None),
        (b'', None),
        (j(['a']).encode(), None),
    ]
    for body, want in cases:
        tok, desc = V.extract_token(body, 'text/plain')
        assert tok == want, (body, tok, desc)
        assert want is None or want not in desc, desc      # the description never contains the token
    print('token shapes: OK')


def check_end_to_end():
    global FIT_ZIP
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as z:
        z.writestr('12_ACTIVITY.fit', make_fit())
    FIT_ZIP = buf.getvalue()
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Mock)
    srv.seen = []
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    out = tempfile.mkdtemp()
    env = {**os.environ, 'GARMIN_PERSONAL_BASE': f'http://127.0.0.1:{srv.server_port}', 'GARMIN_PERSONAL_API_KEY': 'testkey'}
    here = os.path.dirname(os.path.abspath(__file__))
    p = subprocess.run([sys.executable, os.path.join(here, 'validate.py'), '--out', out], env=env, capture_output=True, text=True, timeout=120, cwd=here)
    rep = open(os.path.join(out, 'report.txt')).read()
    assert p.returncode == 0, p.stdout + p.stderr
    for needle in ['HTTP 200', 'Token received (not shown)', 'Running activities among them: 1', 'ZIP archive containing',
                   'Per-km splits possible from this file: YES', 'Paging (start=2, limit=5): HTTP 200', 'Large page (limit=200): HTTP 200', 'Date filter (startDate=', 'splitSummaries (0 items)', 'How far back does the activity search answer', '7 days ending 8 years ago', '5:00, 5:00, 5:00, 5:00, 5:00', 'HTTP 403']:
        assert needle in rep, (needle, rep)
    for secret in ['tok123', 'testkey', 'Secret name', '123456789']:
        assert secret not in rep and secret not in p.stdout, secret
    assert os.path.exists(os.path.join(out, '12.fit'))
    assert any('activityType=running' in q for q in srv.seen), srv.seen
    assert any('startDate=' in q and 'endDate=' in q for q in srv.seen), srv.seen
    # same run through curl (the fallback used when Python's TLS is too old)
    out2 = tempfile.mkdtemp()
    env['GARMIN_PERSONAL_API_KEY'] = 'testkey'
    pc = subprocess.run([sys.executable, os.path.join(here, 'validate.py'), '--curl', '--out', out2], env=env, capture_output=True, text=True, timeout=120, cwd=here)
    rc = open(os.path.join(out2, 'report.txt')).read()
    assert pc.returncode == 0 and 'Per-km splits possible from this file: YES' in rc and 'HTTP 403' in rc, pc.stdout + pc.stderr
    assert 'testkey' not in rc and 'tok123' not in rc and 'ZIP archive containing' in rc
    print('curl fallback: OK')
    # wrong key must fail cleanly
    env['GARMIN_PERSONAL_API_KEY'] = 'wrong'
    p2 = subprocess.run([sys.executable, os.path.join(here, 'validate.py'), '--out', out], env=env, capture_output=True, text=True, timeout=60, cwd=here)
    assert p2.returncode == 1 and 'No access token' in p2.stdout, p2.stdout
    assert 'server echoed private data' not in p2.stdout
    assert 'server echoed private data' not in open(os.path.join(out, 'report.txt')).read()
    # non-https remote refused
    env['GARMIN_PERSONAL_BASE'] = 'http://example.com'
    p3 = subprocess.run([sys.executable, os.path.join(here, 'validate.py'), '--out', out], env=env, capture_output=True, text=True, timeout=60, cwd=here)
    assert 'non-https' in (p3.stdout + p3.stderr), p3.stdout + p3.stderr
    print('end to end against mock: OK')
    print('--- sample report ---'); print(rep)


if __name__ == '__main__':
    check_decoder()
    check_token_shapes()
    check_end_to_end()
