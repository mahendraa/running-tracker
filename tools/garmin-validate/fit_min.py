"""Minimal read-only FIT decoder, standard library only.

Reads just enough of a Garmin .FIT activity file to answer one question: does it carry
timestamped distance samples, and what per-km splits do they give? It handles normal and
compressed-timestamp headers and skips developer fields. It is not a full FIT SDK.
"""
import statistics
import struct

FIT_EPOCH = 631065600  # Unix time of 1989-12-31T00:00:00Z, the FIT time origin

_SIZE = {0: 1, 1: 1, 2: 1, 3: 2, 4: 2, 5: 4, 6: 4, 8: 4, 9: 8, 10: 1, 11: 2, 12: 4, 13: 1, 14: 8, 15: 8, 16: 8}
_CODE = {0: 'B', 1: 'b', 2: 'B', 3: 'h', 4: 'H', 5: 'i', 6: 'I', 8: 'f', 9: 'd', 10: 'B', 11: 'H', 12: 'I', 13: 'B',
         14: 'q', 15: 'Q', 16: 'Q'}
_INVALID = {0: 0xFF, 1: 0x7F, 2: 0xFF, 3: 0x7FFF, 4: 0xFFFF, 5: 0x7FFFFFFF, 6: 0xFFFFFFFF, 10: 0, 11: 0, 12: 0,
            13: 0xFF, 14: 0x7FFFFFFFFFFFFFFF, 15: 0xFFFFFFFFFFFFFFFF, 16: 0}

MSG_SESSION, MSG_LAP, MSG_RECORD = 18, 19, 20
F_TIMESTAMP = 253


def parse_fit(data):
    """Return a list of (global_message_number, {field_number: value}). Invalid values are None."""
    if len(data) < 14 or data[8:12] != b'.FIT':
        raise ValueError('not a FIT file (missing .FIT signature)')
    header = data[0]
    end = min(len(data), header + struct.unpack_from('<I', data, 4)[0])
    pos = header
    defs = {}
    out = []
    last_ts = None
    while pos < end:
        h = data[pos]
        pos += 1
        compressed = bool(h & 0x80)
        if not compressed and (h & 0x40):          # definition message
            local = h & 0x0F
            has_dev = bool(h & 0x20)
            pos += 1                                # reserved byte
            endian = '>' if data[pos] == 1 else '<'
            pos += 1
            gnum = struct.unpack_from(endian + 'H', data, pos)[0]
            pos += 2
            n = data[pos]
            pos += 1
            fields = [tuple(data[pos + 3 * i:pos + 3 * i + 3]) for i in range(n)]
            pos += 3 * n
            dev_size = 0
            if has_dev:
                nd = data[pos]
                pos += 1
                dev_size = sum(data[pos + 3 * i + 1] for i in range(nd))
                pos += 3 * nd
            defs[local] = (endian, gnum, fields, dev_size)
            continue
        local = (h >> 5) & 0x03 if compressed else h & 0x0F
        if local not in defs:
            raise ValueError('data message before its definition')
        endian, gnum, fields, dev_size = defs[local]
        msg = {}
        for num, size, btype in fields:
            base = btype & 0x1F
            raw = data[pos:pos + size]
            pos += size
            if base in _CODE and size == _SIZE[base]:
                val = struct.unpack(endian + _CODE[base], raw)[0]
                msg[num] = None if val == _INVALID.get(base) else val
            else:
                msg[num] = raw if base == 7 or size else None
        pos += dev_size
        if compressed and last_ts is not None:
            ts = (last_ts & ~0x1F) | (h & 0x1F)
            if ts < last_ts:
                ts += 0x20
            msg[F_TIMESTAMP] = ts
        if isinstance(msg.get(F_TIMESTAMP), int):
            last_ts = msg[F_TIMESTAMP]
        out.append((gnum, msg))
    return out


def km_splits(samples):
    """samples: [(unix_seconds, distance_m)] in time order. Returns per-km split seconds, by
    interpolating the time at each exact 1000 m mark. Anything after the last full km is ignored."""
    pts = [(t, d) for t, d in samples if d is not None]
    pts.sort(key=lambda p: p[0])
    splits, prev_t, k, i = [], None, 1, 1
    if not pts:
        return splits
    prev_t = pts[0][0]
    while i < len(pts):
        t0, d0 = pts[i - 1]
        t1, d1 = pts[i]
        target = k * 1000.0
        if d1 >= target and d1 > d0:
            t = t0 + (t1 - t0) * (target - d0) / (d1 - d0)
            splits.append(round(t - prev_t, 1))
            prev_t = t
            k += 1
            continue            # the same segment may hold the next mark too
        i += 1
    return splits


def analyze(data):
    msgs = parse_fit(data)
    recs = [m for g, m in msgs if g == MSG_RECORD]
    sessions = [m for g, m in msgs if g == MSG_SESSION]
    laps = [m for g, m in msgs if g == MSG_LAP]
    samples = [(FIT_EPOCH + m[F_TIMESTAMP], m[5] / 100.0) for m in recs
               if isinstance(m.get(F_TIMESTAMP), int) and m.get(5) is not None]
    times = [FIT_EPOCH + m[F_TIMESTAMP] for m in recs if isinstance(m.get(F_TIMESTAMP), int)]
    gaps = [b - a for a, b in zip(times, times[1:])]
    s = sessions[0] if sessions else {}
    scaled = lambda key, div: (s[key] / div) if isinstance(s.get(key), (int, float)) else None
    return {
        'messages': len(msgs),
        'records': len(recs),
        'records_with_time': len(times),
        'records_with_distance': len(samples),
        'records_with_heart_rate': sum(1 for m in recs if m.get(3) is not None),
        'records_with_gps': sum(1 for m in recs if m.get(0) is not None and m.get(1) is not None),
        'median_gap_s': statistics.median(gaps) if gaps else None,
        'max_gap_s': max(gaps) if gaps else None,
        'last_distance_m': samples[-1][1] if samples else None,
        'laps': len(laps),
        'session_distance_m': scaled(9, 100.0),
        'session_timer_s': scaled(8, 1000.0),
        'session_elapsed_s': scaled(7, 1000.0),
        'splits_sec': km_splits(samples),
    }
