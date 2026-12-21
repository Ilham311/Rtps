// Rtps config endpoint. GET returns the config file, PUT validates and writes
// it. Only allowlisted KEY=VALUE lines are accepted; the file is replaced
// atomically and the previous version is kept as a backup.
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
  'METRICS_ENABLE',
];

const MAX_BODY = 64 * 1024;

function fail(r, code, message) {
  r.headersOut['Content-Type'] = 'text/plain; charset=utf-8';
  r.headersOut['Cache-Control'] = 'no-store';
  r.return(code, message);
}

function configPath(r) {
  return r.variables.rtps_conf_file;
}

function validateLine(line) {
  if (line === '' || line.charAt(0) === '#') return null;
  const idx = line.indexOf('=');
  if (idx <= 0) return 'line without KEY=VALUE: ' + line;
  const key = line.slice(0, idx).trim();
  const value = line.slice(idx + 1);
  if (ALLOWED.indexOf(key) === -1) return 'unknown key: ' + key;
  if (/[\r\n]/.test(value)) return 'newline in value: ' + key;
  if (key === 'STREAM_KEY' && value !== '' && !/^[A-Za-z0-9_-]{4,64}$/.test(value)) {
    return 'invalid STREAM_KEY (4-64 of A-Za-z0-9_-)';
  }
  if (key === 'HOOK_ONLINE' || key === 'HOOK_UNAVAILABLE' || key === 'HOOK_READ' || key === 'HOOK_UNREAD') {
    if (value.indexOf('"') !== -1) return 'double quotes are not allowed in ' + key;
  }
  return null;
}

function get(r) {
  const path = configPath(r);
  try {
    const data = fs.readFileSync(path, 'utf8');
    r.headersOut['Content-Type'] = 'text/plain; charset=utf-8';
    r.headersOut['Cache-Control'] = 'no-store';
    r.return(200, data);
  } catch (e) {
    fail(r, 500, 'cannot read ' + path + ': ' + e.message);
  }
}

function put(r) {
  // Basic auth credentials are re-sent by the browser, so a page on another
  // origin could PUT here. A cross-origin text/plain PUT is a CORS "simple
  // request" that needs no preflight, so refuse any request whose Origin does
  // not match this host. Same-origin PUTs either omit Origin or match it.
  const origin = r.headersIn['Origin'];
  if (origin) {
    const host = r.headersIn['Host'] || '';
    // Compare the origin's authority (scheme://authority) to this host without
    // relying on URL, which is not guaranteed in every njs build.
    const m = /^[a-z][a-z0-9+.-]*:\/\/([^/]+)\/?$/i.exec(origin);
    if (!m || m[1] !== host) {
      return fail(r, 403, 'cross-origin config writes are not allowed');
    }
  }

  const body = r.requestText || '';
  if (body.length > MAX_BODY) return fail(r, 413, 'config too large');

  const lines = body.replace(/\r/g, '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const err = validateLine(lines[i]);
    if (err) return fail(r, 400, 'invalid config: ' + err);
    out.push(lines[i]);
  }
  while (out.length && out[out.length - 1] === '') out.pop();

  const path = configPath(r);
  const tmp = path + '.tmp';
  const text = out.join('\n') + '\n';
  try {
    fs.writeFileSync(tmp, text);
    const backup = path + '.bak';
    try {
      fs.unlinkSync(backup);
    } catch (e0) {
      // no previous backup
    }
    try {
      fs.copyFileSync(path, backup);
    } catch (e1) {
      // first write, nothing to back up
    }
    fs.renameSync(tmp, path);
    r.headersOut['Cache-Control'] = 'no-store';
    r.return(200, text);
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

/* ---------- recordings browser ----------
 * Adapted from mediamtx-connect's recordings-fs: resolve a requested stream
 * name inside the recordings directory and refuse anything that escapes it,
 * then list the segment files. MediaMTX writes <dir>/<app>/<name>/<ts>.<ext>.
 */

// safeJoin returns base/segments or null when the result escapes base. A path
// name that would resolve outside the recordings root is rejected outright.
function safeJoin(base, segments) {
  var baseAbs = base.replace(/\/+$/, '');
  var rel = segments.join('/');
  // Reject any segment that is empty, '.', '..', or absolute.
  var parts = rel.split('/');
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    if (p === '' || p === '.' || p === '..' || p.indexOf('\0') !== -1) return null;
  }
  return baseAbs + '/' + parts.join('/');
}

function isRecordingSegment(name) {
  if (name.charAt(0) === '.') return false;
  var m = /\.(mp4|ts|mkv|flv)$/i.exec(name);
  return !!m;
}

function recordings(r) {
  var base = r.variables.rtps_record_dir;
  if (!base) return fail(r, 503, 'recordings directory is not configured');
  // Optional ?stream=live/name filters to one stream's directory.
  var stream = r.args.stream || '';
  var want = stream ? stream.split('/') : null;

  r.headersOut['Cache-Control'] = 'no-store';
  r.headersOut['Content-Type'] = 'application/json; charset=utf-8';

  try {
    var dirs = fs.readdirSync(base, { withFileTypes: true });
    var out = [];
    for (var i = 0; i < dirs.length; i++) {
      if (!dirs[i].isDirectory()) continue;
      var appDir = safeJoin(base, [dirs[i].name]);
      if (!appDir) continue;
      var subs = fs.readdirSync(appDir, { withFileTypes: true });
      for (var j = 0; j < subs.length; j++) {
        if (!subs[j].isDirectory()) continue;
        if (want && (dirs[i].name !== want[0] || subs[j].name !== want[1])) continue;
        var streamDir = safeJoin(base, [dirs[i].name, subs[j].name]);
        if (!streamDir) continue;
        var entries = fs.readdirSync(streamDir);
        var files = [];
        for (var k = 0; k < entries.length; k++) {
          if (!isRecordingSegment(entries[k])) continue;
          var full = safeJoin(base, [dirs[i].name, subs[j].name, entries[k]]);
          if (!full) continue;
          var st;
          try { st = fs.statSync(full); } catch (e) { continue; }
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

export default { handler, recordings };
