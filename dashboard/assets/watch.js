(function () {
  "use strict";

  var POLL_MS = 3000;
  var UI = window.RtpsUI;
  var $ = UI.$;
  var el = UI.el;

  var config = null;
  var streams = [];
  var current = null;
  var currentQuality = "";
  var hls = null;
  var loadingStream = false;
  var userPaused = false;
  var playbackDisabled = false;
  var playToken = 0;
  var activeOnPlaying = null;
  var qualitySignature = "";
  var streamOrder = null;
  var streamNodes = {};
  var hlsLoader = null;
  var els = {};

  function isRendition(name) {
    if (!config || !config.profiles) return false;
    for (var i = 0; i < config.profiles.length; i++) {
      if (name.slice(-config.profiles[i].length - 1) === "_" + config.profiles[i]) return true;
    }
    return false;
  }

  function isLive(p) {
    return !!(p.available && p.online);
  }

  function setOverlay(title, text, show, retry) {
    els.overlayTitle.textContent = title;
    els.overlayText.textContent = text;
    els.overlay.hidden = !show;
    if (els.overlayRetry) els.overlayRetry.hidden = !(show && retry);
  }

  function showBanner(text) {
    els.banner.hidden = false;
    els.bannerText.textContent = text;
  }

  function hideBanner() {
    els.banner.hidden = true;
  }

  function hideUnmute() {
    if (els.unmuteBtn) els.unmuteBtn.hidden = true;
  }

  function updateUnmute() {
    if (!els.unmuteBtn) return;
    var v = els.video;
    var show = !v.paused && !v.ended && v.muted && v.readyState > 1;
    els.unmuteBtn.hidden = !show;
  }

  function destroyPlayer() {
    playToken++;
    activeOnPlaying = null;
    if (hls) {
      try { hls.destroy(); } catch (e) {}
      hls = null;
    }
    els.video.removeAttribute("src");
    els.video.load();
    hideUnmute();
  }

  function sourcePath(name, quality) {
    return quality ? name + "_" + quality : name;
  }

  function pickArg() {
    var q = new URLSearchParams(location.search).get("stream");
    return q && /^[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+$/.test(q) ? q : null;
  }

  function params() {
    var q = new URLSearchParams(location.search);
    return {
      stream: q.get("stream"),
      autoplay: q.get("autoplay") !== "0" && q.get("autoplay") !== "false",
      muted: q.get("muted") !== "0" && q.get("muted") !== "false",
      controls: q.get("controls") !== "0" && q.get("controls") !== "false"
    };
  }

  function applyPlayerParams() {
    var p = params();
    els.video.muted = p.muted;
    els.video.defaultMuted = p.muted;
    els.video.playsInline = true;
    if (els.video.removeAttribute) els.video.removeAttribute("controls");
    els.video.controls = false;
    els.video.disablePictureInPicture = true;
    els.video.defaultPlaybackRate = 1;
    return p;
  }

  function liveEdge() {
    if (hls && typeof hls.liveSyncPosition === "number" && isFinite(hls.liveSyncPosition)) {
      return hls.liveSyncPosition;
    }
    var v = els.video;
    if (v.seekable && v.seekable.length) {
      return Math.max(0, v.seekable.end(v.seekable.length - 1) - 1);
    }
    return null;
  }

  function clampPlaybackRate() {
    if (els.video.playbackRate !== 1) {
      try { els.video.playbackRate = 1; } catch (e) {}
    }
  }

  function snapToLive() {
    if (loadingStream) return;
    var edge = liveEdge();
    if (edge === null) return;
    try { els.video.currentTime = edge; } catch (e) {}
  }

  function lockToLive(force) {
    var v = els.video;
    if (loadingStream) return;
    clampPlaybackRate();
    var edge = liveEdge();
    if (edge === null) return;
    if (!force && (v.paused || v.ended)) return;
    if (v.currentTime < edge - 1.5 || v.currentTime > edge + 1) {
      try { v.currentTime = edge; } catch (e) {}
    }
  }

  function playStream(pathName) {
    destroyPlayer();
    var token = playToken;
    loadingStream = true;
    userPaused = false;
    setOverlay("Memuat stream", pathName, true);
    els.liveChip.hidden = true;
    hideUnmute();
    els.playerConn.textContent = "Menghubungkan";
    var url = "/hls/" + encodeURI(pathName) + "/index.m3u8";
    var video = els.video;
    var p = params();

    function isCurrent() {
      return token === playToken;
    }

    function onPlaying() {
      if (!isCurrent()) return;
      loadingStream = false;
      lockToLive(true);
      setOverlay("", "", false);
      els.liveChip.hidden = false;
      els.playerConn.textContent = "Terhubung";
      updateUnmute();
      updatePlayIcon();
    }

    function onError(msg) {
      if (!isCurrent()) return;
      loadingStream = false;
      setOverlay("Stream tidak dapat diputar", msg || "Coba kualitas lain atau tunggu stream online.", true, true);
      els.liveChip.hidden = true;
      els.playerConn.textContent = "Gagal";
      hideUnmute();
    }

    activeOnPlaying = onPlaying;

    function start() {
      if (!isCurrent()) return;
      if (window.Hls && window.Hls.isSupported()) {
        attachHls(url, video, onError);
        return;
      }
      if (window.MediaSource || window.ManagedMediaSource) {
        loadHls().then(function () {
          if (!isCurrent()) return;
          if (window.Hls && window.Hls.isSupported()) attachHls(url, video, onError);
          else nativePlay();
        }).catch(function () {
          if (isCurrent()) nativePlay();
        });
        return;
      }
      nativePlay();
    }

    function nativePlay() {
      if (!video.canPlayType("application/vnd.apple.mpegurl")) {
        onError("Browser ini tidak mendukung HLS.");
        return;
      }
      video.src = url;
      video.addEventListener("loadedmetadata", function () {
        if (isCurrent() && p.autoplay) video.play().catch(function () {});
      }, { once: true });
      video.addEventListener("error", function () {
        if (isCurrent()) onError("Browser ini tidak dapat memutar HLS.");
      }, { once: true });
    }

    fetch("/api/rtps/playback", { cache: "no-store", credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : { playback: true }; })
      .catch(function () { return { playback: true }; })
      .then(function (d) {
        if (!isCurrent()) return;
        if (d && d.playback === false) {
          loadingStream = false;
          playbackDisabled = true;
          setOverlay("Playback dimatikan", "Operator sedang mematikan pemutaran publik.", true, true);
          els.liveChip.hidden = true;
          els.playerConn.textContent = "Nonaktif";
          return;
        }
        start();
      });
  }

  function loadHls() {
    if (window.Hls && window.Hls.isSupported()) return Promise.resolve(window.Hls);
    if (hlsLoader) return hlsLoader;
    hlsLoader = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "/vendor/hls.min.js";
      s.async = true;
      s.onload = function () {
        if (window.Hls && window.Hls.isSupported()) resolve(window.Hls);
        else reject(new Error("hls.js unsupported"));
      };
      s.onerror = function () {
        hlsLoader = null;
        reject(new Error("hls.js failed to load"));
      };
      document.head.appendChild(s);
    });
    return hlsLoader;
  }

  function attachHls(url, video, onError) {
    var instance = new window.Hls({
      liveSyncDurationCount: 2,
      lowLatencyMode: config && config.hls_variant === "lowLatency",
      enableWorker: true,
      maxLiveSyncPlaybackRate: 1,
      backBufferLength: 0
    });
    hls = instance;
    instance.loadSource(url);
    instance.attachMedia(video);
    instance.on(window.Hls.Events.MANIFEST_PARSED, function () {
      if (hls !== instance) return;
      video.play().catch(function () {});
    });
    instance.on(window.Hls.Events.ERROR, function (_evt, data) {
      if (hls !== instance || !data || !data.fatal) return;
      if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && data.details === window.Hls.ErrorDetails.MANIFEST_LOAD_ERROR) {
        onError("Playlist HLS belum tersedia.");
      } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
        instance.recoverMediaError();
      } else {
        onError("Koneksi HLS terputus.");
      }
    });
  }

  function refreshQualitySelect(stream) {
    var select = els.qualitySelect;
    if (!stream || !config || !config.profiles || !config.profiles.length) {
      select.hidden = true;
      qualitySignature = "";
      return;
    }
    var liveRenditions = streams.filter(function (p) {
      return p.name.indexOf(stream.name + "_") === 0 && isRendition(p.name) && isLive(p);
    });
    var profiles = config.profiles.filter(function (prof) {
      return liveRenditions.some(function (p) { return p.name === stream.name + "_" + prof; });
    });
    var signature = stream.name + "|" + profiles.join(",");
    if (signature === qualitySignature) {
      select.value = currentQuality;
      select.hidden = !profiles.length;
      return;
    }
    qualitySignature = signature;
    select.textContent = "";
    if (!profiles.length) {
      select.hidden = true;
      return;
    }
    var optAuto = el("option", null, "Otomatis");
    optAuto.value = "";
    select.appendChild(optAuto);
    profiles.forEach(function (prof) {
      var opt = el("option", null, prof);
      opt.value = prof;
      select.appendChild(opt);
    });
    select.value = currentQuality;
    select.hidden = false;
  }

  function playCurrent() {
    if (!current) return;
    playbackDisabled = false;
    var q = currentQuality;
    if (q && !streams.some(function (p) { return p.name === current.name + "_" + q && isLive(p); })) {
      q = "";
      currentQuality = "";
    }
    playStream(sourcePath(current.name, q));
    els.playerInfo.textContent = current.name + (q ? " (" + q + ")" : "");
    document.title = current.name + " | Rtps watch";
  }

  function normalizeStreams(list) {
    return list
      .filter(function (p) { return !isRendition(p.name); })
      .filter(function (p, i, arr) {
        var base = p.name.split("/").pop();
        var liveNames = arr.filter(function (q) { return q.name.split("/").pop() === base && isLive(q); });
        if (liveNames.length) return isLive(p);
        return arr.findIndex(function (q) { return q.name.split("/").pop() === base; }) === i;
      });
  }

  function buildStreamChip(name) {
    var btn = el("button", "stream-chip");
    btn.type = "button";
    btn.dataset.name = name;
    var dot = el("span", "dot");
    var label = el("span", "mono", name);
    var meta = el("span", "card-note");
    btn.appendChild(dot);
    btn.appendChild(label);
    btn.appendChild(meta);
    btn.addEventListener("click", function () {
      var found = streams.filter(function (p) { return p.name === name && !isRendition(p.name); })[0];
      if (!found) return;
      current = found;
      currentQuality = "";
      renderStreamList();
      refreshQualitySelect(found);
      playCurrent();
    });
    streamNodes[name] = { btn: btn, dot: dot, meta: meta };
    return btn;
  }

  function renderStreamList() {
    var shown = normalizeStreams(streams);
    var names = shown.map(function (p) { return p.name; });
    var order = names.join("\n");
    if (order !== streamOrder) {
      streamOrder = order;
      streamNodes = {};
      els.streamList.textContent = "";
      shown.forEach(function (p) {
        els.streamList.appendChild(buildStreamChip(p.name));
      });
    }
    shown.forEach(function (p) {
      var node = streamNodes[p.name];
      if (!node) return;
      var live = isLive(p);
      node.btn.setAttribute("aria-pressed", current && current.name === p.name ? "true" : "false");
      node.dot.className = "dot " + (live ? "dot-live" : "dot-idle");
      node.meta.textContent = live ? (p.readerCount || 0) + " menonton" : "offline";
    });

    els.streamList.setAttribute("aria-busy", "false");
    var liveCount = shown.filter(isLive).length;
    els.livePill.hidden = liveCount === 0;
    els.liveCount.textContent = liveCount + " live";

    if (!shown.length) {
      setOverlay("Belum ada stream", "Stream akan muncul di sini setelah encoder mulai mengirim.", true, true);
      els.playerInfo.textContent = "-";
    } else if (!current) {
      var wanted = pickArg();
      var pickedByUrl = wanted && shown.filter(function (p) { return p.name === wanted; })[0];
      var firstLive = pickedByUrl || shown.filter(isLive)[0] || shown[0];
      current = firstLive;
      renderStreamList();
      refreshQualitySelect(firstLive);
      playCurrent();
    }
  }

  function poll() {
    fetch("/api/streams", { cache: "no-store" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        streams = (data && data.items) || [];
        hideBanner();
        els.playerConn.textContent = "Terhubung";
        if (current) {
          var found = streams.filter(function (p) { return p.name === current.name && !isRendition(p.name); })[0];
          if (found) current = found;
        }
        if (!current && streams.length) {
          renderStreamList();
          return;
        }
        renderStreamList();
        if (current) {
          var live = isLive(current);
          var isPlaying = !els.video.paused && !els.video.ended && els.video.readyState > 0;
          if (live && !isPlaying && !loadingStream && !userPaused && !playbackDisabled) {
            playCurrent();
          } else if (!live && !loadingStream) {
            userPaused = false;
            if (hls || els.video.currentSrc || els.video.src) destroyPlayer();
            setOverlay("Stream offline", current.name + " sedang tidak live.", true, true);
            els.liveChip.hidden = true;
            els.playerConn.textContent = "Offline";
          }
          refreshQualitySelect(current);
        }
      })
      .catch(function (err) {
        els.playerConn.textContent = "Terputus";
        els.streamList.setAttribute("aria-busy", "false");
        showBanner("Gagal membaca daftar stream (" + err.message + "). Mencoba lagi...");
        if (!current) setOverlay("Daftar stream tidak tersedia", "Koneksi ke server gagal. Coba lagi.", true, true);
      });
  }

  function icon(name) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "icon");
    var use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", "/vendor/icons-sprite.svg#i-" + name);
    svg.appendChild(use);
    return svg;
  }

  function setIcon(btn, name) {
    btn.textContent = "";
    btn.appendChild(icon(name));
  }

  function updatePlayIcon() {
    var playing = !els.video.paused && !els.video.ended;
    els.playBtn.setAttribute("aria-label", playing ? "Jeda" : "Putar");
    setIcon(els.playBtn, playing ? "pause" : "play");
  }

  function updateMuteIcon() {
    var muted = els.video.muted || els.video.volume === 0;
    els.muteBtn.setAttribute("aria-label", muted ? "Nyalakan suara" : "Bisukan");
    setIcon(els.muteBtn, muted ? "volume-x" : "volume-2");
  }

  function updateFullscreen() {
    var active = document.fullscreenElement === els.video.parentElement;
    els.fullscreenBtn.setAttribute("aria-label", active ? "Keluar layar penuh" : "Layar penuh");
    els.fullscreenBtn.setAttribute("aria-pressed", active ? "true" : "false");
  }

  function copyShareLink() {
    var target = current
      ? location.origin + "/watch?stream=" + encodeURIComponent(current.name)
      : location.href;
    UI.copyText(target).then(function () {
      UI.toast("Tautan stream disalin", "ok");
    }).catch(function () {
      UI.toast("Tidak dapat menyalin tautan", "error");
    });
  }

  function init() {
    els = {
      video: $("video"),
      overlay: $("overlay"),
      overlayTitle: $("overlay-title"),
      overlayText: $("overlay-text"),
      playBtn: $("play-btn"),
      muteBtn: $("mute-btn"),
      volume: $("volume"),
      liveChip: $("live-chip"),
      qualitySelect: $("quality-select"),
      fullscreenBtn: $("fullscreen-btn"),
      streamList: $("stream-list"),
      livePill: $("live-pill"),
      liveCount: $("live-count"),
      playerInfo: $("player-info"),
      playerConn: $("player-conn"),
      banner: $("banner"),
      bannerText: $("banner-text"),
      bannerRetry: $("banner-retry"),
      unmuteBtn: $("unmute-btn"),
      copyLinkBtn: $("copy-link-btn"),
      overlayRetry: $("overlay-retry")
    };

    applyPlayerParams();
    if (els.streamList) els.streamList.appendChild(UI.skeletonRows(2, 3));
    if (!params().controls) els.playBtn.hidden = true;

    function retryPlayback() {
      playbackDisabled = false;
      userPaused = false;
      poll();
    }
    els.playBtn.addEventListener("click", function () {
      if (els.video.paused) {
        userPaused = false;
        if (playbackDisabled) {
          playbackDisabled = false;
          playCurrent();
          return;
        }
        snapToLive();
        els.video.play().catch(function () {});
      } else {
        userPaused = true;
        els.video.pause();
      }
    });
    els.video.addEventListener("playing", function () {
      if (activeOnPlaying) activeOnPlaying();
      updateUnmute();
    });
    els.video.addEventListener("play", function () {
      userPaused = false;
      updatePlayIcon();
      snapToLive();
      lockToLive(false);
      updateUnmute();
    });
    els.video.addEventListener("pause", function () {
      updatePlayIcon();
      updateUnmute();
    });
    els.video.addEventListener("seeking", function () { lockToLive(true); });
    els.video.addEventListener("seeked", function () { lockToLive(true); });
    els.video.addEventListener("ratechange", clampPlaybackRate);
    els.video.addEventListener("loadedmetadata", function () { lockToLive(true); });
    els.video.addEventListener("volumechange", function () {
      updateMuteIcon();
      els.volume.value = els.video.muted ? 0 : els.video.volume;
      updateUnmute();
    });
    els.muteBtn.addEventListener("click", function () {
      els.video.muted = !els.video.muted;
    });
    els.volume.addEventListener("input", function () {
      els.video.volume = Number(els.volume.value);
      els.video.muted = els.video.volume === 0;
    });
    els.qualitySelect.addEventListener("change", function () {
      currentQuality = els.qualitySelect.value;
      playCurrent();
    });
    els.fullscreenBtn.addEventListener("click", function () {
      var stage = els.video.parentElement;
      if (document.fullscreenElement) {
        document.exitFullscreen();
      } else if (stage.requestFullscreen) {
        var req = stage.requestFullscreen();
        if (req && req.catch) req.catch(function () {});
      }
    });
    document.addEventListener("fullscreenchange", updateFullscreen);
    els.bannerRetry.addEventListener("click", retryPlayback);
    if (els.overlayRetry) els.overlayRetry.addEventListener("click", retryPlayback);
    if (els.unmuteBtn) {
      els.unmuteBtn.addEventListener("click", function () {
        els.video.muted = false;
        if (els.video.volume === 0) els.video.volume = 1;
        updateUnmute();
      });
    }
    if (els.copyLinkBtn) els.copyLinkBtn.addEventListener("click", copyShareLink);

    document.addEventListener("keydown", function (ev) {
      var target = ev.target;
      var tag = target && target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || tag === "A" || (target && target.isContentEditable)) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key.toLowerCase() === "m") {
        ev.preventDefault();
        els.video.muted = !els.video.muted;
      } else if (ev.key.toLowerCase() === "f") {
        ev.preventDefault();
        els.fullscreenBtn.click();
      } else if (ev.key === " ") {
        ev.preventDefault();
        els.playBtn.click();
      }
    });

    updatePlayIcon();
    updateMuteIcon();
    updateFullscreen();

    fetch("/watch-config.json", { cache: "no-store" })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (cfg) { config = cfg; })
      .catch(function () { config = null; })
      .then(startPolling);
  }

  function startPolling() {
    poll();
    setInterval(function () {
      if (!document.hidden) poll();
    }, POLL_MS);
    setInterval(function () {
      if (!document.hidden) {
        lockToLive(false);
        updateUnmute();
      }
    }, 500);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        poll();
        lockToLive(false);
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
