/* Rtps config editor. Reads and writes MediaMTX settings through the API,
   and the config file through the generated /api/rtps/config proxy. */
(function () {
  "use strict";

  var LABELS = {
    APP: { group: "general", label: "App", hint: "Path prefix for publishing, for example live/demo." },
    RTMP_PORT: { group: "general", label: "Public RTMP port", hint: "Empty follows RAILWAY_TCP_APPLICATION_PORT, then 1935." },
    HLS_VARIANT: { group: "general", label: "HLS variant", type: "select", options: ["lowLatency", "fmp4", "mpegts"] },
    PUBLIC_RTMP_URL: { group: "general", label: "Public RTMP URL", hint: "Optional override, for example rtmp://stream.example.com:1935" },
    STREAM_KEY: { group: "security", label: "Stream key", secret: true, hint: "Blank disables publish authentication." },
    DASHBOARD_USER: { group: "security", label: "Dashboard user", hint: "With the password, enables basic auth." },
    DASHBOARD_PASS: { group: "security", label: "Dashboard password", secret: true },
    RTMPS_ENABLE: { group: "security", type: "toggle", label: "RTMPS" },
    RTMPS_CERT_DAYS: { group: "security", label: "Certificate days" },
    TRANSCODE_ENABLE: { group: "transcode", type: "toggle", label: "Adaptive bitrate" },
    TRANSCODE_PROFILES: { group: "transcode", label: "Renditions", hint: "name:width:height:kbps, comma separated." },
    TRANSCODE_PRESET: { group: "transcode", type: "select", options: ["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow", "slower", "veryslow"] },
    TRANSCODE_TUNE: { group: "transcode", type: "select", options: ["zerolatency", "film", "animation", "grain", "stillimage", "fastdecode", "none"] },
    TRANSCODE_AUDIO_KBPS: { group: "transcode", label: "Audio kbps" },
    TRANSCODE_GOP: { group: "transcode", label: "GOP size", hint: "Keyframe interval in frames." },
    RECORD_ENABLE: { group: "recording", type: "toggle", label: "Recording" },
    RECORD_FORMAT: { group: "recording", type: "select", options: ["fmp4", "mpegts"] },
    RECORD_SEGMENT: { group: "recording", label: "Segment duration" },
    RECORD_DELETE_AFTER: { group: "recording", label: "Delete after", hint: "0s keeps files forever." },
    RECORD_PATH: { group: "recording", label: "Record path" },
    HLS_SEGMENT_DURATION: { group: "advanced", label: "HLS segment duration" },
    HLS_SEGMENT_COUNT: { group: "advanced", label: "HLS segment count" },
    HLS_PART_DURATION: { group: "advanced", label: "HLS part duration", hint: "LL-HLS minimum part size, for example 200ms. Lower means lower latency." },
    HLS_SEGMENT_MAX_SIZE: { group: "advanced", label: "HLS segment max size", hint: "RAM guard per segment, for example 50M." },
    HLS_DIRECTORY: { group: "advanced", label: "HLS directory", hint: "Blank keeps segments in RAM. Absolute path moves them to disk." },
    HLS_ALWAYS_REMUX: { group: "advanced", type: "toggle", label: "Always remux HLS" },
    HLS_ALLOW_ORIGINS: { group: "advanced", label: "HLS allowed origins" },
    PATH_MAX_READERS: { group: "advanced", label: "Max readers" },
    READ_TIMEOUT: { group: "advanced", label: "Read timeout" },
    WRITE_QUEUE_SIZE: { group: "advanced", label: "Write queue size" },
    METRICS_ENABLE: { group: "advanced", type: "toggle", label: "Metrics endpoint" },
    HOOK_ONLINE: { group: "advanced", label: "Hook: online", hint: "Command run when a stream becomes available." },
    HOOK_UNAVAILABLE: { group: "advanced", label: "Hook: offline" },
    HOOK_READ: { group: "advanced", label: "Hook: read" },
    HOOK_UNREAD: { group: "advanced", label: "Hook: unread" }
  };

  var RESTART_KEYS = {
    RTMP_PORT: 1, RTMPS_ENABLE: 1, RTMPS_CERT_DAYS: 1, RECORD_ENABLE: 1, RECORD_FORMAT: 1,
    RECORD_SEGMENT: 1, RECORD_DELETE_AFTER: 1, RECORD_PATH: 1, HLS_VARIANT: 1, HLS_SEGMENT_DURATION: 1,
    HLS_SEGMENT_COUNT: 1, HLS_PART_DURATION: 1, HLS_SEGMENT_MAX_SIZE: 1, HLS_DIRECTORY: 1,
    HLS_ALWAYS_REMUX: 1, HLS_ALLOW_ORIGINS: 1, READ_TIMEOUT: 1, WRITE_QUEUE_SIZE: 1,
    DASHBOARD_USER: 1, DASHBOARD_PASS: 1, STREAM_KEY: 1, APP: 1, METRICS_ENABLE: 1
  };

  var config = null;
  var values = {};
  var original = {};
  var fileLines = [];
  var meta = {};
  var activeGroup = "general";
  var els = {};

  function $(id) {
    return document.getElementById(id);
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function setStatus(node, text, kind) {
    node.textContent = text || "";
    node.className = "card-note" + (kind ? " state-" + kind : "");
  }

  function parseFile(text) {
    var out = [];
    text.split(/\r?\n/).forEach(function (line) {
      var m = /^([A-Za-z][A-Za-z0-9_]*)=(.*)$/.exec(line);
      if (m) {
        var val = m[2].replace(/^"(.*)"$/, "$1");
        out.push({ key: m[1], value: val, raw: line });
      } else {
        out.push({ raw: line });
      }
    });
    return out;
  }

  function buildValues() {
    values = {};
    fileLines.forEach(function (l) {
      if (l.key && LABELS[l.key]) values[l.key] = l.value;
    });
    // Defaults for keys the file may not mention yet.
    Object.keys(LABELS).forEach(function (k) {
      if (values[k] === undefined) values[k] = "";
    });
    original = JSON.parse(JSON.stringify(values));
  }

  function isDirty() {
    return Object.keys(values).some(function (k) { return values[k] !== original[k]; });
  }

  function syncDirty() {
    var dirty = isDirty();
    els.dirty.hidden = !dirty;
    els.save.disabled = !dirty || !meta.editable;
  }

  function field(key) {
    var spec = LABELS[key] || { group: "advanced", label: key };
    var wrap = el("div", "field");
    wrap.dataset.key = key;
    var id = "f-" + key;
    wrap.appendChild(el("label", null, spec.label)).htmlFor = id;

    var input;
    if (spec.type === "select") {
      input = el("select");
      spec.options.forEach(function (opt) {
        var o = el("option", null, opt);
        o.value = opt;
        input.appendChild(o);
      });
      input.value = values[key] || spec.options[0];
    } else if (spec.type === "toggle") {
      var row = el("div");
      row.style.display = "flex";
      row.style.gap = "8px";
      row.style.alignItems = "center";
      input = el("select");
      ["0", "1"].forEach(function (v) {
        var o = el("option", null, v === "1" ? "On" : "Off");
        o.value = v;
        input.appendChild(o);
      });
      input.value = values[key] === "1" || values[key] === "true" ? "1" : "0";
      row.appendChild(input);
      wrap.appendChild(row);
    } else {
      input = el("input");
      input.type = spec.secret ? "password" : "text";
      input.value = values[key] || "";
      if (spec.secret) input.autocomplete = "new-password";
    }
    input.id = id;
    if (!spec.type || spec.type === "text") wrap.appendChild(input);
    if (spec.hint) wrap.appendChild(el("span", "hint", spec.hint));
    if (RESTART_KEYS[key]) {
      var tag = el("span", "hint state-idle", "Needs restart");
      wrap.appendChild(tag);
    }

    input.addEventListener("input", function () {
      values[key] = input.value;
      syncDirty();
    });
    input.addEventListener("change", function () {
      values[key] = input.value;
      syncDirty();
    });
    return wrap;
  }

  function renderGroups() {
    var box = els.groups;
    box.textContent = "";
    box.classList.remove("tab-panel");
    void box.offsetWidth;
    box.classList.add("tab-panel");
    var grid = el("div", "form-grid");
    Object.keys(LABELS).forEach(function (key) {
      if (LABELS[key].group !== activeGroup) return;
      grid.appendChild(field(key));
    });
    if (!grid.children.length) {
      box.appendChild(el("div", "notice", "No settings in this section."));
      return;
    }
    box.appendChild(grid);
  }

  function selectGroup(group) {
    activeGroup = group;
    els.tabs.querySelectorAll(".tab").forEach(function (t) {
      t.setAttribute("aria-selected", t.dataset.group === group ? "true" : "false");
    });
    renderGroups();
  }

  /* ---------- writes ---------- */

  function writeFile(nextLines) {
    return fetch("/api/rtps/config", {
      method: "PUT",
      headers: { "Content-Type": "text/plain" },
      body: nextLines.join("\n") + "\n",
      credentials: "same-origin"
    }).then(function (res) {
      if (!res.ok) {
        // The handler returns a plain-text reason on 4xx/5xx (for example
        // "invalid config: unknown key: FOO"). Show it, not just the code.
        return res.text().then(function (body) {
          var reason = (body || "").trim();
          throw new Error(reason ? reason : "HTTP " + res.status);
        });
      }
      return res.text();
    });
  }

  function mergedLines() {
    var seen = {};
    var out = [];
    fileLines.forEach(function (l) {
      if (l.key && LABELS[l.key]) {
        seen[l.key] = 1;
        out.push(l.key + "=" + values[l.key]);
      } else {
        out.push(l.raw);
      }
    });
    Object.keys(LABELS).forEach(function (key) {
      if (!seen[key] && values[key] !== "") {
        out.push(key + "=" + values[key]);
      }
    });
    return out;
  }

  function save() {
    if (!isDirty()) return;
    els.save.disabled = true;
    setStatus(els.status, "Saving...");
    // Decide which restart-owned keys changed before buildValues() resets
    // original to the new values, otherwise the comparison is always false.
    var restart = Object.keys(values).some(function (k) {
      return RESTART_KEYS[k] && values[k] !== original[k];
    });
    writeFile(mergedLines()).then(function (text) {
      fileLines = parseFile(text);
      buildValues();
      renderRaw();
      renderGroups();
      syncDirty();
      setStatus(els.status, restart ? "Saved. Restart the service to apply listener and security changes." : "Saved.", "ok");
    }).catch(function (err) {
      els.save.disabled = false;
      setStatus(els.status, "Save failed: " + err.message, "live");
    });
  }

  /* ---------- raw file ---------- */

  function renderRaw() {
    els.raw.value = fileLines.map(function (l) {
      return l.key ? l.key + "=" + l.value : l.raw;
    }).join("\n");
  }

  function saveRaw() {
    var lines = els.raw.value.replace(/\r/g, "").split("\n");
    els.rawSave.disabled = true;
    setStatus(els.rawStatus, "Saving...");
    writeFile(lines).then(function (text) {
      fileLines = parseFile(text);
      buildValues();
      renderGroups();
      syncDirty();
      setStatus(els.rawStatus, "Saved.", "ok");
    }).catch(function (err) {
      setStatus(els.rawStatus, "Save failed: " + err.message, "live");
    }).then(function () {
      els.rawSave.disabled = !meta.editable;
    });
  }

  /* ---------- runtime panel ---------- */

  function renderRuntime(paths) {
    var list = els.runtimeKv;
    list.textContent = "";
    function row(k, v) {
      list.appendChild(el("dt", null, k));
      list.appendChild(el("dd", "mono", v));
    }
    row("Paths", String(paths.length));
    row("Online", String(paths.filter(function (p) { return p.online; }).length));
    row("Readers", String(paths.reduce(function (n, p) { return n + (p.readerCount || 0); }, 0)));
    row("HLS", config && config.hls_variant ? config.hls_variant : "-");
    row("RTMPS", config && config.rtmps_enabled ? "on" : "off");
    row("Auth", config && config.auth_enabled ? "on" : "off");
  }

  function loadRuntime() {
    fetch("/api/streams", { cache: "no-store", credentials: "same-origin" })
      .then(function (res) { return res.ok ? res.json() : Promise.reject(new Error("HTTP " + res.status)); })
      .then(function (data) {
        els.connPill.classList.add("pill-ok");
        els.connText.textContent = "Connected";
        renderRuntime((data && data.items) || []);
        els.banner.hidden = true;
      })
      .catch(function (err) {
        els.connText.textContent = "Reconnecting";
        els.banner.hidden = false;
        els.bannerText.textContent = "Could not read the API (" + err.message + ").";
      });
  }

  function init() {
    els = {
      connPill: $("conn-pill"),
      connText: $("conn-text"),
      banner: $("banner"),
      bannerText: $("banner-text"),
      bannerRetry: $("banner-retry"),
      tabs: $("form-tabs"),
      groups: $("form-groups"),
      form: $("config-form"),
      formLoading: $("form-loading"),
      formStatus: $("form-status"),
      status: $("form-status"),
      save: $("save-btn"),
      dirty: $("dirty-flag"),
      raw: $("raw-text"),
      rawSave: $("raw-save"),
      rawStatus: $("raw-status"),
      rawReadonly: $("raw-readonly"),
      runtimeKv: $("runtime-kv")
    };

    els.tabs.querySelectorAll(".tab").forEach(function (t) {
      t.addEventListener("click", function () { selectGroup(t.dataset.group); });
    });
    els.form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      save();
    });
    els.rawSave.addEventListener("click", saveRaw);
    els.bannerRetry.addEventListener("click", function () { location.reload(); });

    Promise.all([
      fetch("/api/rtps/config", { cache: "no-store", credentials: "same-origin" }).then(function (r) {
        if (!r.ok) throw new Error("config file HTTP " + r.status);
        return r.text();
      }),
      fetch("/config.json", { cache: "no-store", credentials: "same-origin" }).then(function (r) {
        return r.ok ? r.json() : null;
      }).catch(function () { return null; })
    ]).then(function (result) {
      fileLines = parseFile(result[0]);
      config = result[1];
      meta.editable = !!(config && config.config_editable);
      buildValues();
      els.formLoading.hidden = true;
      renderGroups();
      renderRaw();
      syncDirty();

      if (meta.editable) {
        els.raw.disabled = false;
        els.rawSave.disabled = false;
      } else {
        els.rawReadonly.hidden = false;
        els.raw.disabled = true;
        els.rawSave.disabled = true;
        els.save.disabled = true;
        setStatus(els.status, "Read-only deployment.", "idle");
      }
      if (config && config.config_path) {
        var label = document.querySelector("#raw-field label");
        if (label) label.textContent = config.config_path;
      }
      loadRuntime();
      setInterval(function () {
        if (!document.hidden) loadRuntime();
      }, 5000);
    }).catch(function (err) {
      els.formLoading.hidden = true;
      setStatus(els.status, "Could not load config: " + err.message, "live");
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
