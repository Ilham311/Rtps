import fs from 'fs';

const ALLOWED = [
  'APP', 'RTMP_PORT', 'HLS_VARIANT', 'PUBLIC_RTMP_URL',
  'STREAM_KEY', 'DASHBOARD_USER', 'DASHBOARD_PASS',
  'RTMPS_ENABLE', 'RTMPS_CERT_DAYS',
  'TRANSCODE_ENABLE', 'TRANSCODE_PROFILES', 'TRANSCODE_PRESET', 'TRANSCODE_TUNE',
  'TRANSCODE_AUDIO_KBPS', 'TRANSCODE_GOP',
  'RECORD_ENABLE', 'RECORD_FORMAT', 'RECORD_SEGMENT', 'RECORD_DELETE_AFTER', 'RECORD_PATH',
  'HLS_SEGMENT_DURATION', 'HLS_SEGMENT_COUNT', 'HLS_PART_DURATION', 'HLS_SEGMENT_MAX_SIZE',
  'HLS_DIRECTORY', 'HLS_ALWAYS_REMUX', 'HLS_ALLOW_ORIGINS',
  'PATH_MAX_READERS', 'READ_TIMEOUT', 'WRITE_QUEUE_SIZE',
  'HOOK_ONLINE', 'HOOK_UNAVAILABLE', 'HOOK_READ', 'HOOK_UNREAD',
  'METRICS_ENABLE', 'AUTO_SECRETS'
];

const SECRET_KEYS = ['STREAM_KEY', 'DASHBOARD_PASS'];
const SECRET_MASK = '***';
const MAX_BODY = 64 * 1024;
const SAMPLES = 300;

function fail(r, code, message) {
  r.headersOut['Content-Type'] = 'text/plain; charset=utf-8';
  r.headersOut['Cache-Control'] = 'no-store';
  r.return(code, message);
}

function configPath(r) {
  return r.variables.rtps_conf_file;
}

const FLAG_KEYS = [
  'TRANSCODE_ENABLE', 'RTMPS_ENABLE', 'HLS_ALWAYS_REMUX', 'RECORD_ENABLE',
  'METRICS_ENABLE', 'AUTO_SECRETS'
];
const DUR_KEYS = [
  'HLS_SEGMENT_DURATION', 'HLS_PART_DURATION', 'READ_TIMEOUT',
  'RECORD_SEGMENT', 'RECORD_DELETE_AFTER'
];
const NUM_KEYS = [
  'HLS_SEGMENT_COUNT', 'PATH_MAX_READERS', 'WRITE_QUEUE_SIZE'
];
const PRESET_VALUES = [
  'ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow',
  'slower', 'veryslow'
];
const TUNE_VALUES = [
  'zerolatency', 'film', 'animation', 'grain', 'stillimage', 'fastdecode', 'none'
];
const HOOK_KEYS = ['HOOK_ONLINE', 'HOOK_UNAVAILABLE', 'HOOK_READ', 'HOOK_UNREAD'];

function isPort(v) {
  if (v === '') return true;
  if (!/^[0-9]{1,5}$/.test(v)) return false;
  const n = Number(v);
  return n >= 1 && n <= 65535;
}

function isFlag(v) {
  return v === '0' || v === '1';
}

function isDur(v) {
  return /^([0-9]{1,6}(ms|s|m|h))?$/.test(v);
}

function isProfileList(v) {
  const part = '[A-Za-z0-9-]+:[0-9]{2,5}:[0-9]{2,5}:[0-9]{2,6}';
  return new RegExp('^' + part + '(,' + part + '){0,4}$').test(v);
}

