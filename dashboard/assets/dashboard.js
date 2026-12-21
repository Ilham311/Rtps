
(function () {
  "use strict";

  var POLL_MS = 2000;
  var SPARK_SAMPLES = 60;

  var config = null;
  var selected = null;
  var errorCount = 0;
  var hls = null;
  var hlsPath = null;
  var bitrateHistory = new Map();
  var prevTotals = null;
  var telemetry = {};
  var telemetryRange = "5m";
  var rangeSeries = {};
  var lastPaths = null;
  var lastConns = null;
  var sparkChart = null;
  var sparkEl = null;
  var activeProto = "rtmp";

  function loadTelemetryRange(name) {
    if (!name) return;
    fetch("/api/rtps/telemetry?path=" + encodeURIComponent(name) + "&range=" + telemetryRange, { cache: "no-store", credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : { points: [] }; })
      .then(function (d) {
        rangeSeries[name] = (d && d.points) || [];
        if (lastPaths) render(lastPaths, lastConns);
      })
      .catch(function () {});
  }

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

  function fmtBytes(n) {
    if (n === null || n === undefined || isNaN(n)) return "-";
    var units = ["B", "KB", "MB", "GB", "TB"];
    var v = Number(n);
    var i = 0;
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024;
      i++;
    }
    return (i === 0 ? v.toFixed(0) : v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2)) + " " + units[i];
  }

  function fmtDuration(iso) {
    if (!iso) return "-";
    var t = Date.parse(iso);
    if (isNaN(t)) return "-";
    var s = Math.max(0, Math.floor((Date.now() - t) / 1000));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    if (h > 0) return h + "h " + m + "m";
    if (m > 0) return m + "m " + sec + "s";
    return sec + "s";
  }

  function streamInfo(path) {
    var video = null;
    var audio = null;
    var tracks = path.tracks2 || [];
    for (var i = 0; i < tracks.length; i++) {
      var t = tracks[i];
      var c = t && t.codec;
      if (!c) continue;
      if (c === "H264" || c === "H265" || c === "AV1" || c === "VP9" || c === "MPEG-4 Video") {
        video = t;
      } else if (c === "MPEG-4 Audio" || c === "Opus" || c === "MPEG-1/2 Audio" || c === "AC3" || c === "FLAC") {
        audio = t;
      }
    }
    return { video: video, audio: audio };
  }

  function isLive(path) {
    return !!(path.available && path.online);
  }

  function isRendition(name) {
    if (!config || !config.profiles) return false;
    for (var i = 0; i < config.profiles.length; i++) {
      if (name.slice(-config.profiles[i].length - 1) === "_" + config.profiles[i]) return true;
    }
    return false;
  }

  function originals(paths) {
    var out = [];
    for (var i = 0; i < paths.length; i++) {
      if (!isRendition(paths[i].name)) out.push(paths[i]);
    }
    return out;
  }

  function pickSelected(paths) {
    var list = originals(paths);
    if (selected) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].name === selected) return list[i];
      }
    }
    var live = list.filter(isLive);
    return live.length ? live[0] : (list.length ? list[0] : null);
  }

  function showBanner(text, isError) {
    els.banner.hidden = false;
    els.banner.classList.toggle("banner-error", !!isError);
    els.bannerText.textContent = text;
  }

  function hideBanner() {
    els.banner.hidden = true;
  }

  function setConn(ok, text) {
    els.connPill.classList.toggle("pill-ok", ok);
    els.connText.textContent = text;
  }

  function copyButton(value) {
    var btn = el("button", "btn copy-btn", "Copy");
    btn.type = "button";
    btn.addEventListener("click", function () {
      var done = function () {
        btn.textContent = "Copied";
        btn.classList.add("copied");
        setTimeout(function () {
          btn.textContent = "Copy";
          btn.classList.remove("copied");
        }, 1400);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(value).then(done, function () {});
      } else {
        var ta = document.createElement("textarea");
        ta.value = value;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); done(); } catch (e) {}
        document.body.removeChild(ta);
      }
    });
    return btn;
  }

  function urlItem(label, value) {
    var row = el("div", "url-item");
    var left = el("div");
    left.appendChild(el("div", "url-label", label));
    left.appendChild(el("div", "url-value", value));
    row.appendChild(left);
    row.appendChild(copyButton(value));
    return row;
  }

  var hlsLoader = null;
  function loadHls() {
    if (window.Hls) return Promise.resolve(window.Hls);
    if (hlsLoader) return hlsLoader;
    hlsLoader = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "/vendor/hls.min.js";
      s.async = true;
      s.onload = function () { resolve(window.Hls || null); };
      s.onerror = function () {
        hlsLoader = null;
        reject(new Error("hls.js failed to load"));
      };
      document.head.appendChild(s);
    });
    return hlsLoader;
  }

  function stopPreview() {
    if (hls) {
      try { hls.destroy(); } catch (e) {}
      hls = null;
    }
    hlsPath = null;
    els.previewVideo.removeAttribute("src");
    els.previewVideo.load();
  }

  function playWithHls(url) {
    var video = els.previewVideo;
    if (window.MediaSource && window.MediaSource.isTypeSupported("video/mp4; codecs=\"avc1.42E01E,mp4a.40.2\"")) {
      loadHls().then(function () {
        if (hlsPath !== url || !window.Hls) return;
        hls = new window.Hls({ liveSyncDurationCount: 2, lowLatencyMode: config && config.hls_variant === "lowLatency" });
        hls.loadSource(url);
        hls.attachMedia(video);
        hls.on(window.Hls.Events.ERROR, function (_evt, data) {
          if (data && data.fatal) {
            hlsPath = null;
            stopPreview();
          }
        });
        var p = video.play();
        if (p && p.catch) p.catch(function () {});
      }).catch(function () {});
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = url;
      var p2 = video.play();
      if (p2 && p2.catch) p2.catch(function () {});
    }
  }

  function startPreview(name) {
    var url = "/preview/" + encodeURI(name) + "/index.m3u8";
    if (hlsPath === url) return;
    stopPreview();
    hlsPath = url;
    playWithHls(url);
  }

  function updatePreview(path) {
    var live = path && isLive(path);
    els.previewFrame.classList.toggle("is-live", !!live);
    els.tally.classList.toggle("tally-idle", !live);
    els.tally.textContent = live ? "On air" : "Off air";
    els.previewState.classList.toggle("state-live", !!live);
    els.previewState.classList.toggle("state-idle", !live);
    els.previewState.textContent = live ? "live" : "idle";
    els.previewName.textContent = path ? path.name : "-";
    els.previewEq.hidden = !live;
    if (live) {
      els.previewEmpty.hidden = true;
      startPreview(path.name);
    } else {
      stopPreview();
      els.previewEmpty.hidden = false;
      els.previewEmpty.firstElementChild.textContent = path
        ? "This stream is offline."
        : "Send a stream to see it live here.";
    }
  }

  function setHero(id, value) {
    var node = $(id);
    if (!node) return;
    node.textContent = value;
  }

  function updateHero(path) {
    var live = path && isLive(path);
    var info = path ? streamInfo(path) : { video: null, audio: null };
    var v = info.video;
    var a = info.audio;
    var props = v && v.codecProps ? v.codecProps : {};

    els.statStatus.textContent = live ? "Live" : "Offline";
    els.statStatus.parentElement.classList.toggle("is-live", !!live);

    var hist = path ? bitrateHistory.get(path.name) || [] : [];
    var current = hist.length ? hist[hist.length - 1] : 0;
    els.statBandwidth.textContent = fmtBitrateText(current);
    els.statViewers.textContent = path ? String(path.readerCount || 0) : "0";
    els.statResolution.textContent = props.width && props.height ? props.width + "x" + props.height : "—";
    els.statVideo.textContent = v ? v.codec : "—";
    els.statAudio.textContent = a ? a.codec + (a.codecProps && a.codecProps.sampleRate ? " " + Math.round(a.codecProps.sampleRate / 1000) + "k" : "") : "—";
    els.statAudio.title = a && a.codecProps ? (a.codecProps.sampleRate || "") + " Hz, " + (a.codecProps.channelCount || 1) + " ch" : "";
  }

  function renderStreams(paths) {
    var list = originals(paths);
    els.streamsCount.textContent = list.length + (list.length === 1 ? " stream" : " streams");
    els.streamsBody.textContent = "";
    if (!list.length) {
      var empty = el("div", "empty");
      empty.appendChild(el("h3", null, "No streams yet"));
      empty.appendChild(el("p", null, "Send your first stream with ffmpeg or OBS using the URL in Source setup."));
      els.streamsBody.appendChild(empty);
      return;
    }
    var wrap = el("div", "table-wrap");
    var table = el("table");
    var thead = el("thead");
    var hr = el("tr");
    ["Stream", "State", "Viewers", "Video", "Bitrate", "Uptime"].forEach(function (label, i) {
      hr.appendChild(el("th", i >= 2 ? "num" : null, label));
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = el("tbody");
    list.forEach(function (path) {
      var live = isLive(path);
      var info = streamInfo(path);
      var v = info.video;
      var props = v && v.codecProps ? v.codecProps : {};
      var res = props.width && props.height ? props.width + "x" + props.height : "-";
      var tr = el("tr", "clickable");
      tr.dataset.name = path.name;
      if (selected === path.name) tr.classList.add("selected");
      tr.tabIndex = 0;
      tr.setAttribute("role", "button");
      tr.setAttribute("aria-expanded", "false");

      var nameTd = el("td");
      var nameWrap = el("span", "row-name");
      nameWrap.appendChild(el("span", "mono", path.name));
      nameTd.appendChild(nameWrap);
      tr.appendChild(nameTd);

      var stTd = el("td");
      var st = el("span", "state " + (live ? "state-live" : "state-idle"));
      st.appendChild(el("span", "dot"));
      st.appendChild(document.createTextNode(live ? "live" : "idle"));
      stTd.appendChild(st);
      tr.appendChild(stTd);

      tr.appendChild(el("td", "num", String(path.readerCount || 0)));
      tr.appendChild(el("td", "num", res));
      var hist = bitrateHistory.get(path.name) || [];
      tr.appendChild(el("td", "num", live ? fmtBitrateText(hist.length ? hist[hist.length - 1] : 0) : "-"));
      tr.appendChild(el("td", "num", live ? fmtDuration(path.onlineTime) : "-"));
      tbody.appendChild(tr);

      var detail = el("tr", "detail-row");
      detail.hidden = true;
      var td = el("td");
      td.colSpan = 6;
      td.appendChild(renderStreamDetail(path, info));
      detail.appendChild(td);
      tbody.appendChild(detail);

      function toggle() {
        var open = detail.hidden;
        detail.hidden = !open;
        tr.setAttribute("aria-expanded", open ? "true" : "false");
        selectStream(path.name);
      }
      tr.addEventListener("click", toggle);
      tr.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          toggle();
        }
      });
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    els.streamsBody.appendChild(wrap);
  }

  function fmtBitrateText(bytesPerSec) {
    if (!bytesPerSec || bytesPerSec <= 0) return "0 kbps";
    var bits = bytesPerSec * 8;
    if (bits >= 1e6) return (bits / 1e6).toFixed(2) + " Mbps";
    if (bits >= 1e3) return (bits / 1e3).toFixed(0) + " kbps";
    return bits.toFixed(0) + " bps";
  }

  function renderStreamDetail(path, info) {
    var grid = el("div", "detail-grid");
    var items = [
      ["Source", path.source && path.source.type ? path.source.type : "-"],
      ["Video", info.video ? info.video.codec + (info.video.codecProps && info.video.codecProps.profile ? " " + info.video.codecProps.profile : "") : "-"],
      ["Audio", info.audio ? info.audio.codec : "-"],
      ["Bytes in", fmtBytes(path.inboundBytes || 0)],
      ["Bytes out", fmtBytes(path.outboundBytes || 0)],
      ["Readers", String(path.readerCount || 0)],
      ["Online since", path.onlineTime ? new Date(path.onlineTime).toLocaleString() : "-"],
      ["Config", path.confName || "-"]
    ];
    items.forEach(function (pair) {
      var wrap = el("div", "detail-item");
      var dl = el("dl");
      dl.style.margin = "0";
      dl.appendChild(el("dt", null, pair[0]));
      dl.appendChild(el("dd", "mono", pair[1]));
      wrap.appendChild(dl);
      grid.appendChild(wrap);
    });
    return grid;
  }

  function selectStream(name) {
    selected = name;
    els.streamsBody.querySelectorAll("tr.clickable").forEach(function (r) {
      r.classList.toggle("selected", r.dataset.name === name);
    });
  }

  function pushBitrate(name, bytes) {
    var arr = bitrateHistory.get(name);
    if (!arr) {
      arr = [];
      bitrateHistory.set(name, arr);
    }
    arr.push(bytes);
    if (arr.length > SPARK_SAMPLES) arr.shift();
  }

  function cssVar(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name);
    v = v ? v.trim() : "";
    return v || fallback;
  }

  function reducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function renderSpark(series) {
    var host = document.createElement("div");
    host.className = "spark-host";
    host.setAttribute("role", "img");
    host.setAttribute("aria-label", "Bitrate history");
    if (!window.uPlot) {
      var fb = document.createElement("div");
      fb.className = "spark-fallback";
      fb.textContent = series.length + " samples";
      host.appendChild(fb);
      return host;
    }
    var xs = [];
    var ys = [];
    for (var i = 0; i < series.length; i++) {
      xs.push(i);
      ys.push(series[i].i || 0);
    }
    if (!xs.length) {
      xs = [0];
      ys = [0];
    }
    var opts = {
      width: 320,
      height: 56,
      pxAlign: 1,
      cursor: { show: false },
      legend: { show: false },
      scales: { x: { time: false } },
      axes: [{ show: false }, { show: false }],
      series: [
        {},
        {
          stroke: cssVar("--blue-soft", "#70a8ff"),
          width: 1.5,
          fill: cssVar("--blue-12", "rgba(0,98,255,.12)")
        }
      ]
    };
    var chart = new uPlot(opts, [xs, ys], host);
    if (!reducedMotion()) {
      host.classList.add("spark-anim");
    }
    var fit = function () {
      var w = host.clientWidth || 320;
      chart.setSize({ width: w, height: 56 });
    };
    if (window.ResizeObserver) {
      new ResizeObserver(fit).observe(host);
    }
    return host;
  }

  function renderOnAir(path) {
    var body = els.onairBody;
    body.textContent = "";
    if (!path) {
      els.onairState.textContent = "idle";
      els.onairState.className = "state state-idle";
      var empty = el("div", "empty");
      empty.style.padding = "var(--space-5) 0";
      empty.appendChild(el("h3", null, "No stream selected"));
      empty.appendChild(el("p", null, "Pick a stream in the table or send a new one."));
      body.appendChild(empty);
      return;
    }
    var live = isLive(path);
    var info = streamInfo(path);
    var v = info.video;
    var a = info.audio;
    var props = v && v.codecProps ? v.codecProps : {};
    var aprops = a && a.codecProps ? a.codecProps : {};

    els.onairState.textContent = live ? "live" : "idle";
    els.onairState.className = "state " + (live ? "state-live" : "state-idle");

    body.appendChild(el("p", "onair-name mono", path.name));
    var meta = [];
    if (props.width && props.height) meta.push(props.width + "x" + props.height);
    if (v && v.codec) meta.push(v.codec);
    if (a && a.codec) meta.push(a.codec);
    body.appendChild(el("p", "onair-meta", meta.length ? meta.join(" / ") : "Waiting for codec metadata"));

    var tel = telemetry[path.name];
    var badges = el("div", "badge-row");
    var status = tel && tel.status ? tel.status : (live ? "live" : "offline");
    badges.appendChild(el("span", "badge badge-" + status, status));
    if (tel && tel.recording) badges.appendChild(el("span", "badge badge-rec", "recording"));
    if (tel && tel.restart) badges.appendChild(el("span", "badge badge-warn", "reconnected"));
    if (tel && tel.framesError > 0) badges.appendChild(el("span", "badge badge-live", tel.framesError + " dropped"));
    body.appendChild(badges);

    var hist = bitrateHistory.get(path.name) || [];
    var ranged = rangeSeries[path.name];
    var series = ranged && ranged.length ? ranged : (tel && tel.series && tel.series.length ? tel.series : hist.map(function (x) { return { i: x }; }));
    var current = series.length ? (series[series.length - 1].i || 0) : 0;

    var row = el("div", "metric-row");
    row.appendChild(el("span", "metric-label", "Incoming bitrate"));
    row.appendChild(el("span", "metric-value", fmtBitrateText(current)));
    body.appendChild(row);

    var rangeBar = el("div", "range-bar");
    ["1m", "5m", "15m"].forEach(function (rg) {
      var b = el("button", "range-btn" + (telemetryRange === rg ? " is-active" : ""), rg);
      b.type = "button";
      b.dataset.range = rg;
      b.addEventListener("click", function () {
        telemetryRange = rg;
        loadTelemetryRange(path.name);
        renderOnAir(path);
      });
      rangeBar.appendChild(b);
    });
    body.appendChild(rangeBar);
    body.appendChild(renderSpark(series));

    function metric(label, value) {
      var r = el("div", "metric-row");
      r.appendChild(el("span", "metric-label", label));
      r.appendChild(el("span", "metric-value", value));
      body.appendChild(r);
    }

    metric("Viewers", String(path.readerCount || 0));
    metric("Bytes in", fmtBytes(path.inboundBytes || 0));
    metric("Bytes out", fmtBytes(path.outboundBytes || 0));
    metric("Uptime", live ? fmtDuration(path.onlineTime) : "-");
    if (aprops.sampleRate) {
      metric("Audio", aprops.sampleRate + " Hz / " + (aprops.channelCount || 1) + " ch");
    }
  }

  function renderConns(conns) {
    els.connsCount.textContent = conns.length + (conns.length === 1 ? " active" : " active");
    els.connsBody.textContent = "";
    if (!conns.length) {
      var empty = el("div", "empty");
      empty.style.padding = "var(--space-5)";
      empty.appendChild(el("p", null, "No active connections."));
      els.connsBody.appendChild(empty);
      return;
    }
    var wrap = el("div", "table-wrap");
    var table = el("table");
    var thead = el("thead");
    var hr = el("tr");
    ["Protocol", "State", "Path", "Address", "User", "Agent"].forEach(function (label) {
      hr.appendChild(el("th", null, label));
    });
    thead.appendChild(hr);
    table.appendChild(thead);
    var tbody = el("tbody");
    conns.forEach(function (c) {
      var tr = el("tr");

      var state = c.state || (c.protocol === "HLS" ? "read" : "-");
      tr.appendChild(el("td", "mono", c.protocol || "RTMP"));
      var stTd = el("td");
      var st = el("span", "state " + (state === "publish" ? "state-live" : "state-idle"));
      st.appendChild(el("span", "dot"));
      st.appendChild(document.createTextNode(state));
      stTd.appendChild(st);
      tr.appendChild(stTd);
      tr.appendChild(el("td", "mono", c.path || "-"));
      tr.appendChild(el("td", "mono", c.remoteAddr || "-"));
      tr.appendChild(el("td", "mono", c.user || "-"));
      tr.appendChild(el("td", null, c.userAgent || "-"));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    els.connsBody.appendChild(wrap);
  }

  function renderSource() {
    var body = els.sourceBody;
    body.textContent = "";
    body.classList.remove("tab-panel");

    void body.offsetWidth;
    body.classList.add("tab-panel");
    if (!config) {
      body.appendChild(el("p", "card-note", "Loading configuration..."));
      return;
    }
    var app = config.app || "live";
    if (activeProto === "hls") {
      body.appendChild(urlItem("HLS playlist (low latency)", location.origin + "/hls/" + app + "/demo/index.m3u8"));
      body.appendChild(urlItem("HLS page", location.origin + "/watch"));
      body.appendChild(el("pre", "code-block", "ffplay -fflags nobuffer -flags low_delay \\\n  \"" + location.origin + "/hls/" + app + "/demo/index.m3u8\""));
      return;
    }
    if (activeProto === "player") {
      body.appendChild(urlItem("Watch page", location.origin + "/watch"));
      body.appendChild(urlItem("Direct player link", location.origin + "/watch?stream=" + app + "/demo"));
      var pre = el("pre", "code-block", '<iframe src="' + location.origin + '/watch?stream=' + app + '/demo" width="960" height="540" allow="autoplay; fullscreen" frameborder="0"></iframe>');
      body.appendChild(pre);
      return;
    }

    var scheme = activeProto === "rtmps" ? "rtmps" : "rtmp";
    var base = activeProto === "rtmps" ? config.rtmps_url : config.rtmp_url;
    if (!base) {
      var steps = el("ol", "steps");
      steps.appendChild(el("li", null, "Open Settings, Networking in Railway and add a TCP proxy with application port " + (config.rtmp_port || 1935) + "."));
      steps.appendChild(el("li", null, "The public " + scheme.toUpperCase() + " URL appears here once the proxy is active."));
      steps.appendChild(el("li", null, "Set PUBLIC_RTMP_URL in /data/rtps.conf to use a custom domain."));
      body.appendChild(steps);
      return;
    }
    var serverUrl = base;
    var keyExample = app + "/demo";
    if (config.stream_key_required) {
      keyExample += "?user=publisher&pass=YOUR_STREAM_KEY";
    }
    body.appendChild(urlItem("Server URL", serverUrl));
    body.appendChild(urlItem("Stream key", keyExample));
    if (config.stream_key_required) {
      var note = el("p", "card-note", "Stream key is required. Append ?user=publisher&pass=YOUR_STREAM_KEY or use the OBS Stream Key field.");
      note.style.marginTop = "var(--space-2)";
      body.appendChild(note);
    }

    var cmdKey = config.stream_key_required ? app + "/demo?user=publisher&pass=YOUR_STREAM_KEY" : keyExample;
    var cmd = "ffmpeg -re -i input.mp4 -c:v libx264 -preset veryfast -tune zerolatency -c:a aac -f flv \"" + base + "/" + cmdKey + "\"";
    body.appendChild(el("pre", "code-block", cmd));
  }

  function selectProto(proto) {
    activeProto = proto;
    ["rtmp", "rtmps", "hls", "player"].forEach(function (p) {
      var t = $("tab-" + p);
      if (t) t.setAttribute("aria-selected", p === proto ? "true" : "false");
    });
    renderSource();
  }


  function renderSettings() {
    var body = els.settingsBody;
    body.textContent = "";
    if (!config) return;
    var dl = el("dl", "kv");
    function row(k, v) {
      dl.appendChild(el("dt", null, k));
      dl.appendChild(el("dd", "mono", v));
    }
    row("App", config.app || "live");
    row("Stream key", config.stream_key_required ? "required" : "not required");
    row("Dashboard auth", config.auth_enabled ? "enabled" : "disabled");
    row("Metrics", config.metrics_enabled ? "enabled" : "disabled");
    row("Config file", config.config_editable ? "editable" : "read-only");
    body.appendChild(dl);
  }

  function updateLivePill(paths) {
    var count = originals(paths).filter(isLive).length;
    els.livePill.hidden = count === 0;
    els.liveCount.textContent = count + " live";
  }

  function updateBitrates(paths) {
    if (prevTotals && Date.now() > prevTotals.at) {
      var dt = (Date.now() - prevTotals.at) / 1000;
      paths.forEach(function (p) {
        var prev = prevTotals.byName[p.name];
        if (prev !== undefined && isLive(p)) {
          var delta = Math.max(0, (p.inboundBytes || 0) - prev);
          pushBitrate(p.name, delta / dt);
        }
      });
    }
    var byName = {};
    paths.forEach(function (p) { byName[p.name] = p.inboundBytes || 0; });
    prevTotals = { at: Date.now(), byName: byName };
  }

  function render(paths, conns) {
    lastPaths = paths;
    lastConns = conns;
    updateLivePill(paths);
    updateBitrates(paths);
    var path = pickSelected(paths);
    if (path) selected = path.name;
    updateHero(path);
    renderStreams(paths);
    renderOnAir(path);
    renderConns(conns);
    updatePreview(path);
  }

  function fetchJSON(url) {
    return fetch(url, { cache: "no-store", credentials: "same-origin" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  function poll() {

    function list(url) {
      return fetchJSON(url).then(function (d) { return (d && d.items) || []; })
        .catch(function () { return []; });
    }
    Promise.all([
      list("/api/paths/list"),
      list("/api/rtmp/conns/list"),
      list("/api/rtmps/conns/list"),
      list("/api/hls/sessions/list"),
      fetchJSON("/api/rtps/status").catch(function () { return { items: [] }; })
    ]).then(function (results) {
      var paths = results[0];
      var conns = [].concat(
        tag(results[1], "RTMP"),
        tag(results[2], "RTMPS"),
        tag(results[3], "HLS")
      );
      var tel = {};
      var items = (results[4] && results[4].items) || [];
      for (var i = 0; i < items.length; i++) {
        tel[items[i].name] = items[i];
      }
      telemetry = tel;
      errorCount = 0;
      hideBanner();
      setConn(true, "Connected");
      render(paths, conns);
    }).catch(function (err) {
      errorCount++;
      setConn(false, "Reconnecting");
      if (errorCount >= 2) {
        showBanner("Could not read the API (" + err.message + "). Showing the last snapshot.", true);
      }
    });
  }

  function tag(items, proto) {
    return (items || []).map(function (c) { c.protocol = proto; return c; });
  }

  function init() {
    els = {
      livePill: $("live-pill"),
      liveCount: $("live-count"),
      connPill: $("conn-pill"),
      connText: $("conn-text"),
      refreshBtn: $("refresh-btn"),
      banner: $("banner"),
      bannerText: $("banner-text"),
      bannerRetry: $("banner-retry"),
      statStatus: $("stat-status"),
      statBandwidth: $("stat-bandwidth"),
      statViewers: $("stat-viewers"),
      statResolution: $("stat-resolution"),
      statVideo: $("stat-video"),
      statAudio: $("stat-audio"),
      previewFrame: $("preview-frame"),
      previewVideo: $("preview-video"),
      tally: $("tally"),
      previewEmpty: $("preview-empty"),
      previewName: $("preview-name"),
      previewEq: $("preview-eq"),
      previewState: $("preview-state"),
      streamsBody: $("streams-body"),
      streamsCount: $("streams-count"),
      connsBody: $("conns-body"),
      connsCount: $("conns-count"),
      onairBody: $("onair-body"),
      onairState: $("onair-state"),
      sourceBody: $("source-body"),
      settingsBody: $("settings-body")
    };

    els.refreshBtn.addEventListener("click", poll);
    els.bannerRetry.addEventListener("click", function () {
      errorCount = 0;
      poll();
    });
    ["rtmp", "rtmps", "hls", "player"].forEach(function (p) {
      var t = $("tab-" + p);
      if (t) t.addEventListener("click", function () { selectProto(p); });
    });

    fetchJSON("/config.json").then(function (cfg) {
      config = cfg;
    }).catch(function () {
      config = null;
    }).then(function () {
      renderSource();
      renderSettings();
      startPolling();
    });
  }

  function startPolling() {
    poll();
    var timer = setInterval(function () {
      if (!document.hidden) poll();
    }, POLL_MS);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) poll();
    });
    return function stop() { clearInterval(timer); };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
