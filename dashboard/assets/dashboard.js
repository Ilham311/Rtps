/* Rtps dashboard: broadcast console. Data comes from MediaMTX API through nginx. */
(function () {
  "use strict";

  var POLL_MS = 2000;
  var SPARK_SAMPLES = 60;

  var config = null;
  var selected = null;
  var lastGood = null;
  var stale = false;
  var errorCount = 0;
  var hls = null;
  var hlsPath = null;
  var bitrateHistory = new Map();
  var prevTotals = null;

  var els = {};

  function $(id) {
    return document.getElementById(id);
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

  function fmtBitrate(bytesPerSec) {
    if (!bytesPerSec || bytesPerSec <= 0) return "0 kbps";
    var bits = bytesPerSec * 8;
    if (bits >= 1e6) return (bits / 1e6).toFixed(2) + " Mbps";
    if (bits >= 1e3) return (bits / 1e3).toFixed(0) + " kbps";
    return bits.toFixed(0) + " bps";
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

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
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
    if (live.length) return live[0];
    return list.length ? list[0] : null;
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

  /* ---------- preview ---------- */

  function stopPreview() {
    if (hls) {
      try { hls.destroy(); } catch (e) {}
      hls = null;
    }
    hlsPath = null;
    els.previewVideo.removeAttribute("src");
    els.previewVideo.load();
  }

  function startPreview(name) {
    var url = "/hls/" + encodeURI(name) + "/index.m3u8";
    if (hlsPath === url) return;
    stopPreview();
    hlsPath = url;
    var video = els.previewVideo;
    if (window.Hls && window.Hls.isSupported()) {
      hls = new window.Hls({ liveSyncDurationCount: 2, lowLatencyMode: true });
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(window.Hls.Events.ERROR, function (_evt, data) {
        if (data && data.fatal) {
          hlsPath = null;
          console.warn("[preview] hls error", data.type, data.details);
          stopPreview();
        }
      });
      var p = video.play();
      if (p && p.catch) p.catch(function () {});
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = url;
      var p2 = video.play();
      if (p2 && p2.catch) p2.catch(function () {});
    }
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
        ? "Stream ini sedang offline."
        : "Belum ada stream. Publish dulu lewat URL di panel Publish.";
    }
  }

  /* ---------- streams table ---------- */

  function renderStreams(paths) {
    var list = originals(paths);
    els.streamsCount.textContent = list.length + " stream";
    els.streamsBody.textContent = "";
    if (!list.length) {
      var empty = el("div", "empty");
      empty.appendChild(el("h3", null, "Belum ada stream"));
      empty.appendChild(el("p", null, "Publish stream pertama dengan ffmpeg atau OBS ke URL di panel Publish."));
      els.streamsBody.appendChild(empty);
      return;
    }
    var wrap = el("div", "table-wrap");
    var table = el("table");
    var thead = el("thead");
    var hr = el("tr");
    ["Stream", "Status", "Viewers", "Video", "Bitrate in", "Durasi"].forEach(function (label, i) {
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
      var dot = el("span", "dot");
      st.appendChild(dot);
      st.appendChild(document.createTextNode(live ? "live" : "idle"));
      stTd.appendChild(st);
      tr.appendChild(stTd);

      tr.appendChild(el("td", "num", String(path.readerCount || 0)));
      tr.appendChild(el("td", "num", res));
      var hist = bitrateHistory.get(path.name) || [];
      tr.appendChild(el("td", "num", live ? fmtBitrate(hist.length ? hist[hist.length - 1] : 0) : "-"));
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

  function renderStreamDetail(path, info) {
    var grid = el("div", "detail-grid");
    var items = [
      ["Source", path.source && path.source.type ? path.source.type : "-"],
      ["Codec video", info.video ? info.video.codec + (info.video.codecProps && info.video.codecProps.profile ? " " + info.video.codecProps.profile : "") : "-"],
      ["Codec audio", info.audio ? info.audio.codec : "-"],
      ["Bytes in", fmtBytes(path.inboundBytes || 0)],
      ["Bytes out", fmtBytes(path.outboundBytes || 0)],
      ["Reader", String(path.readerCount || 0)],
      ["Online sejak", path.onlineTime ? new Date(path.onlineTime).toLocaleString() : "-"],
      ["Nama konfig", path.confName || "-"]
    ];
    items.forEach(function (pair) {
      var wrap = el("div", "detail-item");
      var dl = el("dl");
      dl.style.margin = "0";
      dl.appendChild(el("dt", null, pair[0]));
      var dd = el("dd", "mono", pair[1]);
      dl.appendChild(dd);
      wrap.appendChild(dl);
      grid.appendChild(wrap);
    });
    return grid;
  }

  function selectStream(name) {
    selected = name;
    var rows = els.streamsBody.querySelectorAll("tr.clickable");
    rows.forEach(function (r) {
      r.classList.toggle("selected", r.dataset.name === name);
    });
  }

  /* ---------- on air ---------- */

  function pushBitrate(name, bytes) {
    var arr = bitrateHistory.get(name);
    if (!arr) {
      arr = [];
      bitrateHistory.set(name, arr);
    }
    arr.push(bytes);
    if (arr.length > SPARK_SAMPLES) arr.shift();
  }

  function renderSpark(arr) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "spark");
    svg.setAttribute("viewBox", "0 0 300 48");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Riwayat bitrate");
    if (!arr.length) return svg;
    var max = Math.max.apply(null, arr.concat([1]));
    var step = arr.length > 1 ? 300 / (arr.length - 1) : 0;
    var pts = arr.map(function (v, i) {
      var y = 46 - (v / max) * 42;
      return (i * step).toFixed(1) + "," + y.toFixed(1);
    });
    var fill = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
    fill.setAttribute("class", "spark-fill");
    fill.setAttribute("points", "0,48 " + pts.join(" ") + " " + ((arr.length - 1) * step).toFixed(1) + ",48");
    svg.appendChild(fill);
    var line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    line.setAttribute("class", "spark-line");
    line.setAttribute("points", pts.join(" "));
    svg.appendChild(line);
    return svg;
  }

  function renderOnAir(path) {
    var body = els.onairBody;
    body.textContent = "";
    if (!path) {
      els.onairState.textContent = "idle";
      els.onairState.className = "state state-idle";
      var empty = el("div", "empty");
      empty.style.padding = "0";
      empty.appendChild(el("h3", null, "Tidak ada stream dipilih"));
      empty.appendChild(el("p", null, "Pilih stream di tabel atau publish stream baru."));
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
    body.appendChild(el("p", "onair-meta", meta.length ? meta.join(" / ") : "Menunggu metadata codec"));

    var hist = bitrateHistory.get(path.name) || [];
    var current = hist.length ? hist[hist.length - 1] : 0;

    function metric(label, value) {
      var row = el("div", "metric-row");
      row.appendChild(el("span", "metric-label", label));
      row.appendChild(el("span", "metric-value", value));
      body.appendChild(row);
    }

    metric("Bitrate masuk", fmtBitrate(current));
    body.appendChild(renderSpark(hist));
    metric("Viewers", String(path.readerCount || 0));
    metric("Total masuk", fmtBytes(path.inboundBytes || 0));
    metric("Total keluar", fmtBytes(path.outboundBytes || 0));
    metric("Online", live ? fmtDuration(path.onlineTime) : "-");
    if (aprops.sampleRate) {
      metric("Audio", aprops.sampleRate + " Hz" + (aprops.channelCount ? " / " + aprops.channelCount + " ch" : ""));
    }
  }

  /* ---------- connections ---------- */

  function renderConns(conns) {
    els.connsCount.textContent = conns.length + " koneksi";
    els.connsBody.textContent = "";
    if (!conns.length) {
      var empty = el("div", "empty");
      empty.style.padding = "var(--space-5)";
      empty.appendChild(el("p", null, "Belum ada koneksi RTMP aktif."));
      els.connsBody.appendChild(empty);
      return;
    }
    var wrap = el("div", "table-wrap");
    var table = el("table");
    var thead = el("thead");
    var hr = el("tr");
    ["State", "Path", "Alamat", "User", "Agent"].forEach(function (label) {
      hr.appendChild(el("th", null, label));
    });
    thead.appendChild(hr);
    table.appendChild(thead);
    var tbody = el("tbody");
    conns.forEach(function (c) {
      var tr = el("tr");
      var stTd = el("td");
      var st = el("span", "state " + (c.state === "publish" ? "state-live" : "state-idle"));
      st.appendChild(el("span", "dot"));
      st.appendChild(document.createTextNode(c.state || "-"));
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

  /* ---------- publish / server panels ---------- */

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

  function renderPublish() {
    var body = els.publishBody;
    body.textContent = "";
    if (!config) return;
    var app = config.app || "live";
    var host = config.rtmp_url;
    if (!host) {
      var steps = el("ol", "steps");
      steps.appendChild(el("li", null, "Buka Settings > Networking di Railway, lalu tambahkan TCP Proxy dengan application port " + (config.rtmp_port || 1935) + "."));
      steps.appendChild(el("li", null, "Setelah proxy aktif, URL publish muncul di sini otomatis."));
      steps.appendChild(el("li", null, "Atau isi PUBLIC_RTMP_URL di /data/rtps.conf untuk custom domain."));
      body.appendChild(steps);
    } else {
      var base = host + "/" + app + "/";
      body.appendChild(urlItem("URL publish RTMP", base + "nama-stream"));
      if (config.rtmps_enabled && config.rtmps_url) {
        body.appendChild(urlItem("URL publish RTMPS", config.rtmps_url + "/" + app + "/nama-stream"));
      }
      if (config.stream_key_required) {
        var note = el("p", "card-note", "Stream key wajib. Tambahkan ?user=publisher&pass=<STREAM_KEY> ke URL atau isi field Stream Key di OBS.");
        note.style.marginTop = "var(--space-3)";
        body.appendChild(note);
      }
      var cmd = "ffmpeg -re -i input.mp4 -c:v libx264 -preset veryfast -tune zerolatency -c:a aac -f flv \"" + base + "demo\"";
      if (config.stream_key_required) {
        cmd += "?user=publisher&pass=<STREAM_KEY>";
      }
      var pre = el("pre", "code-block", cmd);
      pre.style.marginTop = "var(--space-3)";
      body.appendChild(pre);
      var watch = el("p", "card-note");
      watch.style.marginTop = "var(--space-3)";
      watch.appendChild(document.createTextNode("Tonton di "));
      var link = el("a", null, location.origin + "/watch");
      link.href = "/watch";
      watch.appendChild(link);
      body.appendChild(watch);
    }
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
    row("HLS", config.hls_variant || "-");
    row("RTMPS", config.rtmps_enabled ? "aktif" : "nonaktif");
    row("Transcode", config.transcode_enabled ? (config.profiles || []).join(", ") : "nonaktif");
    row("Auth dashboard", config.auth_enabled ? "aktif" : "nonaktif");
    row("Stream key", config.stream_key_required ? "wajib" : "tidak");
    body.appendChild(dl);
  }

  /* ---------- polling ---------- */

  function updateLivePill(paths) {
    var count = originals(paths).filter(isLive).length;
    els.livePill.hidden = count === 0;
    els.liveCount.textContent = count + " live";
  }

  function updateBitrates(paths) {
    var totalIn = 0;
    var totalOut = 0;
    paths.forEach(function (p) {
      totalIn += p.inboundBytes || 0;
      totalOut += p.outboundBytes || 0;
    });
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
    prevTotals = { at: Date.now(), byName: byName, totalIn: totalIn, totalOut: totalOut };
  }

  function render(paths, conns) {
    updateLivePill(paths);
    updateBitrates(paths);
    var path = pickSelected(paths);
    if (path) selected = path.name;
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
    var pathsP = fetchJSON("/api/paths/list");
    var connsP = fetchJSON("/api/rtmp/conns/list");
    Promise.all([pathsP, connsP]).then(function (results) {
      var paths = (results[0] && results[0].items) || [];
      var conns = (results[1] && results[1].items) || [];
      lastGood = { paths: paths, conns: conns };
      errorCount = 0;
      stale = false;
      hideBanner();
      setConn(true, "Terhubung");
      els.loading.hidden = true;
      els.app.hidden = false;
      render(paths, conns);
    }).catch(function (err) {
      errorCount++;
      if (lastGood) {
        stale = true;
        setConn(false, "Data lama");
        showBanner("Gagal membaca API (" + err.message + "). Menampilkan data terakhir.", true);
      } else {
        setConn(false, "Terputus");
        if (errorCount >= 2) {
          els.loading.hidden = true;
          els.app.hidden = true;
          showBanner("Gagal membaca API (" + err.message + "). Periksa service lalu coba lagi.", true);
        }
      }
    });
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
      loading: $("loading"),
      app: $("app"),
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
      publishBody: $("publish-body"),
      settingsBody: $("settings-body")
    };

    els.refreshBtn.addEventListener("click", function () {
      poll();
    });
    els.bannerRetry.addEventListener("click", function () {
      errorCount = 0;
      poll();
    });

    fetchJSON("/config.json").then(function (cfg) {
      config = cfg;
      renderPublish();
      renderSettings();
    }).catch(function () {
      config = null;
      renderPublish();
      renderSettings();
    });

    poll();
    setInterval(poll, POLL_MS);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