function validateValue(key, value) {
  if (FLAG_KEYS.indexOf(key) !== -1 && !isFlag(value)) return key + ' must be 0 or 1';
  if (key === 'RTMP_PORT' && !isPort(value)) return 'invalid RTMP_PORT';
  if (key === 'APP' && !/^[A-Za-z0-9_-]{1,32}$/.test(value)) return 'invalid APP';
  if (key === 'HLS_VARIANT' && ['mpegts', 'fmp4', 'lowLatency'].indexOf(value) === -1) return 'invalid HLS_VARIANT';
  if (key === 'RTMPS_CERT_DAYS' && !/^[0-9]{1,5}$/.test(value)) return 'invalid RTMPS_CERT_DAYS';
  if (DUR_KEYS.indexOf(key) !== -1 && !isDur(value)) return 'invalid duration in ' + key;
  if (key === 'HLS_SEGMENT_COUNT' && !/^[0-9]{1,3}$/.test(value)) return 'invalid HLS_SEGMENT_COUNT';
  if ((key === 'PATH_MAX_READERS' || key === 'WRITE_QUEUE_SIZE') && !/^[0-9]{1,6}$/.test(value)) return 'invalid number in ' + key;
  if (key === 'TRANSCODE_AUDIO_KBPS' && !/^[0-9]{2,4}$/.test(value)) return 'invalid TRANSCODE_AUDIO_KBPS';
  if (key === 'TRANSCODE_GOP' && !/^[0-9]{1,4}$/.test(value)) return 'invalid TRANSCODE_GOP';
  if (key === 'HLS_SEGMENT_MAX_SIZE' && !/^[0-9]{1,5}[KMGT]?$/.test(value)) return 'invalid HLS_SEGMENT_MAX_SIZE';
  if (key === 'HLS_DIRECTORY' && value !== '' && value.charAt(0) !== '/') return 'HLS_DIRECTORY must be an absolute path or empty';
  if (key === 'RECORD_PATH' && value.charAt(0) !== '/') return 'RECORD_PATH must be an absolute path';
  if (key === 'RECORD_FORMAT' && ['fmp4', 'mpegts'].indexOf(value) === -1) return 'invalid RECORD_FORMAT';
  if (key === 'HLS_ALLOW_ORIGINS' && !/^(\*|[A-Za-z0-9*._:/-]+(,[A-Za-z0-9*._:/-]+)*)$/.test(value)) return 'invalid HLS_ALLOW_ORIGINS';
  if (key === 'STREAM_KEY' && value !== '' && value !== SECRET_MASK && !/^[A-Za-z0-9_-]{4,64}$/.test(value)) return 'invalid STREAM_KEY (4-64 of A-Za-z0-9_-)';
  if (key === 'DASHBOARD_USER' && value !== '' && !/^[A-Za-z0-9_.-]{1,32}$/.test(value)) return 'invalid DASHBOARD_USER';
  if (key === 'DASHBOARD_PASS' && value !== '' && value !== SECRET_MASK && !/^[A-Za-z0-9_.!@#%^&*+=:-]{1,128}$/.test(value)) return 'invalid DASHBOARD_PASS';
  if (key === 'PUBLIC_RTMP_URL' && value !== '' && !/^(rtmps?):\/\/[A-Za-z0-9._-]+(:[0-9]{1,5})?\/?$/.test(value)) return 'invalid PUBLIC_RTMP_URL';
  if (key === 'TRANSCODE_PRESET' && PRESET_VALUES.indexOf(value) === -1) return 'invalid TRANSCODE_PRESET';
  if (key === 'TRANSCODE_TUNE' && TUNE_VALUES.indexOf(value) === -1) return 'invalid TRANSCODE_TUNE';
  if (key === 'TRANSCODE_PROFILES' && value !== '' && !isProfileList(value)) return 'invalid TRANSCODE_PROFILES';
  if (HOOK_KEYS.indexOf(key) !== -1 && value.indexOf('"') !== -1) return 'double quotes are not allowed in ' + key;
  return null;
}

function validateLine(line) {
  if (line === '' || line.charAt(0) === '#') return null;
  const idx = line.indexOf('=');
  if (idx <= 0) return 'line without KEY=VALUE: ' + line;
  const key = line.slice(0, idx).trim();
  const value = line.slice(idx + 1);
  if (ALLOWED.indexOf(key) === -1) return 'unknown key: ' + key;
  if (/[\r\n]/.test(value)) return 'newline in value: ' + key;
  return validateValue(key, value);
}

function maskText(text) {
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let replaced = line;
    for (let k = 0; k < SECRET_KEYS.length; k++) {
      const key = SECRET_KEYS[k];
      if (line.indexOf(key + '=') === 0) {
        const value = line.slice(key.length + 1);
        if (value !== '') replaced = key + '=' + SECRET_MASK;
        break;
      }
    }
    out.push(replaced);
  }
  return out.join('\n');
}

function get(r) {
  const path = configPath(r);
  try {
    const data = fs.readFileSync(path, 'utf8');
    r.headersOut['Content-Type'] = 'text/plain; charset=utf-8';
    r.headersOut['Cache-Control'] = 'no-store';
    r.return(200, maskText(data));
  } catch (e) {
    fail(r, 500, 'cannot read ' + path + ': ' + e.message);
  }
}

function restoreSecrets(r, incoming, previous) {
  const prev = {};
  const prevLines = previous.split('\n');
  for (let i = 0; i < prevLines.length; i++) {
    const idx = prevLines[i].indexOf('=');
    if (idx <= 0) continue;
    prev[prevLines[i].slice(0, idx).trim()] = prevLines[i].slice(idx + 1);
  }
  const lines = incoming.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const idx = lines[i].indexOf('=');
    if (idx > 0) {
      const key = lines[i].slice(0, idx).trim();
      const value = lines[i].slice(idx + 1);
      if (value === SECRET_MASK) {
        out.push(key + '=' + (prev[key] !== undefined ? prev[key] : ''));
        continue;
      }
    }
    out.push(lines[i]);
  }
  return out.join('\n');
}

