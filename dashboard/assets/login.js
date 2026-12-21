(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }

  var form, userInput, passInput, submitBtn, errorBox, statusText, toggleBtn, eyeIcon;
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
      markField("field-pass", true);
      if (r.status === 401) setError("Nama pengguna atau kata sandi salah.");
      else if (r.status === 403) setError("Permintaan lintas origin ditolak.");
      else setError("Gagal masuk. Coba lagi.");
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

  function init() {
    form = $("login-form");
    userInput = $("login-user");
    passInput = $("login-pass");
    submitBtn = $("login-submit");
    errorBox = $("login-error");
    statusText = $("login-status");
    toggleBtn = $("toggle-pass");
    eyeIcon = $("eye-icon");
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
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
