(function () {
  "use strict";

  var POLL_MS = 2000;
  var SPARK_SAMPLES = 60;
  var UI = window.RtpsUI;
  var $ = UI.$;
  var el = UI.el;

  var config = null;
  var selected = null;
  var errorCount = 0;
  var hls = null;
  var hlsPath = null;
  var hlsLoader = null;
  var bitrateHistory = new Map();
  var viewerHistory = new Map();
  var prevTotals = null;
  var telemetry = {};
  var telemetryRange = "5m";
  var rangeSeries = {};
  var rangeFetched = {};
  var rangeLoading = {};
  var lastPaths = null;
  var lastConns = null;
  var activeProto = "rtmp";
  var streamQuery = "";
  var streamFilter = "all";
  var streamSort = "name";
  var signalMetric = "bitrate";
  var chart = null;
  var chartResize = null;
  var chartSeriesKey = "";
  var uplotPromise = null;
  var streamsKey = null;
  var streamRows = {};
  var expandedStreams = {};
  var connsKey = null;
  var onairPath = null;
  var onairRefs = null;
  var events = [];
  var prevPathState = {};
  var activityInitialized = false;
  var polling = false;
  var els = {};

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

  function fmtBitrateText(bytesPerSec) {
    if (!bytesPerSec || bytesPerSec <= 0) return "0 kbps";
    var bits = bytesPerSec * 8;
    if (bits >= 1e6) return (bits / 1e6).toFixed(2) + " Mbps";
    if (bits >= 1e3) return (bits / 1e3).toFixed(0) + " kbps";
    return bits.toFixed(0) + " bps";
  }

  function streamInfo(path) {
    var video = null;
    var audio = null;
    var tracks = path.tracks2 || [];
    for (var i = 0; i < tracks.length; i++) {
      var t = tracks[i];
      var c = t && t.codec;
      if (!c) continue;
      if (c === "H264" || c === "H265" || c === "AV1" || c === "VP9" || c === "MPEG-4 Video") video = t;
      else if (c === "MPEG-4 Audio" || c === "Opus" || c === "MPEG-1/2 Audio" || c === "AC3" || c === "FLAC") audio = t;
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
    var btn = el("button", "btn copy-btn", "Salin");
    btn.type = "button";
    btn.addEventListener("click", function () {
      UI.copyText(value).then(function () {
        btn.textContent = "Tersalin";
        btn.classList.add("copied");
        setTimeout(function () {
          btn.textContent = "Salin";
          btn.classList.remove("copied");
        }, 1400);
      }).catch(function () {
        UI.toast("Tidak dapat menyalin", "error");
      });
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

  function cssVar(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name);
    v = v ? v.trim() : "";
    return v || fallback;
  }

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
        var instance = new window.Hls({
          liveSyncDurationCount: 2,
          lowLatencyMode: config && config.hls_variant === "lowLatency",
          maxLiveSyncPlaybackRate: 1
        });
        hls = instance;
        instance.loadSource(url);
        instance.attachMedia(video);
        instance.on(window.Hls.Events.ERROR, function (_evt, data) {
          if (data && data.fatal) {
            if (hls === instance) stopPreview();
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
      if (hls || hlsPath) stopPreview();
      els.previewEmpty.hidden = false;
      els.previewEmpty.firstElementChild.textContent = path
        ? "Stream ini sedang offline."
        : "Kirim stream untuk melihatnya di sini.";
    }
  }

  function updateHero(path) {
    var live = path && isLive(path);
    var info = path ? streamInfo(path) : { video: null, audio: null };
    var v = info.video;
    var a = info.audio;
    var props = v && v.codecProps ? v.codecProps : {};
    var hist = path ? bitrateHistory.get(path.name) || [] : [];
    var current = hist.length ? hist[hist.length - 1] : 0;

    els.statStatus.textContent = live ? "Live" : "Offline";
    els.statStatus.parentElement.classList.toggle("is-live", !!live);
    els.statBandwidth.textContent = fmtBitrateText(current);
    els.statViewers.textContent = path ? String(path.readerCount || 0) : "0";
    els.statResolution.textContent = props.width && props.height ? props.width + "x" + props.height : "—";
    els.statVideo.textContent = v ? v.codec : "—";
    els.statAudio.textContent = a ? a.codec + (a.codecProps && a.codecProps.sampleRate ? " " + Math.round(a.codecProps.sampleRate / 1000) + "k" : "") : "—";
    els.statAudio.title = a && a.codecProps ? (a.codecProps.sampleRate || "") + " Hz, " + (a.codecProps.channelCount || 1) + " ch" : "";
  }

  var STATUS_DESC = {
    live: "Stream online dan siap dibaca",
    idle: "Stream tidak mengirim",
    offline: "Stream offline",
    waiting: "Menunggu data pertama",
    stalled: "Bitrate nol atau stream tersendat",
    unknown: "Status belum diketahui"
  };

  function streamStatus(path) {
    var t = telemetry[path.name] || {};
    return t.status || (isLive(path) ? "live" : "offline");
  }

  function streamMatches(path) {
    var live = isLive(path);
    var t = telemetry[path.name] || {};
    var recording = !!(t.recording || path.recording);
    var status = streamStatus(path);
    if (streamFilter === "live" && !live) return false;
    if (streamFilter === "offline" && live) return false;
    if (streamFilter === "recording" && !recording) return false;
    if (streamFilter === "stalled" && status !== "stalled") return false;
    if (streamQuery && path.name.toLowerCase().indexOf(streamQuery) === -1) return false;
    return true;
  }

  function sortStreams(list) {
    return list.slice().sort(function (a, b) {
      if (streamSort === "viewers") return (b.readerCount || 0) - (a.readerCount || 0);
      if (streamSort === "bitrate") {
        var ha = bitrateHistory.get(a.name) || [];
        var hb = bitrateHistory.get(b.name) || [];
        return (hb[hb.length - 1] || 0) - (ha[ha.length - 1] || 0);
      }
      if (streamSort === "uptime") {
        var ta = a.onlineTime ? Date.parse(a.onlineTime) : Infinity;
        var tb = b.onlineTime ? Date.parse(b.onlineTime) : Infinity;
        return ta - tb;
      }
      return a.name.localeCompare(b.name);
    });
  }

  function openSourceTab() {
    selectProto("rtmp");
    var card = $("source-title");
    if (card && card.scrollIntoView) card.scrollIntoView({ block: "center" });
    var tab = $("tab-rtmp");
    if (tab) tab.focus();
  }

  function resetStreamFilters() {
    streamQuery = "";
    streamFilter = "all";
    streamSort = "name";
    if (els.streamsSearch) els.streamsSearch.value = "";
    if (els.streamsSort) els.streamsSort.value = "name";
    if (els.streamFilters) {
      els.streamFilters.querySelectorAll("button[data-filter]").forEach(function (b) {
        b.setAttribute("aria-pressed", b.dataset.filter === "all" ? "true" : "false");
      });
    }
    if (lastPaths) renderStreams(lastPaths);
  }

  function buildStreamRow(path) {
    var tr = el("tr", "clickable");
    tr.dataset.name = path.name;

    var detailId = "detail-" + path.name.replace(/[^A-Za-z0-9_-]/g, "_");
    var nameTd = el("td");
    var btn = el("button", "row-disclosure");
    btn.type = "button";
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", detailId);
    btn.appendChild(UI.icon("chevron-right"));
    btn.appendChild(el("span", "mono", path.name));
    nameTd.appendChild(btn);
    tr.appendChild(nameTd);

    var stTd = el("td");
    var stateSpan = el("span", "state");
    var stateDot = el("span", "dot");
    var stateText = document.createTextNode("");
    stateSpan.appendChild(stateDot);
    stateSpan.appendChild(stateText);
    stTd.appendChild(stateSpan);
    tr.appendChild(stTd);

    var readersTd = el("td", "num");
    var resTd = el("td", "num");
    var bitrateTd = el("td", "num");
    var uptimeTd = el("td", "num");
    tr.appendChild(readersTd);
    tr.appendChild(resTd);
    tr.appendChild(bitrateTd);
    tr.appendChild(uptimeTd);

    var detail = el("tr", "detail-row");
    detail.id = detailId;
    detail.hidden = true;
    var detailTd = el("td");
    detailTd.colSpan = 6;
    detail.appendChild(detailTd);

    var refs = {
      tr: tr,
      detail: detail,
      detailTd: detailTd,
      disclosure: btn,
      stateSpan: stateSpan,
      stateText: stateText,
      readers: readersTd,
      resolution: resTd,
      bitrate: bitrateTd,
      uptime: uptimeTd
    };

    function toggle() {
      expandedStreams[path.name] = !expandedStreams[path.name];
      selectStream(path.name);
      if (lastPaths) renderStreams(lastPaths);
    }
    btn.addEventListener("click", function (ev) {
      ev.stopPropagation();
      toggle();
    });
    tr.addEventListener("click", function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest("button, a, input, select")) return;
      toggle();
    });
    return refs;
  }

  function renderStreams(paths) {
    var all = originals(paths);
    var list = sortStreams(all.filter(streamMatches));
    var filtered = !!(streamQuery || streamFilter !== "all");
    els.streamsCount.textContent = filtered
      ? list.length + " dari " + all.length + " stream"
      : all.length + " stream";
    var key = list.map(function (p) { return p.name; }).join("\n");
    if (key !== streamsKey) {
      streamsKey = key;
      streamRows = {};
      els.streamsBody.textContent = "";
      if (!list.length) {
        if (!all.length) {
          els.streamsBody.appendChild(UI.emptyState({
            icon: "radio-tower",
            title: "Belum ada stream",
            description: "Kirim stream pertama dengan ffmpeg atau OBS memakai URL di Setup sumber.",
            actionLabel: "Buka setup sumber",
            onAction: openSourceTab
          }));
        } else {
          els.streamsBody.appendChild(UI.emptyState({
            icon: "search",
            title: "Tidak ada stream yang cocok",
            description: "Tidak ada hasil untuk pencarian atau filter ini.",
            actionLabel: "Reset filter",
            onAction: resetStreamFilters
          }));
        }
        els.streamsBody.setAttribute("aria-busy", "false");
        return;
      }
      var wrap = el("div", "table-wrap table-scroll");
      var table = el("table");
      var thead = el("thead");
      var hr = el("tr");
      ["Stream", "State", "Penonton", "Video", "Bitrate", "Uptime"].forEach(function (label, i) {
        var th = el("th", i >= 2 ? "num" : null, label);
        th.scope = "col";
        hr.appendChild(th);
      });
      thead.appendChild(hr);
      table.appendChild(thead);
      var tbody = el("tbody");
      list.forEach(function (path) {
        var refs = buildStreamRow(path);
        streamRows[path.name] = refs;
        tbody.appendChild(refs.tr);
        tbody.appendChild(refs.detail);
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
      els.streamsBody.appendChild(wrap);
    }
    if (!list.length) return;
    list.forEach(function (path) {
      var refs = streamRows[path.name];
      if (!refs) return;
      var live = isLive(path);
      var status = streamStatus(path);
      var info = streamInfo(path);
      var v = info.video;
      var props = v && v.codecProps ? v.codecProps : {};
      refs.tr.classList.toggle("selected", selected === path.name);
      var cls = live ? (status === "stalled" || status === "waiting" ? "state-warn" : "state-live") : "state-idle";
      refs.stateSpan.className = "state " + cls;
      refs.stateSpan.setAttribute("data-tooltip", STATUS_DESC[status] || STATUS_DESC.unknown);
      refs.stateText.nodeValue = status;
      refs.readers.textContent = String(path.readerCount || 0);
      refs.resolution.textContent = props.width && props.height ? props.width + "x" + props.height : "-";
      var hist = bitrateHistory.get(path.name) || [];
      refs.bitrate.textContent = live ? fmtBitrateText(hist.length ? hist[hist.length - 1] : 0) : "-";
      refs.uptime.textContent = live ? fmtDuration(path.onlineTime) : "-";
      var open = !!expandedStreams[path.name];
      refs.detail.hidden = !open;
      refs.disclosure.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        refs.detailTd.textContent = "";
        refs.detailTd.appendChild(renderStreamDetail(path, info));
      }
    });
    els.streamsBody.setAttribute("aria-busy", "false");
  }

  function renderStreamDetail(path, info) {
    var wrap = el("div");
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
      var item = el("div", "detail-item");
      var dl = el("dl");
      dl.appendChild(el("dt", null, pair[0]));
      dl.appendChild(el("dd", "mono", pair[1]));
      item.appendChild(dl);
      grid.appendChild(item);
    });
    wrap.appendChild(grid);
    var actions = el("div", "detail-actions");
    var link = el("a", "btn btn-sm", "Buka halaman watch");
    link.href = "/watch?stream=" + encodeURIComponent(path.name);
    link.target = "_blank";
    link.rel = "noopener";
    actions.appendChild(link);
    wrap.appendChild(actions);
    return wrap;
  }

  function selectStream(name) {
    selected = name;
    if (!els.streamsBody) return;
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

  function pushViewers(name, readers) {
    var arr = viewerHistory.get(name);
    if (!arr) {
      arr = [];
      viewerHistory.set(name, arr);
    }
    arr.push(readers || 0);
    if (arr.length > SPARK_SAMPLES) arr.shift();
  }

  function getSeries(name) {
    var key = name + "|" + telemetryRange;
    if (rangeSeries[key] && rangeSeries[key].length) {
      return { series: rangeSeries[key], source: "telemetry" };
    }
    var bh = bitrateHistory.get(name) || [];
    var vh = viewerHistory.get(name) || [];
    var n = Math.max(bh.length, vh.length);
    var pts = [];
    var now = Math.floor(Date.now() / 1000);
    for (var i = 0; i < n; i++) {
      pts.push({ t: now - (n - 1 - i) * (POLL_MS / 1000), i: bh[i] || 0, r: vh[i] || 0 });
    }
    return { series: pts, source: "local" };
  }

  function loadTelemetryRange(name) {
    if (!name) return;
    var rg = telemetryRange;
    var key = name + "|" + rg;
    if (rangeLoading[key]) return;
    if (rangeFetched[key] && Date.now() - rangeFetched[key] < 12000) return;
    rangeLoading[key] = true;
    fetch("/api/rtps/telemetry?path=" + encodeURIComponent(name) + "&range=" + encodeURIComponent(rg), {
      cache: "no-store",
      credentials: "same-origin"
    }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (d) {
      rangeSeries[key] = (d && d.points) || [];
      rangeFetched[key] = Date.now();
      rangeLoading[key] = false;
      if (lastPaths) {
        var current = pickSelected(lastPaths);
        if (current && current.name === name) {
          renderOnAir(current);
          renderSignal(current);
        }
      }
    }).catch(function () {
      rangeLoading[key] = false;
    });
  }

  function renderSignalSummary(series, path) {
    var box = els.signalSummary;
    box.textContent = "";
    var last = series.length ? series[series.length - 1] : { i: 0, r: 0 };
    var values;
    if (signalMetric === "bitrate") {
      var maxI = 0;
      var sumI = 0;
      series.forEach(function (p) {
        if ((p.i || 0) > maxI) maxI = p.i || 0;
        sumI += p.i || 0;
      });
      var avgI = series.length ? sumI / series.length : 0;
      var deltaI = avgI > 0 ? ((last.i || 0) - avgI) / avgI * 100 : 0;
      values = [
        ["Sekarang", fmtBitrateText(last.i || 0)],
        ["Rata-rata", fmtBitrateText(avgI)],
        ["Puncak", fmtBitrateText(maxI)],
        ["Vs rata-rata", (deltaI >= 0 ? "+" : "") + deltaI.toFixed(1) + "%"],
        ["Dropped", String((telemetry[path.name] && telemetry[path.name].framesError) || 0)]
      ];
    } else {
      var maxR = 0;
      var sumR = 0;
      series.forEach(function (p) {
        if ((p.r || 0) > maxR) maxR = p.r || 0;
        sumR += p.r || 0;
      });
      var avgR = series.length ? sumR / series.length : 0;
      var deltaR = avgR > 0 ? ((last.r || 0) - avgR) / avgR * 100 : 0;
      values = [
        ["Sekarang", String(last.r || 0)],
        ["Rata-rata", String(Math.round(avgR))],
        ["Puncak", String(maxR)],
        ["Vs rata-rata", (deltaR >= 0 ? "+" : "") + deltaR.toFixed(1) + "%"],
        ["Rentang", telemetryRange]
      ];
    }
    values.forEach(function (pair) {
      var item = el("div", "signal-item");
      item.appendChild(el("span", "signal-label", pair[0]));
      item.appendChild(el("span", "signal-value", pair[1]));
      box.appendChild(item);
    });
  }

  function loadUplot() {
    if (window.uPlot) return Promise.resolve(window.uPlot);
    if (uplotPromise) return uplotPromise;
    uplotPromise = new Promise(function (resolve, reject) {
      var link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = "/vendor/uplot.min.css";
      document.head.appendChild(link);
      var s = document.createElement("script");
      s.src = "/vendor/uplot.min.js";
      s.async = true;
      s.onload = function () { resolve(window.uPlot || null); };
      s.onerror = function () {
        uplotPromise = null;
        reject(new Error("uplot failed"));
      };
      document.head.appendChild(s);
    });
    return uplotPromise;
  }

  function signalChartOptions(container, metric) {
    var label = metric === "bitrate" ? "Bitrate (kbps)" : "Penonton";
    var stroke = metric === "bitrate" ? cssVar("--blue-soft", "#70a8ff") : cssVar("--ok", "#34d399");
    var fill = metric === "bitrate" ? cssVar("--blue-12", "#0062ff1f") : cssVar("--ok-06", "#34d3990f");
    var grid = { stroke: cssVar("--border-soft", "#ffffff0d"), width: 1 };
    var ticks = { stroke: cssVar("--border-soft", "#ffffff0d"), width: 1 };
    var font = cssVar("--font-mono", "monospace");
    return {
      width: container.clientWidth || 600,
      height: 160,
      pxAlign: 1,
      cursor: { show: true, points: { show: true }, drag: { x: false, y: false } },
      legend: { show: true },
      scales: { x: { time: true } },
      axes: [
        { stroke: cssVar("--muted", "#94a3b8"), grid: grid, ticks: ticks, font: font, size: 30 },
        { stroke: cssVar("--muted", "#94a3b8"), grid: grid, ticks: ticks, font: font, size: 44, label: metric === "bitrate" ? "kbps" : "penonton", labelSize: 14, labelFont: font }
      ],
      series: [
        { label: "Waktu" },
        { label: label, stroke: stroke, width: 1.5, fill: fill }
      ]
    };
  }

  function renderSignalChart(xs, ys, metric, name) {
    var key = name + "|" + telemetryRange + "|" + metric + "|" + xs.length + "|" + (ys[ys.length - 1] || 0);
    if (key === chartSeriesKey) return;
    loadUplot().then(function (U) {
      if (!U || els.signalChart.hidden) return;
      if (!chart) {
        chart = new U(signalChartOptions(els.signalChart, metric), [xs, ys], els.signalChart);
        if (window.ResizeObserver) {
          chartResize = new ResizeObserver(function () {
            var w = els.signalChart.clientWidth || 600;
            if (chart) chart.setSize({ width: w, height: 160 });
          });
          chartResize.observe(els.signalChart);
        }
      } else {
        if (chart.setSeries) {
          chart.setSeries(1, {
            label: metric === "bitrate" ? "Bitrate (kbps)" : "Penonton",
            stroke: metric === "bitrate" ? cssVar("--blue-soft", "#70a8ff") : cssVar("--ok", "#34d399"),
            fill: metric === "bitrate" ? cssVar("--blue-12", "#0062ff1f") : cssVar("--ok-06", "#34d3990f")
          });
        }
        chart.setSize({ width: els.signalChart.clientWidth || 600, height: 160 });
        chart.setData([xs, ys]);
      }
      chartSeriesKey = key;
    }).catch(function () {
      els.signalChart.hidden = true;
      els.signalEmpty.hidden = false;
      els.signalEmpty.textContent = "Grafik tidak dapat dimuat.";
    });
  }

  function renderSignal(path) {
    var host = els.signalChart;
    var empty = els.signalEmpty;
    var summary = els.signalSummary;
    if (!path) {
      summary.textContent = "";
      host.hidden = true;
      empty.hidden = false;
      empty.textContent = "Pilih stream untuk melihat riwayat sinyal.";
      return;
    }
    loadTelemetryRange(path.name);
    var data = getSeries(path.name);
    var series = data.series;
    if (!series.length) {
      summary.textContent = "";
      host.hidden = true;
      empty.hidden = false;
      empty.textContent = "Menunggu data telemetry untuk " + path.name + "...";
      return;
    }
    empty.hidden = true;
    host.hidden = false;
    renderSignalSummary(series, path);
    var metric = signalMetric;
    var xs = [];
    var ys = [];
    for (var i = 0; i < series.length; i++) {
      xs.push(series[i].t || i);
      ys.push(metric === "bitrate" ? ((series[i].i || 0) * 8) / 1000 : (series[i].r || 0));
    }
    renderSignalChart(xs, ys, metric, path.name);
  }

  function renderSpark(series) {
    var host = el("div", "spark-host");
    host.setAttribute("role", "img");
    host.setAttribute("aria-label", "Riwayat bitrate");
    if (!series.length) {
      host.appendChild(el("div", "spark-fallback", "Belum ada sampel"));
      return host;
    }
    var vals = series.map(function (p) { return p.i || 0; });
    var max = Math.max.apply(null, vals);
    if (!max) max = 1;
    var w = 300;
    var h = 56;
    var pts = [];
    for (var i = 0; i < vals.length; i++) {
      var x = vals.length === 1 ? 0 : (i / (vals.length - 1)) * w;
      var y = h - (vals[i] / max) * (h - 6) - 3;
      pts.push((i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1));
    }
    var NS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "spark-svg");
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    var area = document.createElementNS(NS, "path");
    area.setAttribute("class", "spark-fill");
    area.setAttribute("d", pts.join(" ") + " L" + w + " " + h + " L0 " + h + " Z");
    var line = document.createElementNS(NS, "path");
    line.setAttribute("class", "spark-line");
    line.setAttribute("d", pts.join(" "));
    svg.appendChild(area);
    svg.appendChild(line);
    host.appendChild(svg);
    return host;
  }

  function buildOnAir(path) {
    var body = els.onairBody;
    body.textContent = "";
    var refs = {};
    refs.name = el("p", "onair-name mono");
    refs.meta = el("p", "onair-meta");
    refs.badges = el("div", "badge-row");
    refs.bitrate = el("span", "metric-value");
    var bitrateRow = el("div", "metric-row");
    bitrateRow.appendChild(el("span", "metric-label", "Bitrate masuk"));
    bitrateRow.appendChild(refs.bitrate);
    refs.rangeBar = el("div", "range-bar");
    ["1m", "5m", "15m"].forEach(function (rg) {
      var b = el("button", "range-btn", rg);
      b.type = "button";
      b.dataset.range = rg;
      b.setAttribute("aria-pressed", rg === telemetryRange ? "true" : "false");
      b.addEventListener("click", function () {
        telemetryRange = rg;
        syncRangeButtons();
        loadTelemetryRange(onairPath);
        if (lastPaths) {
          var cur = pickSelected(lastPaths);
          renderOnAir(cur);
          renderSignal(cur);
        }
      });
      refs.rangeBar.appendChild(b);
    });
    refs.sparkHost = el("div", "spark-host");
    body.appendChild(refs.name);
    body.appendChild(refs.meta);
    body.appendChild(refs.badges);
    body.appendChild(bitrateRow);
    body.appendChild(refs.rangeBar);
    body.appendChild(refs.sparkHost);
    function metricRow(label) {
      var row = el("div", "metric-row");
      row.appendChild(el("span", "metric-label", label));
      var value = el("span", "metric-value");
      row.appendChild(value);
      body.appendChild(row);
      return value;
    }
    refs.viewers = metricRow("Penonton");
    refs.bytesIn = metricRow("Bytes masuk");
    refs.bytesOut = metricRow("Bytes keluar");
    refs.uptime = metricRow("Durasi online");
    refs.audio = metricRow("Audio");
    refs.audioRow = refs.audio.parentElement;
    onairRefs = refs;
  }

  function syncRangeButtons() {
    document.querySelectorAll(".range-btn[data-range]").forEach(function (b) {
      var on = b.dataset.range === telemetryRange;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function renderOnAir(path) {
    var body = els.onairBody;
    if (!path) {
      onairPath = null;
      onairRefs = null;
      body.textContent = "";
      els.onairState.textContent = "idle";
      els.onairState.className = "state state-idle";
      body.appendChild(UI.emptyState({
        icon: "radio-tower",
        title: "Belum ada stream dipilih",
        description: "Pilih stream di tabel atau kirim stream baru.",
        actionLabel: "Buka setup sumber",
        onAction: openSourceTab,
        compact: true
      }));
      body.setAttribute("aria-busy", "false");
      return;
    }
    if (onairPath !== path.name || !onairRefs) {
      onairPath = path.name;
      buildOnAir(path);
    }
    var refs = onairRefs;
    var live = isLive(path);
    var info = streamInfo(path);
    var v = info.video;
    var a = info.audio;
    var props = v && v.codecProps ? v.codecProps : {};
    var aprops = a && a.codecProps ? a.codecProps : {};
    els.onairState.textContent = live ? "live" : "idle";
    els.onairState.className = "state " + (live ? "state-live" : "state-idle");
    refs.name.textContent = path.name;
    var meta = [];
    if (props.width && props.height) meta.push(props.width + "x" + props.height);
    if (v && v.codec) meta.push(v.codec);
    if (a && a.codec) meta.push(a.codec);
    refs.meta.textContent = meta.length ? meta.join(" / ") : "Menunggu metadata codec";
    refs.badges.textContent = "";
    var tel = telemetry[path.name];
    var status = tel && tel.status ? tel.status : (live ? "live" : "offline");
    var statusBadge = el("span", "badge badge-" + status, status);
    statusBadge.setAttribute("data-tooltip", STATUS_DESC[status] || STATUS_DESC.unknown);
    refs.badges.appendChild(statusBadge);
    if (tel && tel.recording) {
      var recBadge = el("span", "badge badge-recording", "recording");
      recBadge.setAttribute("data-tooltip", "Rekaman sedang aktif");
      refs.badges.appendChild(recBadge);
    }
    if (tel && tel.restart) {
      var restartBadge = el("span", "badge badge-warn", "reconnected");
      restartBadge.setAttribute("data-tooltip", "Encoder terhubung ulang");
      refs.badges.appendChild(restartBadge);
    }
    if (tel && tel.framesError > 0) {
      var dropBadge = el("span", "badge badge-live", tel.framesError + " dropped");
      dropBadge.setAttribute("data-tooltip", "Frame error yang diterima");
      refs.badges.appendChild(dropBadge);
    }
    var series = getSeries(path.name).series;
    var last = series.length ? series[series.length - 1] : { i: 0 };
    refs.bitrate.textContent = fmtBitrateText(last.i || 0);
    syncRangeButtons();
    refs.sparkHost.textContent = "";
    refs.sparkHost.appendChild(renderSpark(series));
    refs.viewers.textContent = String(path.readerCount || 0);
    refs.bytesIn.textContent = fmtBytes(path.inboundBytes || 0);
    refs.bytesOut.textContent = fmtBytes(path.outboundBytes || 0);
    refs.uptime.textContent = live ? fmtDuration(path.onlineTime) : "-";
    if (aprops.sampleRate) {
      refs.audioRow.hidden = false;
      refs.audio.textContent = aprops.sampleRate + " Hz / " + (aprops.channelCount || 1) + " ch";
    } else {
      refs.audioRow.hidden = true;
    }
    body.setAttribute("aria-busy", "false");
  }

  function renderConns(conns) {
    var key = conns.map(function (c) {
      return [c.protocol, c.state, c.path, c.remoteAddr, c.user, c.userAgent].join("|");
    }).join("\n");
    if (key === connsKey && els.connsBody.firstChild) {
      return;
    }
    connsKey = key;
    els.connsCount.textContent = conns.length + " aktif";
    els.connsBody.textContent = "";
    if (!conns.length) {
      els.connsBody.appendChild(UI.emptyState({
        icon: "wifi-off",
        title: "Tidak ada koneksi aktif",
        description: "Koneksi RTMP, RTMPS, dan HLS akan muncul saat encoder atau penonton terhubung.",
        compact: true
      }));
      els.connsBody.setAttribute("aria-busy", "false");
      return;
    }
    var wrap = el("div", "table-wrap");
    var table = el("table");
    var thead = el("thead");
    var hr = el("tr");
    ["Protocol", "State", "Path", "Address", "User", "Agent"].forEach(function (label) {
      var th = el("th", null, label);
      th.scope = "col";
      hr.appendChild(th);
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
    els.connsBody.setAttribute("aria-busy", "false");
  }

  function renderSource() {
    var body = els.sourceBody;
    body.textContent = "";
    body.classList.remove("tab-panel");
    void body.offsetWidth;
    body.classList.add("tab-panel");
    if (!config) {
      body.appendChild(el("p", "card-note", "Memuat konfigurasi..."));
      return;
    }
    var app = config.app || "live";
    if (activeProto === "hls") {
      body.appendChild(urlItem("HLS playlist (low latency)", location.origin + "/hls/" + app + "/demo/index.m3u8"));
      body.appendChild(urlItem("Halaman watch", location.origin + "/watch"));
      body.appendChild(el("pre", "code-block", "ffplay -fflags nobuffer -flags low_delay \\\n  \"" + location.origin + "/hls/" + app + "/demo/index.m3u8\""));
      return;
    }
    if (activeProto === "player") {
      body.appendChild(urlItem("Halaman watch", location.origin + "/watch"));
      body.appendChild(urlItem("Direct player link", location.origin + "/watch?stream=" + app + "/demo"));
      var pre = el("pre", "code-block", '<iframe src="' + location.origin + '/watch?stream=' + app + '/demo" width="960" height="540" allow="autoplay; fullscreen" frameborder="0"></iframe>');
      body.appendChild(pre);
      return;
    }
    var scheme = activeProto === "rtmps" ? "rtmps" : "rtmp";
    var base = activeProto === "rtmps" ? config.rtmps_url : config.rtmp_url;
    if (!base) {
      var steps = el("ol", "steps");
      steps.appendChild(el("li", null, "Buka Settings, Networking di Railway dan tambahkan TCP proxy dengan application port " + (config.rtmp_port || 1935) + "."));
      steps.appendChild(el("li", null, "URL publik " + scheme.toUpperCase() + " akan muncul di sini setelah proxy aktif."));
      steps.appendChild(el("li", null, "Set PUBLIC_RTMP_URL di /data/rtps.conf untuk memakai domain kustom."));
      body.appendChild(steps);
      return;
    }
    var keyExample = app + "/demo";
    if (config.stream_key_required) keyExample += "?user=publisher&pass=YOUR_STREAM_KEY";
    body.appendChild(urlItem("Server URL", base));
    body.appendChild(urlItem("Stream key", keyExample));
    if (config.stream_key_required) {
      var note = el("p", "card-note notice-spaced", "Stream key wajib. Tambahkan ?user=publisher&pass=YOUR_STREAM_KEY atau isi field Stream Key di OBS.");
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
    UI.syncTabs(document.querySelector('.side-col [role="tablist"]'));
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
    paths.forEach(function (p) {
      byName[p.name] = p.inboundBytes || 0;
      pushViewers(p.name, p.readerCount || 0);
    });
    prevTotals = { at: Date.now(), byName: byName };
  }

  function addEvent(pathName, kind, message) {
    events.unshift({ at: Date.now(), path: pathName, kind: kind, message: message });
    if (events.length > 12) events.pop();
  }

  function trackActivity(paths) {
    var list = originals(paths);
    var changed = false;
    if (!activityInitialized) {
      list.forEach(function (p) {
        var t = telemetry[p.name] || {};
        prevPathState[p.name] = {
          live: isLive(p),
          recording: !!(t.recording || p.recording),
          restart: !!t.restart,
          status: t.status || null
        };
      });
      activityInitialized = true;
      renderActivity();
      return;
    }
    var seen = {};
    list.forEach(function (p) {
      seen[p.name] = true;
      var live = isLive(p);
      var t = telemetry[p.name] || {};
      var recording = !!(t.recording || p.recording);
      var prev = prevPathState[p.name] || { live: false, recording: false, restart: false, status: null };
      if (live !== prev.live) {
        addEvent(p.name, live ? "live" : "offline", live ? "Stream mulai live" : "Stream berhenti");
        changed = true;
      }
      if (live && t.restart && !prev.restart) {
        addEvent(p.name, "warn", "Encoder reconnect");
        changed = true;
      }
      if (live && t.status === "stalled" && prev.status !== "stalled") {
        addEvent(p.name, "warn", "Stream stalled");
        changed = true;
      }
      if (recording !== prev.recording) {
        addEvent(p.name, "rec", recording ? "Recording mulai" : "Recording berhenti");
        changed = true;
      }
      prevPathState[p.name] = {
        live: live,
        recording: recording,
        restart: !!t.restart,
        status: t.status || null
      };
    });
    Object.keys(prevPathState).forEach(function (name) {
      if (!seen[name]) {
        addEvent(name, "offline", "Stream dihapus");
        delete prevPathState[name];
        changed = true;
      }
    });
    if (changed) renderActivity();
  }

  function renderActivity() {
    var body = els.activityBody;
    if (!body) return;
    els.activityCount.textContent = events.length + " events";
    body.textContent = "";
    if (!events.length) {
      body.appendChild(UI.emptyState({
        icon: "activity",
        title: "Belum ada perubahan status",
        description: "Event live, offline, recording, dan reconnect akan muncul di sini.",
        compact: true
      }));
      body.setAttribute("aria-busy", "false");
      return;
    }
    var list = el("div", "activity-list");
    events.forEach(function (item) {
      var row = el("div", "activity-item");
      var dot = el("span", "dot " + (item.kind === "live" ? "dot-live" : item.kind === "warn" ? "dot-warn" : item.kind === "rec" ? "dot-ok" : "dot-idle"));
      var text = el("div", "activity-text");
      text.appendChild(el("span", "activity-path mono", item.path));
      text.appendChild(el("span", "activity-message", item.message));
      var time = el("span", "activity-time mono", new Date(item.at).toLocaleTimeString("id-ID", { hour12: false }));
      row.appendChild(dot);
      row.appendChild(text);
      row.appendChild(time);
      list.appendChild(row);
    });
    body.appendChild(list);
    body.setAttribute("aria-busy", "false");
  }

  function renderDiagnostics(path) {
    var body = els.diagBody;
    if (!body) return;
    body.textContent = "";
    if (!path) {
      els.diagState.textContent = "idle";
      els.diagState.className = "state state-idle";
      body.appendChild(UI.emptyState({
        icon: "gauge",
        title: "Belum ada stream dipilih",
        description: "Pilih stream untuk melihat pemeriksaan koneksi, bitrate, frame error, dan recording.",
        compact: true
      }));
      body.setAttribute("aria-busy", "false");
      return;
    }
    var live = isLive(path);
    var tel = telemetry[path.name] || {};
    var series = getSeries(path.name).series;
    var last = series.length ? series[series.length - 1] : { i: 0 };
    var items = [];
    items.push({
      cls: live ? "diag-ok" : "diag-error",
      status: live ? "ok" : "error",
      label: "Koneksi encoder",
      detail: live ? "Encoder terhubung ke server" : "Stream belum online"
    });
    if (live) {
      var bitrate = last.i || 0;
      items.push({
        cls: bitrate > 0 ? "diag-ok" : "diag-warn",
        status: bitrate > 0 ? "ok" : "warn",
        label: "Bitrate",
        detail: bitrate > 0 ? fmtBitrateText(bitrate) + " masuk" : "Bitrate nol, periksa encoder"
      });
      var dropped = tel.framesError || 0;
      items.push({
        cls: dropped > 0 ? "diag-warn" : "diag-ok",
        status: dropped > 0 ? "warn" : "ok",
        label: "Dropped frame",
        detail: dropped > 0 ? dropped + " frame error" : "Tidak ada frame error"
      });
      if (tel.status === "stalled") {
        items.push({ cls: "diag-warn", status: "warn", label: "Stabilitas", detail: "Stream stalled" });
      } else if (tel.restart) {
        items.push({ cls: "diag-warn", status: "warn", label: "Stabilitas", detail: "Encoder reconnect" });
      } else {
        items.push({ cls: "diag-ok", status: "ok", label: "Stabilitas", detail: "Tidak ada indikasi stalled" });
      }
      var rec = !!(tel.recording || path.recording);
      items.push({
        cls: rec ? "diag-ok" : "diag-info",
        status: rec ? "ok" : "info",
        label: "Recording",
        detail: rec ? "Rekaman aktif" : "Rekaman nonaktif"
      });
    }
    if (config && config.hls_variant) {
      items.push({
        cls: "diag-info",
        status: "info",
        label: "HLS",
        detail: "Varian " + config.hls_variant
      });
    }
    var hasWarn = items.some(function (i) { return i.status === "warn" || i.status === "error"; });
    els.diagState.textContent = !live ? "offline" : hasWarn ? "cek" : "ok";
    els.diagState.className = "state " + (!live ? "state-idle" : hasWarn ? "state-warn" : "state-ok");
    var list = el("div", "diag-list");
    items.forEach(function (item) {
      var row = el("div", "diag-item " + item.cls);
      row.appendChild(el("span", "dot"));
      var copy = el("div", "diag-copy");
      copy.appendChild(el("span", "diag-label", item.label));
      copy.appendChild(el("span", "diag-detail", item.detail));
      row.appendChild(copy);
      row.appendChild(el("span", "diag-status", item.status));
      list.appendChild(row);
    });
    body.appendChild(list);
    body.setAttribute("aria-busy", "false");
  }

  function openShortcuts() {
    var list = el("ul", "shortcut-list");
    [
      ["Ctrl / Cmd K", "Buka command palette"],
      ["/", "Fokus ke pencarian stream"],
      ["R", "Muat ulang data"],
      ["?", "Tampilkan daftar shortcut"],
      ["Enter / Spasi", "Buka atau tutup detail stream"],
      ["Esc", "Tutup dialog atau palette"]
    ].forEach(function (pair) {
      var li = el("li");
      li.appendChild(el("span", null, pair[1]));
      li.appendChild(el("kbd", "kbd", pair[0]));
      list.appendChild(li);
    });
    UI.infoDialog({
      title: "Shortcut keyboard",
      message: "Shortcut aktif saat fokus tidak berada di input.",
      content: list
    });
  }

  function paletteItems() {
    var items = [];
    items.push({ group: "Navigasi", label: "Dashboard", description: "Buka halaman utama", href: "/" });
    items.push({ group: "Navigasi", label: "Config", description: "Edit konfigurasi server", href: "/config" });
    items.push({ group: "Navigasi", label: "Watch", description: "Buka halaman tonton", href: "/watch" });
    items.push({ group: "Aksi", label: "Muat ulang data", description: "Ambil snapshot terbaru", shortcut: "R", onSelect: poll });
    if (selected) {
      var hlsUrl = location.origin + "/hls/" + selected + "/index.m3u8";
      items.push({
        group: "Aksi",
        label: "Salin URL HLS stream terpilih",
        description: hlsUrl,
        onSelect: function () {
          UI.copyText(hlsUrl).then(function () { UI.toast("URL HLS disalin", "ok"); }).catch(function () { UI.toast("Tidak dapat menyalin", "error"); });
        }
      });
    }
    if (config && config.rtmp_url) {
      items.push({
        group: "Aksi",
        label: "Salin URL publish RTMP",
        description: config.rtmp_url,
        onSelect: function () {
          UI.copyText(config.rtmp_url).then(function () { UI.toast("URL publish disalin", "ok"); }).catch(function () { UI.toast("Tidak dapat menyalin", "error"); });
        }
      });
    }
    items.push({ group: "Aksi", label: "Buka Setup sumber", description: "Fokus ke tab RTMP", onSelect: openSourceTab });
    items.push({ group: "Aksi", label: "Lihat shortcut keyboard", description: "Bantuan tombol", shortcut: "?", onSelect: openShortcuts });
    originals(lastPaths || []).forEach(function (p) {
      items.push({
        group: "Stream",
        label: "Tonton " + p.name,
        description: "Buka halaman watch untuk stream ini",
        onSelect: function () { window.location.href = "/watch?stream=" + encodeURIComponent(p.name); }
      });
    });
    return items;
  }

  function openPalette() {
    UI.commandPalette({ items: paletteItems(), placeholder: "Cari halaman, stream, atau aksi..." });
  }

  function isTyping(target) {
    if (!target) return false;
    var tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  function render(paths, conns) {
    lastPaths = paths;
    lastConns = conns;
    updateLivePill(paths);
    updateBitrates(paths);
    trackActivity(paths);
    var path = pickSelected(paths);
    if (path) selected = path.name;
    updateHero(path);
    renderStreams(paths);
    renderOnAir(path);
    renderConns(conns);
    renderDiagnostics(path);
    updatePreview(path);
    renderSignal(path);
  }

  function fetchJSON(url) {
    return fetch(url, { cache: "no-store", credentials: "same-origin" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  function fetchList(url) {
    return fetchJSON(url).then(function (d) {
      return { ok: true, items: (d && d.items) || [] };
    }).catch(function (err) {
      if (err && err.message === "HTTP 404") return { ok: true, items: [] };
      return { ok: false, error: err && err.message ? err.message : "unknown error" };
    });
  }

  function tag(items, proto) {
    return (items || []).map(function (c) {
      c.protocol = proto;
      return c;
    });
  }

  function poll() {
    if (polling) return;
    polling = true;
    if (els.refreshBtn) els.refreshBtn.classList.add("is-spinning");
    Promise.all([
      fetchList("/api/paths/list"),
      fetchList("/api/rtmp/conns/list"),
      fetchList("/api/rtmps/conns/list"),
      fetchList("/api/hls/sessions/list"),
      fetchJSON("/api/rtps/status").then(function (d) {
        return { ok: true, data: d };
      }).catch(function (e) {
        return { ok: false, error: e && e.message ? e.message : "unknown error" };
      })
    ]).then(function (results) {
      polling = false;
      if (els.refreshBtn) els.refreshBtn.classList.remove("is-spinning");
      var pathsR = results[0];
      var connR = results[1];
      var rtmpsR = results[2];
      var hlsR = results[3];
      var statusR = results[4];
      var failures = results.filter(function (r) { return !r.ok; });

      if (pathsR.ok) lastPaths = pathsR.items;
      if (connR.ok && rtmpsR.ok && hlsR.ok) {
        lastConns = [].concat(tag(connR.items, "RTMP"), tag(rtmpsR.items, "RTMPS"), tag(hlsR.items, "HLS"));
      }
      if (statusR.ok && statusR.data) {
        var nextTelemetry = {};
        var telItems = statusR.data.items || [];
        for (var i = 0; i < telItems.length; i++) nextTelemetry[telItems[i].name] = telItems[i];
        telemetry = nextTelemetry;
      }

      if (failures.length) {
        errorCount++;
        setConn(false, failures.length === results.length ? "Terputus" : "Sebagian gagal");
        showBanner("Gagal membaca " + failures.length + " endpoint API (" + failures[0].error + "). Menampilkan data terakhir.", true);
      } else {
        errorCount = 0;
        setConn(true, "Terhubung");
        hideBanner();
      }
      if (lastPaths) render(lastPaths, lastConns || []);
      else if (failures.length) {
        els.streamsBody.setAttribute("aria-busy", "false");
        els.streamsBody.textContent = "";
        els.streamsBody.appendChild(UI.errorState({
          title: "Gagal memuat stream",
          description: failures[0].error,
          onAction: poll
        }));
        els.connsBody.setAttribute("aria-busy", "false");
        els.connsBody.textContent = "";
        els.connsBody.appendChild(UI.errorState({
          title: "Gagal memuat koneksi",
          description: failures[0].error,
          onAction: poll,
          compact: true
        }));
        els.onairBody.setAttribute("aria-busy", "false");
        els.onairBody.textContent = "";
        els.onairBody.appendChild(UI.errorState({
          title: "Data stream belum tersedia",
          description: "Coba lagi setelah koneksi API pulih.",
          onAction: poll,
          compact: true
        }));
        els.diagBody.setAttribute("aria-busy", "false");
        els.diagBody.textContent = "";
        els.diagBody.appendChild(UI.errorState({
          title: "Diagnostics belum tersedia",
          description: "Menunggu API.",
          onAction: poll,
          compact: true
        }));
      }
    }).catch(function (err) {
      polling = false;
      if (els.refreshBtn) els.refreshBtn.classList.remove("is-spinning");
      errorCount++;
      setConn(false, "Terputus");
      showBanner("Gagal membaca API (" + (err && err.message ? err.message : "unknown error") + "). Mencoba lagi.", true);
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
      streamsSearch: $("streams-search"),
      streamsFilters: document.querySelector(".filter-chips"),
      streamsSort: $("streams-sort"),
      diagBody: $("diag-body"),
      diagState: $("diag-state"),
      cmdTrigger: $("cmd-trigger"),
      connsBody: $("conns-body"),
      connsCount: $("conns-count"),
      onairBody: $("onair-body"),
      onairState: $("onair-state"),
      sourceBody: $("source-body"),
      settingsBody: $("settings-body"),
      signalChart: $("signal-chart"),
      signalEmpty: $("signal-empty"),
      signalSummary: $("signal-summary"),
      signalRange: $("signal-range"),
      signalMetric: $("signal-metric"),
      activityBody: $("activity-body"),
      activityCount: $("activity-count")
    };

    els.streamsBody.appendChild(UI.skeletonRows(3, 5));
    els.connsBody.appendChild(UI.skeletonRows(2, 5));
    els.onairBody.appendChild(UI.skeletonBlock(4));
    els.diagBody.appendChild(UI.skeletonBlock(4));
    if (els.streamsSearch) {
      els.streamsSearch.addEventListener("input", function () {
        streamQuery = els.streamsSearch.value.trim().toLowerCase();
        if (lastPaths) renderStreams(lastPaths);
      });
    }
    if (els.streamsFilters) {
      els.streamsFilters.querySelectorAll("button[data-filter]").forEach(function (b) {
        b.addEventListener("click", function () {
          streamFilter = b.dataset.filter;
          els.streamsFilters.querySelectorAll("button[data-filter]").forEach(function (x) {
            x.setAttribute("aria-pressed", x === b ? "true" : "false");
          });
          if (lastPaths) renderStreams(lastPaths);
        });
      });
    }
    if (els.streamsSort) {
      els.streamsSort.addEventListener("change", function () {
        streamSort = els.streamsSort.value;
        if (lastPaths) renderStreams(lastPaths);
      });
    }
    if (els.cmdTrigger) els.cmdTrigger.addEventListener("click", openPalette);
    var sourceTabs = document.querySelector('.side-col [role="tablist"]');
    if (sourceTabs) UI.enhanceTabs(sourceTabs);
    document.addEventListener("keydown", function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === "k") {
        ev.preventDefault();
        openPalette();
        return;
      }
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (isTyping(ev.target)) return;
      if (ev.key === "/") {
        ev.preventDefault();
        if (els.streamsSearch) els.streamsSearch.focus();
      } else if (ev.key === "?") {
        ev.preventDefault();
        openShortcuts();
      } else if (ev.key.toLowerCase() === "r") {
        ev.preventDefault();
        poll();
      }
    });
    els.refreshBtn.addEventListener("click", poll);
    els.bannerRetry.addEventListener("click", function () {
      errorCount = 0;
      poll();
    });
    ["rtmp", "rtmps", "hls", "player"].forEach(function (p) {
      var t = $("tab-" + p);
      if (t) t.addEventListener("click", function () { selectProto(p); });
    });
    if (els.signalRange) {
      els.signalRange.querySelectorAll("button[data-range]").forEach(function (b) {
        b.addEventListener("click", function () {
          telemetryRange = b.dataset.range;
          syncRangeButtons();
          if (lastPaths) {
            var cur = pickSelected(lastPaths);
            if (cur) {
              loadTelemetryRange(cur.name);
              renderOnAir(cur);
              renderSignal(cur);
            }
          }
        });
      });
    }
    if (els.signalMetric) {
      els.signalMetric.querySelectorAll("button[data-metric]").forEach(function (b) {
        b.addEventListener("click", function () {
          signalMetric = b.dataset.metric;
          els.signalMetric.querySelectorAll("button").forEach(function (x) {
            x.classList.toggle("is-active", x === b);
            x.setAttribute("aria-pressed", x === b ? "true" : "false");
          });
          if (lastPaths) {
            var cur = pickSelected(lastPaths);
            if (cur) renderSignal(cur);
          }
        });
      });
    }
    syncRangeButtons();
    renderActivity();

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
    setInterval(function () {
      if (!document.hidden) poll();
    }, POLL_MS);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        stopPreview();
      } else {
        poll();
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