function originAllowed(r) {
  const origin = r.headersIn['Origin'];
  if (!origin) return true;
  const host = (r.headersIn['Host'] || '').toLowerCase();
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/]+)\/?$/i.exec(origin);
  return !!(m && m[1].toLowerCase() === host);
}

function secureFile(path) {
  try {
    if (typeof fs.chmodSync === 'function') fs.chmodSync(path, 0o660);
  } catch (e) {}
}

function put(r) {
  if (!originAllowed(r)) return fail(r, 403, 'cross-origin config writes are not allowed');

  const body = r.requestText || '';
  if (body.length > MAX_BODY) return fail(r, 413, 'config too large');

  const path = configPath(r);
  let previous = '';
  try {
    previous = fs.readFileSync(path, 'utf8');
  } catch (e0) {
    previous = '';
  }

  const restored = restoreSecrets(r, body.replace(/\r/g, ''), previous);
  const lines = restored.split('\n');
  const out = [];
  const values = {};
  for (let i = 0; i < lines.length; i++) {
    const err = validateLine(lines[i]);
    if (err) return fail(r, 400, 'invalid config: ' + err);
    const eq = lines[i].indexOf('=');
    if (eq > 0 && lines[i].charAt(0) !== '#') values[lines[i].slice(0, eq).trim()] = lines[i].slice(eq + 1);
    out.push(lines[i]);
  }
  const dashUser = values.DASHBOARD_USER || '';
  const dashPass = values.DASHBOARD_PASS || '';
  if ((dashUser && !dashPass) || (!dashUser && dashPass)) {
    return fail(r, 400, 'invalid config: DASHBOARD_USER and DASHBOARD_PASS must be set together');
  }
  if (values.TRANSCODE_ENABLE === '1' && !values.TRANSCODE_PROFILES) {
    return fail(r, 400, 'invalid config: TRANSCODE_PROFILES is required when TRANSCODE_ENABLE=1');
  }
  while (out.length && out[out.length - 1] === '') out.pop();

  const tmp = path + '.tmp';
  const text = out.join('\n') + '\n';
  try {
    fs.writeFileSync(tmp, text);
    secureFile(tmp);
    const backup = path + '.bak';
    try {
      fs.unlinkSync(backup);
    } catch (e1) {
    }
    try {
      fs.copyFileSync(path, backup);
      secureFile(backup);
    } catch (e2) {
    }
    fs.renameSync(tmp, path);
    secureFile(path);
    r.headersOut['Cache-Control'] = 'no-store';
    r.return(200, maskText(text));
  } catch (e) {
    fail(r, 500, 'cannot write ' + path + ': ' + e.message);
  }
}

function handler(r) {
  if (r.method === 'PUT') {
    return put(r);
  }
  return get(r);
}

function safeJoin(base, segments) {
  const baseAbs = base.replace(/\/+$/, '');
  const parts = segments.join('/').split('/');
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p === '' || p === '.' || p === '..' || p.indexOf('\0') !== -1) return null;
  }
  return baseAbs + '/' + parts.join('/');
}

function isRecordingSegment(name) {
  if (name.charAt(0) === '.') return false;
  return !!/(\.mp4|\.ts|\.mkv|\.flv)$/i.exec(name);
}

