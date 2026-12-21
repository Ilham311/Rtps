
(function () {
  "use strict";

  var POLL_MS = 3000;

  var config = null;
  var streams = [];
  var current = null;
  var currentQuality = "";
  var hls = null;
  var loadingStream = false;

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

  function setOverlay(title, text, show) {
    els.overlayTitle.textContent = title;
    els.overlayText.textContent = text;
    els.overlay.hidden = !show;
  }

  function showBanner(text) {
    els.banner.hidden = false;
    els.bannerText.textContent = text;
  }

  function hideBanner() {
    els.banner.hidden = true;
  }

  function destroyPlayer() {
    if (hls) {
      try { hls.destroy(); } catch (e) {}
      hls = null;
    }
    els.video.removeAttribute("src");
    els.video.load();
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
    if (els.video.setAttribute) {
      if (p.controls) els.video.setAttribute("controls", "");
      else els.video.removeAttribute("controls");
    }
    return p;
  }

  function playStream(pathName) {
    destroyPlayer();
    loadingStream = true;
    setOverlay("Loading stream", pathName, true);
    els.liveChip.hidden = true;
    var url = "/hls/" + encodeURI(pathName) + "/index.m3u8";
    var video = els.video;
    var p = params();

    function onPlaying() {
      loadingStream = false;
      setOverlay("", "", false);
      els.liveChip.hidden = false;
      els.playerConn.textContent = "Connected";
    }

    function onError(msg) {
      loadingStream = false;
      setOverlay("This stream cannot play", msg || "Try another quality, or wait for the stream to come online.", true);
      els.liveChip.hidden = true;
      els.playerConn.textContent = "Failed";
    }

    function start() {
      if (window.Hls && window.Hls.isSupported()) {
        attachHls(url, video, onError);
        return;
      }
      if (window.MediaSource || window.ManagedMediaSource) {
        loadHls().then(function () {
          if (window.Hls && window.Hls.isSupported()) {
            attachHls(url, video, onError);
          } else {
            nativePlay();
          }
        }).catch(function () {
          nativePlay();
        });
        return;
      }
      nativePlay();
    }

    function nativePlay() {
      if (!video.canPlayType("application/vnd.apple.mpegurl")) {
        onError("This browser does not support HLS.");
        return;
      }
      video.src = url;
      video.addEventListener("loadedmetadata", function () {
        if (p.autoplay) video.play().catch(function () {});
      }, { once: true });
      video.addEventListener("error", function () {
        onError("This browser cannot play this HLS stream.");
      }, { once: true });
    }

    fetch("/api/rtps/playback", { cache: "no-store", credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : { playback: true }; })
      .catch(function () { return { playback: true }; })
      .then(function (d) {
        if (d && d.playback === false) {
          loadingStream = false;
          setOverlay("Playback is off", "The operator has turned off public playback. Check back soon.", true);
          els.liveChip.hidden = true;
          els.playerConn.textContent = "Disabled";
          return;
        }
        start();
      });

    video.addEventListener("playing", onPlaying, { once: true });
  }

  var hlsLoader = null;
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
    hls = new window.Hls({
      liveSyncDurationCount: 2,
      lowLatencyMode: config && config.hls_variant === "lowLatency",
      enableWorker: true
    });
    hls.loadSource(url);
    hls.attachMedia(video);
    hls.on(window.Hls.Events.MANIFEST_PARSED, function () {
      video.play().catch(function () {});
    });
    hls.on(window.Hls.Events.ERROR, function (_evt, data) {
      if (data && data.fatal) {
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && data.details === window.Hls.ErrorDetails.MANIFEST_LOAD_ERROR) {
          onError("Playlist HLS belum tersedia.");
        } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
        } else {
          onError("Koneksi HLS terputus.");
        }
      }
    });
  }

  function refreshQualitySelect(stream) {
    var select = els.qualitySelect;
    select.textContent = "";
    if (!stream || !config || !config.profiles || !config.profiles.length) {
      select.hidden = true;
      return;
    }
    var liveRenditions = streams.filter(function (p) {
      return p.name.indexOf(stream.name + "_") === 0 && isRendition(p.name) && isLive(p);
    });
    var profiles = config.profiles.filter(function (prof) {
      return liveRenditions.some(function (p) { return p.name === stream.name + "_" + prof; });
    });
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
    var q = currentQuality;
    if (q && !streams.some(function (p) { return p.name === current.name + "_" + q && isLive(p); })) {
      q = "";
      currentQuality = "";
    }
    playStream(sourcePath(current.name, q));
    var label = current.name + (q ? " (" + q + ")" : "");
    els.playerInfo.textContent = label;
  }

  function renderStreamList() {
    var list = els.streamList;
    list.textContent = "";
    var originals = streams
      .filter(function (p) { return !isRendition(p.name); })
      .filter(function (p, i, arr) {
        var liveNames = arr.filter(function (q) { return q.name.split("/").pop() === p.name.split("/").pop() && isLive(q); });
        if (liveNames.length) return isLive(p);
        return arr.findIndex(function (q) { return q.name.split("/").pop() === p.name.split("/").pop(); }) === i;
      });
    originals.forEach(function (p) {
      var live = isLive(p);
      var btn = el("button", "stream-chip");
      btn.type = "button";
      btn.setAttribute("aria-pressed", current && current.name === p.name ? "true" : "false");
      var dot = el("span", "dot " + (live ? "dot-live" : ""));
      dot.style.color = live ? "var(--live-text)" : "var(--faint)";
      btn.appendChild(dot);
      btn.appendChild(el("span", "mono", p.name));
      btn.appendChild(el("span", "card-note", live ? (p.readerCount || 0) + " watching" : "offline"));
      btn.addEventListener("click", function () {
        current = p;
        currentQuality = "";
        renderStreamList();
        refreshQualitySelect(p);
        playCurrent();
      });
      list.appendChild(btn);
    });

    var liveCount = originals.filter(isLive).length;
    els.livePill.hidden = liveCount === 0;
    els.liveCount.textContent = liveCount + " live";

    if (!originals.length) {
      setOverlay("No streams yet", "Streams appear here as soon as they go live.", true);
      els.playerInfo.textContent = "-";
    } else if (!current) {
      var wanted = pickArg();
      var pickedByUrl = wanted && originals.filter(function (p) { return p.name === wanted; })[0];
      var firstLive = pickedByUrl || originals.filter(isLive)[0] || originals[0];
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
        els.playerConn.textContent = "Connected";
        var prevCurrentName = current ? current.name : null;
        if (prevCurrentName) {
          var found = streams.filter(function (p) { return p.name === prevCurrentName && !isRendition(p.name); })[0];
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
          if (live && !isPlaying && !loadingStream) {
            playCurrent();
          } else if (!live && !loadingStream) {
            setOverlay("Stream offline", current.name + " sedang tidak live.", true);
            els.liveChip.hidden = true;
            els.playerConn.textContent = "Offline";
          }
          refreshQualitySelect(current);
        }
      })
      .catch(function (err) {
        els.playerConn.textContent = "Terputus";
        showBanner("Could not read the stream list (" + err.message + "). Retrying...");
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
      bannerRetry: $("banner-retry")
    };

    applyPlayerParams();
    if (!params().controls) {
      els.playBtn.hidden = true;
    }

    els.playBtn.addEventListener("click", function () {
      if (els.video.paused) {
        els.video.play().catch(function () {});
      } else {
        els.video.pause();
      }
    });
    els.video.addEventListener("play", updatePlayIcon);
    els.video.addEventListener("pause", updatePlayIcon);
    els.video.addEventListener("volumechange", function () {
      updateMuteIcon();
      els.volume.value = els.video.muted ? 0 : els.video.volume;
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
        stage.requestFullscreen();
      }
    });
    els.bannerRetry.addEventListener("click", function () {
      poll();
    });

    updatePlayIcon();
    updateMuteIcon();

    fetch("/config.json", { cache: "no-store" })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (cfg) { config = cfg; })
      .catch(function () { config = null; })
      .then(function () {
        startPolling();
      });
  }

  function startPolling() {
    poll();
    setInterval(function () {
      if (!document.hidden) poll();
    }, POLL_MS);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) poll();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
