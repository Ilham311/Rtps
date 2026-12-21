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
  'HLS_SEGMENT_DURATION', 'HLS_SEGMENT_COUNT', 'HLS_ALWAYS_REMUX', 'HLS_ALLOW_ORIGINS',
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

export default { handler };