function recordings(r) {
  const base = r.variables.rtps_record_dir;
  if (!base || base === '/nonexistent-rtps-recordings') return fail(r, 503, 'recordings directory is not configured');
  const stream = r.args.stream || '';
  const want = stream ? stream.split('/') : null;

  r.headersOut['Cache-Control'] = 'no-store';
  r.headersOut['Content-Type'] = 'application/json; charset=utf-8';

  try {
    const dirs = fs.readdirSync(base, { withFileTypes: true });
    const out = [];
    for (let i = 0; i < dirs.length; i++) {
      if (!dirs[i].isDirectory()) continue;
      const appDir = safeJoin(base, [dirs[i].name]);
      if (!appDir) continue;
      const subs = fs.readdirSync(appDir, { withFileTypes: true });
      for (let j = 0; j < subs.length; j++) {
        if (!subs[j].isDirectory()) continue;
        if (want && (dirs[i].name !== want[0] || subs[j].name !== want[1])) continue;
        const streamDir = safeJoin(base, [dirs[i].name, subs[j].name]);
        if (!streamDir) continue;
        const entries = fs.readdirSync(streamDir);
        const files = [];
        for (let k = 0; k < entries.length; k++) {
          if (!isRecordingSegment(entries[k])) continue;
          const full = safeJoin(base, [dirs[i].name, subs[j].name, entries[k]]);
          if (!full) continue;
          let st;
          try {
            st = fs.statSync(full);
          } catch (e) {
            continue;
          }
          files.push({ name: entries[k], size: st.size, mtime: st.mtime.toISOString() });
        }
        files.sort(function (a, b) { return a.name < b.name ? 1 : -1; });
        out.push({ path: dirs[i].name + '/' + subs[j].name, count: files.length, files: files });
      }
    }
    r.return(200, JSON.stringify({ items: out }));
  } catch (e) {
    if (e.code === 'ENOENT') {
      r.return(200, JSON.stringify({ items: [] }));
      return;
    }
    fail(r, 500, 'cannot list recordings: ' + e.message);
  }
}

function recordFile(r) {
  const base = r.variables.rtps_record_dir;
  if (!base || base === '/nonexistent-rtps-recordings') return fail(r, 503, 'recordings directory is not configured');
  const app = r.args.app || '';
  const stream = r.args.stream || '';
  const file = r.args.file || '';
  const full = safeJoin(base, [app, stream, file]);
  if (!full || !isRecordingSegment(file)) return fail(r, 400, 'invalid recording path');
  let real;
  try {
    real = fs.realpathSync(full);
  } catch (e) {
    return fail(r, 404, 'recording not found');
  }
  let baseReal;
  try {
    baseReal = fs.realpathSync(base.replace(/\/+$/, ''));
  } catch (e) {
    return fail(r, 503, 'recordings directory is not configured');
  }
  if (real.indexOf(baseReal + '/') !== 0) return fail(r, 400, 'invalid recording path');
  let st;
  try {
    st = fs.statSync(real);
  } catch (e) {
    return fail(r, 404, 'recording not found');
  }
  if (!st.isFile()) return fail(r, 400, 'not a file');
  const rel = real.slice(baseReal.length);
  r.internalRedirect('/_rtps_recordings' + rel);
}

function recordDelete(r) {
  const base = r.variables.rtps_record_dir;
  if (!base || base === '/nonexistent-rtps-recordings') return fail(r, 503, 'recordings directory is not configured');
  const app = r.args.app || '';
  const stream = r.args.stream || '';
  const file = r.args.file || '';
  const full = safeJoin(base, [app, stream, file]);
  if (!full || !isRecordingSegment(file)) return fail(r, 400, 'invalid recording path');
  let real;
  try {
    real = fs.realpathSync(full);
  } catch (e) {
    return fail(r, 404, 'recording not found');
  }
  let baseReal;
  try {
    baseReal = fs.realpathSync(base.replace(/\/+$/, ''));
  } catch (e) {
    return fail(r, 503, 'recordings directory is not configured');
  }
  if (real.indexOf(baseReal + '/') !== 0) return fail(r, 400, 'invalid recording path');
  let st;
  try {
    st = fs.statSync(real);
  } catch (e) {
    return fail(r, 404, 'recording not found');
  }
  if (!st.isFile()) return fail(r, 400, 'not a file');
  try {
    fs.unlinkSync(real);
    r.headersOut['Content-Type'] = 'application/json; charset=utf-8';
    r.headersOut['Cache-Control'] = 'no-store';
    r.return(200, JSON.stringify({ deleted: file }));
  } catch (e) {
    fail(r, 500, 'cannot delete recording: ' + e.message);
  }
}

function generateKey() {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const bytes = new Uint8Array(64);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length && out.length < 32; i++) {
    if (bytes[i] < 248) out += alpha.charAt(bytes[i] % 64);
  }
  return out;
}

