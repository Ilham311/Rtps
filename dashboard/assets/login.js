(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }

  var form, userInput, passInput, submitBtn, errorBox, statusText, toggleBtn, eyeIcon;
  var liveCard, livePill, liveCount, liveText, liveList;
  var profiles = [];
  var busy = false;

  function setError(message) {
    if (!message) {
      errorBox.hidden = true;
      errorBox.textContent = "";
      return;
    }
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function setBusy(on) {
    busy = on;
    submitBtn.classList.toggle("is-loading", on);
    submitBtn.disabled = on;
    userInput.disabled = on;
    passInput.disabled = on;
    submitBtn.querySelector(".login-submit-label").textContent = on ? "Memeriksa..." : "Masuk";
  }

  function markField(wrapId, bad) {
    var wrap = $(wrapId);
    if (!wrap) return;
    wrap.classList.toggle("field-invalid", !!bad);
    var input = wrap.querySelector("input");
    if (input) input.setAttribute("aria-invalid", bad ? "true" : "false");
  }

  function safeNext() {
    var next = new URLSearchParams(location.search).get("next");
    if (!next) return "/";
    if (next.charAt(0) !== "/" || next.charAt(1) === "/") return "/";
    if (next.indexOf("\\") !== -1) return "/";
    return next;
  }

  function submit(ev) {
    ev.preventDefault();
    if (busy) return;
    setError("");
    var user = userInput.value.trim();
    var pass = passInput.value;
    markField("field-user", !user);
    markField("field-pass", !pass);
    if (!user || !pass) {
      setError("Isi nama pengguna dan kata sandi.");
      (user ? passInput : userInput).focus();
      return;
    }
    setBusy(true);
    fetch("/api/rtps/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ user: user, pass: pass })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        return { ok: res.ok, status: res.status, data: data };
      });
    }).then(function (r) {
      if (r.ok && r.data && r.data.ok) {
        setBusy(false);
        submitBtn.querySelector(".login-submit-label").textContent = "Berhasil";
        window.location.replace(safeNext());
        return;
      }
      setBusy(false);
      markField("field-user", r.status === 401);
      markField("field-pass", true);
      if (r.status === 401) setError("Nama pengguna atau kata sandi salah.");
      else if (r.status === 403) setError("Permintaan lintas origin ditolak.");
      else if (r.status === 429) {
        var wait = r.data && r.data.retryAfter ? r.data.retryAfter : 600;
        setError("Terlalu banyak percobaan. Coba lagi dalam " + Math.ceil(wait / 60) + " menit.");
      } else setError("Gagal masuk. Coba lagi.");
      passInput.select();
    }).catch(function () {
      setBusy(false);
      setError("Tidak dapat menghubungi server. Periksa koneksi lalu coba lagi.");
    });
  }

  function togglePassword() {
    var show = passInput.type === "password";
    passInput.type = show ? "text" : "password";
    toggleBtn.setAttribute("aria-pressed", show ? "true" : "false");
    toggleBtn.setAttribute("aria-label", show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi");
    if (eyeIcon) eyeIcon.setAttribute("href", "/vendor/icons-sprite.svg#i-" + (show ? "eye-off" : "eye"));
    passInput.focus();
  }

  function probeSession() {
    fetch("/api/rtps/session", { cache: "no-store", credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) {
          statusText.textContent = "Sesi tidak diketahui";
          return;
        }
        if (!d.authEnabled) {
          statusText.textContent = "Auth nonaktif";
          return;
        }
        if (d.authenticated) {
          statusText.textContent = "Sesi aktif sebagai " + (d.user || "admin");
          window.location.replace(safeNext());
          return;
        }
        statusText.textContent = "Belum masuk";
      })
      .catch(function () {
        statusText.textContent = "Server tidak terjangkau";
      });
  }

  function isRendition(name) {
    for (var i = 0; i < profiles.length; i++) {
      if (name.slice(-profiles[i].length - 1) === "_" + profiles[i]) return true;
    }
    return false;
  }

  function loadProfiles() {
    return fetch("/watch-config.json", { cache: "no-store", credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (c) { profiles = (c && c.profiles) || []; })
      .catch(function () { profiles = []; });
  }

  function updateLiveStatus() {
    if (!liveCard) return;
    fetch("/api/rtps/status", { cache: "no-store", credentials: "same-origin" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        var items = (data && data.items) || [];
        var online = items.filter(function (item) { return !!item.online; });
        var live = online.filter(function (item) { return !isRendition(item.name); });
        var readers = online.reduce(function (sum, item) { return sum + (item.readers || 0); }, 0);
        liveList.textContent = "";
        if (!live.length) {
          liveCard.classList.remove("is-live");
          livePill.textContent = "Standby";
          liveCount.textContent = "0 live";
          liveText.textContent = "Belum ada stream yang sedang live.";
          return;
        }
        liveCard.classList.add("is-live");
        livePill.textContent = "On air";
        liveCount.textContent = live.length + " live";
        liveText.textContent = readers + " penonton aktif";
        live.slice(0, 4).forEach(function (item) {
          var row = document.createElement("div");
          row.className = "login-live-item";
          var name = document.createElement("span");
          name.className = "mono";
          name.textContent = item.name;
          var meta = document.createElement("span");
          meta.className = "card-note";
          meta.textContent = (item.readers || 0) + " menonton";
          row.appendChild(name);
          row.appendChild(meta);
          liveList.appendChild(row);
        });
        if (live.length > 4) {
          var more = document.createElement("span");
          more.className = "card-note";
          more.textContent = "+" + (live.length - 4) + " stream lain";
          liveList.appendChild(more);
        }
      })
      .catch(function () {
        liveCard.classList.remove("is-live");
        livePill.textContent = "Status";
        liveCount.textContent = "Tidak tersedia";
        liveText.textContent = "Telemetri server tidak dapat dibaca.";
        liveList.textContent = "";
      });
  }

  function init() {
    form = $("login-form");
    userInput = $("login-user");
    passInput = $("login-pass");
    submitBtn = $("login-submit");
    errorBox = $("login-error");
    statusText = $("login-status");
    toggleBtn = $("toggle-pass");
    eyeIcon = $("eye-icon");
    liveCard = $("login-side-card");
    livePill = $("login-live-pill");
    liveCount = $("login-live-count");
    liveText = $("login-live-text");
    liveList = $("login-live-list");
    if (!form) return;
    form.addEventListener("submit", submit);
    toggleBtn.addEventListener("click", togglePassword);
    [userInput, passInput].forEach(function (el) {
      el.addEventListener("input", function () {
        markField("field-user", false);
        markField("field-pass", false);
        setError("");
      });
    });
    probeSession();
    loadProfiles().then(updateLiveStatus);
    setInterval(function () {
      if (!document.hidden) updateLiveStatus();
    }, 5000);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) updateLiveStatus();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