function rotateKey(r) {
  if (!originAllowed(r)) return fail(r, 403, 'cross-origin writes are not allowed');
  const path = configPath(r);
  let text = '';
  try {
    text = fs.readFileSync(path, 'utf8');
  } catch (e) {
    return fail(r, 500, 'cannot read ' + path);
  }
  const key = generateKey();
  const lines = text.split('\n');
  let found = false;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].indexOf('STREAM_KEY=') === 0) {
      lines[i] = 'STREAM_KEY=' + key;
      found = true;
      break;
    }
  }
  if (!found) lines.push('STREAM_KEY=' + key);
  const tmp = path + '.tmp';
  try {
    fs.writeFileSync(tmp, lines.join('\n') + '\n');
    secureFile(tmp);
    const backup = path + '.bak';
    try {
      fs.unlinkSync(backup);
    } catch (e0) {
    }
    try {
      fs.copyFileSync(path, backup);
      secureFile(backup);
    } catch (e1) {
    }
    fs.renameSync(tmp, path);
    secureFile(path);
  } catch (e) {
    return fail(r, 500, 'cannot write ' + path + ': ' + e.message);
  }
  r.headersOut['Content-Type'] = 'application/json; charset=utf-8';
  r.headersOut['Cache-Control'] = 'no-store';
  r.return(200, JSON.stringify({ streamKey: key, restartRequired: true }));
}

function readPathTelemetry(raw) {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (e) {
    return {};
  }
}

function poll(s) {
  if (typeof ngx === 'undefined' || !ngx.shared || !ngx.shared.rtps) return;
  const zone = ngx.shared.rtps;
  const base = s.variables ? s.variables.rtps_api : '';
  if (!base) return;
  const url = base + '/v3/paths/list?itemsPerPage=100';
  ngx.fetch(url)
    .then(function (res) {
      if (!res.ok) throw new Error('status ' + res.status);
      return res.json();
    })
    .then(function (data) {
      const now = Math.floor(Date.now() / 1000);
      const items = (data && data.items) || [];
      const names = [];
      for (let i = 0; i < items.length; i++) {
        const p = items[i];
        if (!p.name) continue;
        names.push(p.name);
        const key = 't:' + p.name;
        const prev = readPathTelemetry(zone.get(key));
        const inbound = p.inboundBytes || 0;
        const outbound = p.outboundBytes || 0;
        let inRate = 0;
        let outRate = 0;
        let restart = false;
        if (typeof prev.in === 'number' && typeof prev.t === 'number' && now > prev.t) {
          const dt = now - prev.t;
          const dIn = inbound - prev.in;
          const dOut = outbound - prev.out;
          restart = dIn < 0 || dOut < 0;
          inRate = restart ? 0 : Math.round(dIn / dt);
          outRate = restart ? 0 : Math.round(dOut / dt);
        }
        const series = prev.series ? prev.series : [];
        let zeroTicks = 0;
        if (inRate === 0 && p.ready) zeroTicks = (prev.zeroTicks || 0) + 1;
        if (series.length === 0 || series[series.length - 1].t !== now) {
          series.push({ t: now, i: inRate, o: outRate, r: p.readerCount || 0, e: p.inboundFramesInError || 0 });
          while (series.length > SAMPLES) series.shift();
        }
        const fePrev = typeof prev.fe === 'number' ? prev.fe : (p.inboundFramesInError || 0);
        const feNow = p.inboundFramesInError || 0;
        const feRate = feNow >= fePrev ? feNow - fePrev : 0;
        zone.set(key, JSON.stringify({
          in: inbound, out: outbound, t: now,
          online: !!p.online, ready: !!p.ready, recording: !!p.recording,
          readers: p.readerCount || 0, fe: feNow, feRate: feRate,
          zeroTicks: zeroTicks, series: series, restart: restart
        }));
      }
      const prevNames = zone.get('names');
      if (prevNames) {
        let arr = [];
        try {
          arr = JSON.parse(prevNames);
        } catch (e0) {
          arr = [];
        }
        for (let i = 0; i < arr.length; i++) {
          if (names.indexOf(arr[i]) !== -1) continue;
          const key = 't:' + arr[i];
          const prev = readPathTelemetry(zone.get(key));
          if (prev.series) {
            prev.series.push({ t: now, i: 0, o: 0, r: 0, e: prev.fe || 0 });
            while (prev.series.length > SAMPLES) prev.series.shift();
            prev.online = false;
            prev.ready = false;
            prev.recording = false;
            prev.zeroTicks = 0;
            zone.set(key, JSON.stringify(prev));
          }
        }
      }
      zone.set('names', JSON.stringify(names));
      zone.set('engine', JSON.stringify({ ok: true, t: now }));
    })
    .catch(function () {
      zone.set('engine', JSON.stringify({ ok: false, t: Math.floor(Date.now() / 1000) }));
    });
}

const STALL_TICKS = 4;

function zoneRead(r) {
  if (typeof ngx === 'undefined' || !ngx.shared || !ngx.shared.rtps) return null;
  return ngx.shared.rtps;
}

function authZoneRead() {
  if (typeof ngx === 'undefined' || !ngx.shared) return null;
  return ngx.shared.rtps_auth || null;
}

function failHash(s) {
  var h = 2166136261;
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul ? Math.imul(h, 16777619) : (h * 16777619);
  }
  return (h >>> 0) % 512;
}

function statusOf(prev) {
  if (!prev || typeof prev.t !== 'number') return 'unknown';
  if (!prev.online) return 'offline';
  if (!prev.ready) return 'waiting';
  if ((prev.zeroTicks || 0) >= STALL_TICKS) return 'stalled';
  return 'live';
}

function publicSummary(zone, name, withSeries) {
  const prev = readPathTelemetry(zone.get('t:' + name));
  const series = prev.series ? prev.series : [];
  const last = series.length ? series[series.length - 1] : { i: 0, o: 0, r: 0, e: 0 };
  const out = {
    name: name,
    status: statusOf(prev),
    online: !!prev.online,
    ready: !!prev.ready,
    recording: !!prev.recording,
    bitrate: { in: last.i, out: last.o },
    readers: last.r,
    framesError: prev.feRate || 0,
    restart: !!prev.restart
  };
  if (withSeries) out.series = series;
  return out;
}

function playbackState(r) {
  const zone = zoneRead(r);
  if (!zone) return false;
  return zone.get('playback') !== 'off';
}

function publicPlayback(r) {
  r.headersOut['Content-Type'] = 'application/json; charset=utf-8';
  r.headersOut['Cache-Control'] = 'no-store';
  r.return(200, JSON.stringify({ playback: playbackState(r) }));
}

function publicStatus(r) {
  r.headersOut['Content-Type'] = 'application/json; charset=utf-8';
  r.headersOut['Cache-Control'] = 'no-store';
  const zone = zoneRead(r);
  if (!zone) {
    r.return(503, JSON.stringify({ engine: { ok: false }, samples: 0, playback: false, items: [] }));
    return;
  }
  let engine = { ok: false };
  const m = zone.get('engine');
  if (m) {
    try {
      engine = JSON.parse(m);
    } catch (e0) {
      engine = { ok: false };
    }
  }
  const want = r.args.path || '';
  let names = [];
  const raw = zone.get('names');
  if (raw) {
    try {
      names = JSON.parse(raw);
    } catch (e1) {
      names = [];
    }
  }
  if (want) {
    r.return(200, JSON.stringify(publicSummary(zone, want, true)));
    return;
  }
  const items = [];
  const withSeries = r.args.series === '1';
  for (let i = 0; i < names.length; i++) {
    items.push(publicSummary(zone, names[i], withSeries));
  }
  r.return(200, JSON.stringify({ engine: engine, samples: SAMPLES, playback: playbackState(r), items: items }));
}

function watchStreams(r) {
  const base = r.variables.rtps_api || '';
  r.headersOut['Content-Type'] = 'application/json; charset=utf-8';
  r.headersOut['Cache-Control'] = 'no-store';
  if (!base) return fail(r, 503, 'engine unavailable');
  ngx.fetch(base + '/v3/paths/list?itemsPerPage=100')
    .then(function (res) {
      if (!res.ok) throw new Error('status ' + res.status);
      return res.json();
    })
    .then(function (data) {
      const items = ((data && data.items) || []).map(function (p) {
        return {
          name: p.name,
          available: !!p.available,
          online: !!p.online,
          readerCount: p.readerCount || 0
        };
      });
      r.return(200, JSON.stringify({ items: items }));
    })
    .catch(function (e) {
      fail(r, 502, 'stream list unavailable: ' + e.message);
    });
}

function telemetryDetail(r) {
  const zone = zoneRead(r);
  if (!zone) return fail(r, 503, 'telemetry unavailable');
  const want = r.args.path || '';
  const range = r.args.range || '5m';
  if (!want) return fail(r, 400, 'path required');
  const prev = readPathTelemetry(zone.get('t:' + want));
  const series = prev.series ? prev.series : [];
  const now = Math.floor(Date.now() / 1000);
  const windows = { '1m': 60, '5m': 300, '15m': 900 };
  const span = windows[range] || 300;
  const cut = now - span;
  let pts = series.filter(function (p) { return p.t >= cut; });
  if (range === '15m') {
    const agg = [];
    for (let i = 0; i < pts.length; i += 3) {
      const a = pts[i];
      const b = pts[i + 2] || pts[i];
      agg.push({ t: a.t, i: Math.max(a.i, b.i), o: Math.max(a.o, b.o), r: b.r, e: b.e });
    }
    pts = agg;
  }
  r.headersOut['Content-Type'] = 'application/json; charset=utf-8';
  r.headersOut['Cache-Control'] = 'no-store';
  r.return(200, JSON.stringify({ path: want, range: range, points: pts }));
}

function playbackSet(r) {
  const zone = zoneRead(r);
  if (!zone) return fail(r, 503, 'telemetry unavailable');
  const body = r.requestText || '';
  let on = true;
  try {
    const j = JSON.parse(body);
    on = !!(j && j.playback);
  } catch (e) {
    return fail(r, 400, 'invalid body');
  }
  zone.set('playback', on ? 'on' : 'off');
  r.headersOut['Content-Type'] = 'application/json; charset=utf-8';
  r.headersOut['Cache-Control'] = 'no-store';
  r.return(200, JSON.stringify({ playback: on }));
}

function safeHlsPath(uri) {
  let path = uri.replace(/^\/hls/, '');
  const q = path.indexOf('?');
  let query = '';
  if (q !== -1) {
    query = path.slice(q);
    path = path.slice(0, q);
  }
  if (/[\r\n\0]/.test(path) || /[\r\n\0]/.test(query)) return null;
  const segs = path.split('/');
  for (let i = 0; i < segs.length; i++) {
    if (segs[i] === '..' || segs[i] === '.') return null;
  }
  return path + query;
}

function playbackCheck(r) {
  if (!playbackState(r)) return fail(r, 403, 'playback-disabled');
  const rest = safeHlsPath(r.variables.request_uri || r.uri || '');
  if (rest === null) return fail(r, 400, 'invalid path');
  r.return(204, '');
}

const SESSION_COOKIE = 'rtps_session';
const SESSION_TTL = 12 * 3600;
const LOGIN_WINDOW = 10 * 60;
const LOGIN_MAX_FAILS = 5;

function parseCookies(header) {
  const out = {};
  const parts = (header || '').split(';');
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i].trim();
    const eq = p.indexOf('=');
    if (eq > 0) out[p.slice(0, eq)] = p.slice(eq + 1);
  }
  return out;
}

function readAuthConfig(r) {
  const path = r.variables.rtps_conf_file;
  let user = '';
  let pass = '';
  try {
    const text = fs.readFileSync(path, 'utf8');
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const idx = lines[i].indexOf('=');
      if (idx <= 0) continue;
      const k = lines[i].slice(0, idx).trim();
      if (k === 'DASHBOARD_USER') user = lines[i].slice(idx + 1);
      else if (k === 'DASHBOARD_PASS') pass = lines[i].slice(idx + 1);
    }
  } catch (e) {
    return { user: '', pass: '' };
  }
  return { user: user, pass: pass };
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function getSession(r) {
  const zone = zoneRead(r);
  if (!zone) return null;
  const tok = parseCookies(r.headersIn['Cookie'])[SESSION_COOKIE];
  if (!tok) return null;
  const raw = zone.get('sess:' + tok);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw);
    if (!s || typeof s.exp !== 'number' || s.exp < Math.floor(Date.now() / 1000)) {
      zone.delete('sess:' + tok);
      return null;
    }
    return { token: tok, user: s.user };
  } catch (e) {
    return null;
  }
}

function isSecureRequest(r) {
  const proto = r.headersIn['X-Forwarded-Proto'] || '';
  return proto.toLowerCase() === 'https';
}

function cookieHeader(r, value, maxAge) {
  let c = SESSION_COOKIE + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge;
  if (isSecureRequest(r)) c += '; Secure';
  return c;
}

function authEnabled(r) {
  return r.variables.rtps_auth_enabled === '1';
}

function authCheck(r) {
  if (!authEnabled(r)) return r.return(204, '');
  if (getSession(r)) return r.return(204, '');
  return r.return(401, '');
}

function sessionInfo(r) {
  r.headersOut['Content-Type'] = 'application/json; charset=utf-8';
  r.headersOut['Cache-Control'] = 'no-store';
  const s = getSession(r);
  r.return(200, JSON.stringify({ authenticated: !!s, authEnabled: authEnabled(r), user: s ? s.user : null }));
}

function login(r) {
  if (r.method !== 'POST') return fail(r, 405, 'method not allowed');
  if (!originAllowed(r)) return fail(r, 403, 'cross-origin login is not allowed');
  r.headersOut['Content-Type'] = 'application/json; charset=utf-8';
  r.headersOut['Cache-Control'] = 'no-store';
  if (!authEnabled(r)) {
    r.return(200, JSON.stringify({ ok: true, user: 'open' }));
    return;
  }
  let body = {};
  try {
    body = JSON.parse(r.requestText || '{}');
  } catch (e) {
    return fail(r, 400, 'invalid body');
  }
  const user = String(body.user || '');
  const pass = String(body.pass || '');
  const zone = zoneRead(r);
  const failZone = authZoneRead();
  const addr = String(r.remoteAddress || 'unknown').slice(0, 80);
  const failKey = 'lfail:' + failHash(addr + ':' + user.slice(0, 64));
  const now = Math.floor(Date.now() / 1000);
  if (failZone) {
    let rec = null;
    try {
      rec = JSON.parse(failZone.get(failKey) || 'null');
    } catch (e0) {
      rec = null;
    }
    if (rec && typeof rec.until === 'number' && rec.until > now) {
      r.headersOut['Retry-After'] = String(rec.until - now);
      return r.return(429, JSON.stringify({ error: 'too many attempts', retryAfter: rec.until - now }));
    }
  }
  const cfg = readAuthConfig(r);
  if (!cfg.user || !cfg.pass || !safeEqual(user, cfg.user) || !safeEqual(pass, cfg.pass)) {
    if (failZone) {
      let rec = null;
      try {
        rec = JSON.parse(failZone.get(failKey) || 'null');
      } catch (e1) {
        rec = null;
      }
      const fails = rec && typeof rec.t === 'number' && now - rec.t < LOGIN_WINDOW ? (rec.n || 0) + 1 : 1;
      const until = fails >= LOGIN_MAX_FAILS ? now + LOGIN_WINDOW : 0;
      failZone.set(failKey, JSON.stringify({ n: fails, t: now, until: until }), LOGIN_WINDOW * 1000);
      if (until) {
        r.headersOut['Retry-After'] = String(LOGIN_WINDOW);
        return r.return(429, JSON.stringify({ error: 'too many attempts', retryAfter: LOGIN_WINDOW }));
      }
    }
    r.return(401, JSON.stringify({ error: 'invalid credentials' }));
    return;
  }
  if (failZone) failZone.delete(failKey);
  if (!zone) return fail(r, 503, 'session store unavailable');
  const tok = generateKey();
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL;
  zone.set('sess:' + tok, JSON.stringify({ user: cfg.user, exp: exp }), SESSION_TTL * 1000);
  r.headersOut['Set-Cookie'] = cookieHeader(r, tok, SESSION_TTL);
  r.return(200, JSON.stringify({ ok: true, user: cfg.user }));
}

function logout(r) {
  if (r.method !== 'POST') return fail(r, 405, 'method not allowed');
  if (!originAllowed(r)) return fail(r, 403, 'cross-origin logout is not allowed');
  const zone = zoneRead(r);
  const tok = parseCookies(r.headersIn['Cookie'])[SESSION_COOKIE];
  if (zone && tok) zone.delete('sess:' + tok);
  r.headersOut['Set-Cookie'] = cookieHeader(r, '', 0);
  r.headersOut['Content-Type'] = 'application/json; charset=utf-8';
  r.headersOut['Cache-Control'] = 'no-store';
  r.return(200, JSON.stringify({ ok: true }));
}

export default { handler, recordings, recordFile, recordDelete, rotateKey, poll, publicStatus, watchStreams, telemetryDetail, publicPlayback, playbackSet, playbackCheck, authCheck, sessionInfo, login, logout };

