
(function () {
  "use strict";

  var LABELS = {
    APP: { group: "general", label: "Aplikasi", hint: "Prefix path untuk publish, misalnya live/demo." },
    RTMP_PORT: { group: "general", label: "Port RTMP publik", hint: "Kosong mengikuti RAILWAY_TCP_APPLICATION_PORT, lalu 1935." },
    HLS_VARIANT: { group: "general", label: "Varian HLS", type: "select", options: ["lowLatency", "fmp4", "mpegts"] },
    PUBLIC_RTMP_URL: { group: "general", label: "URL RTMP publik", hint: "Opsional, misalnya rtmp://stream.contoh.com:1935." },
    STREAM_KEY: { group: "security", label: "Stream key", secret: true, hint: "Kosong menonaktifkan autentikasi publish." },
    DASHBOARD_USER: { group: "security", label: "Pengguna dashboard", hint: "Dengan password, mengaktifkan halaman /login." },
    DASHBOARD_PASS: { group: "security", label: "Kata sandi dashboard", secret: true },
    RTMPS_ENABLE: { group: "security", type: "toggle", label: "RTMPS" },
    RTMPS_CERT_DAYS: { group: "security", label: "Masa sertifikat (hari)" },
    AUTO_SECRETS: { group: "security", type: "toggle", label: "Buat secret otomatis", hint: "Boot pertama mengisi stream key acak dan login dashboard bila kosong." },
    TRANSCODE_ENABLE: { group: "transcode", type: "toggle", label: "Bitrate adaptif" },
    TRANSCODE_PROFILES: { group: "transcode", label: "Rendisi", hint: "nama:lebar:tinggi:kbps, dipisahkan koma." },
    TRANSCODE_PRESET: { group: "transcode", type: "select", options: ["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow", "slower", "veryslow"] },
    TRANSCODE_TUNE: { group: "transcode", type: "select", options: ["zerolatency", "film", "animation", "grain", "stillimage", "fastdecode", "none"] },
    TRANSCODE_AUDIO_KBPS: { group: "transcode", label: "Audio kbps" },
    TRANSCODE_GOP: { group: "transcode", label: "Ukuran GOP", hint: "Interval keyframe dalam frame." },
    RECORD_ENABLE: { group: "recording", type: "toggle", label: "Rekaman" },
    RECORD_FORMAT: { group: "recording", type: "select", options: ["fmp4", "mpegts"] },
    RECORD_SEGMENT: { group: "recording", label: "Durasi segmen" },
    RECORD_DELETE_AFTER: { group: "recording", label: "Hapus setelah", hint: "0s menyimpan file selamanya." },
    RECORD_PATH: { group: "recording", label: "Path rekaman" },
    HLS_SEGMENT_DURATION: { group: "advanced", label: "Durasi segmen HLS" },
    HLS_SEGMENT_COUNT: { group: "advanced", label: "Jumlah segmen HLS" },
    HLS_PART_DURATION: { group: "advanced", label: "Durasi part HLS", hint: "Part minimum LL-HLS, misalnya 200ms. Lebih kecil berarti latensi lebih rendah." },
    HLS_SEGMENT_MAX_SIZE: { group: "advanced", label: "Ukuran maksimum segmen", hint: "Batas RAM per segmen, misalnya 50M." },
    HLS_DIRECTORY: { group: "advanced", label: "Direktori HLS", hint: "Kosong menyimpan segmen di RAM. Path absolut memindahkannya ke disk." },
    HLS_ALWAYS_REMUX: { group: "advanced", type: "toggle", label: "Selalu remux HLS" },
    HLS_ALLOW_ORIGINS: { group: "advanced", label: "Origin HLS yang diizinkan" },
    PATH_MAX_READERS: { group: "advanced", label: "Maksimum penonton per path" },
    READ_TIMEOUT: { group: "advanced", label: "Read timeout" },
    WRITE_QUEUE_SIZE: { group: "advanced", label: "Ukuran write queue" },
    METRICS_ENABLE: { group: "advanced", type: "toggle", label: "Endpoint metrics" },
    HOOK_ONLINE: { group: "advanced", label: "Hook: online", hint: "Perintah yang dijalankan saat stream tersedia." },
    HOOK_UNAVAILABLE: { group: "advanced", label: "Hook: offline" },
    HOOK_READ: { group: "advanced", label: "Hook: read" },
    HOOK_UNREAD: { group: "advanced", label: "Hook: unread" }
  };

  var GROUP_LABELS = {
    general: "Umum",
    security: "Keamanan",
    transcode: "Bitrate adaptif",
    recording: "Rekaman",
    advanced: "Lanjutan"
  };

  var NEXT_STREAM_KEYS = {
    TRANSCODE_PROFILES: 1, TRANSCODE_PRESET: 1, TRANSCODE_TUNE: 1,
    TRANSCODE_AUDIO_KBPS: 1, TRANSCODE_GOP: 1
  };
  var RESTART_KEYS = {};
  Object.keys(LABELS).forEach(function (key) {
    if (!NEXT_STREAM_KEYS[key]) RESTART_KEYS[key] = 1;
  });

  var UI = window.RtpsUI;
  var config = null;
  var values = {};
  var original = {};
  var fileLines = [];
  var meta = {};
  var activeGroup = "general";
  var searchQuery = "";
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
    if (els.reset) els.reset.disabled = !dirty || !meta.editable;
    if (els.tabs) {
      els.tabs.querySelectorAll(".tab").forEach(function (t) {
        var g = t.dataset.group;
        var groupDirty = Object.keys(LABELS).some(function (k) {
          return LABELS[k].group === g && values[k] !== original[k];
        });
        t.classList.toggle("is-dirty", groupDirty);
      });
    }
    if (els.restartNotice) {
      var changed = Object.keys(values).filter(function (k) {
        return RESTART_KEYS[k] && values[k] !== original[k];
      });
      if (changed.length) {
        els.restartNotice.hidden = false;
        els.restartNotice.textContent = changed.length + " perubahan perlu restart service untuk berlaku: " + changed.join(", ");
      } else {
        els.restartNotice.hidden = true;
        els.restartNotice.textContent = "";
      }
    }
  }

  var currentErrors = {};

  function validateValue(key, value) {
    var flags = ["TRANSCODE_ENABLE", "RTMPS_ENABLE", "HLS_ALWAYS_REMUX", "RECORD_ENABLE", "METRICS_ENABLE", "AUTO_SECRETS"];
    var durs = ["HLS_SEGMENT_DURATION", "HLS_PART_DURATION", "READ_TIMEOUT", "RECORD_SEGMENT", "RECORD_DELETE_AFTER"];
    var nums = ["HLS_SEGMENT_COUNT", "PATH_MAX_READERS", "WRITE_QUEUE_SIZE"];
    if (flags.indexOf(key) !== -1 && !/^[01]$/.test(value)) return key + " harus 0 atau 1";
    if (key === "RTMP_PORT" && value !== "" && !(/^[0-9]{1,5}$/.test(value) && Number(value) >= 1 && Number(value) <= 65535)) return "Port RTMP tidak valid";
    if (key === "APP" && !/^[A-Za-z0-9_-]{1,32}$/.test(value)) return "Nama aplikasi tidak valid";
    if (key === "HLS_VARIANT" && ["mpegts", "fmp4", "lowLatency"].indexOf(value) === -1) return "Varian HLS tidak valid";
    if (key === "RTMPS_CERT_DAYS" && !/^[0-9]{1,5}$/.test(value)) return "Masa sertifikat harus angka";
    if (durs.indexOf(key) !== -1 && !/^([0-9]{1,6}(ms|s|m|h))?$/.test(value)) return "Durasi tidak valid";
    if (key === "HLS_SEGMENT_COUNT" && !/^[0-9]{1,3}$/.test(value)) return "Jumlah segmen harus 1-3 angka";
    if ((key === "PATH_MAX_READERS" || key === "WRITE_QUEUE_SIZE") && !/^[0-9]{1,6}$/.test(value)) return "Harus berupa angka";
    if (key === "HLS_SEGMENT_MAX_SIZE" && !/^[0-9]{1,5}[KMGT]?$/.test(value)) return "Ukuran tidak valid";
    if (key === "HLS_DIRECTORY" && value !== "" && value.charAt(0) !== "/") return "Harus path absolut atau kosong";
    if (key === "RECORD_PATH" && value.charAt(0) !== "/") return "Harus path absolut";
    if (key === "RECORD_FORMAT" && ["fmp4", "mpegts"].indexOf(value) === -1) return "Format rekaman tidak valid";
    if (key === "HLS_ALLOW_ORIGINS" && !/^(\*|[A-Za-z0-9*._:/-]+(,[A-Za-z0-9*._:/-]+)*)$/.test(value)) return "Origin tidak valid";
    if (key === "STREAM_KEY" && value !== "" && value !== "***" && !/^[A-Za-z0-9_-]{4,64}$/.test(value)) return "Stream key harus 4-64 karakter";
    if (key === "DASHBOARD_USER" && value !== "" && !/^[A-Za-z0-9_.-]{1,32}$/.test(value)) return "Nama pengguna tidak valid";
    if (key === "DASHBOARD_PASS" && value !== "" && value !== "***" && !/^[A-Za-z0-9_.!@#%^&*+=:-]{1,128}$/.test(value)) return "Kata sandi tidak valid";
    if (key === "PUBLIC_RTMP_URL" && value !== "" && !/^(rtmps?):\/\/[A-Za-z0-9._-]+(:[0-9]{1,5})?\/?$/.test(value)) return "URL RTMP tidak valid";
    if (key === "TRANSCODE_PRESET" && value !== "" && ["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow", "slower", "veryslow"].indexOf(value) === -1) return "Preset tidak valid";
    if (key === "TRANSCODE_TUNE" && value !== "" && ["zerolatency", "film", "animation", "grain", "stillimage", "fastdecode", "none"].indexOf(value) === -1) return "Tune tidak valid";
    if (key === "TRANSCODE_AUDIO_KBPS" && value !== "" && !/^[0-9]{2,4}$/.test(value)) return "Audio kbps harus 2-4 angka";
    if (key === "TRANSCODE_GOP" && value !== "" && !/^[0-9]{1,4}$/.test(value)) return "GOP harus 1-4 angka";
    if (key === "TRANSCODE_PROFILES" && value !== "") {
      var part = "[A-Za-z0-9-]+:[0-9]{2,5}:[0-9]{2,5}:[0-9]{2,6}";
      if (!new RegExp("^" + part + "(," + part + "){0,4}$").test(value)) return "Format rendisi tidak valid";
    }
    if (["HOOK_ONLINE", "HOOK_UNAVAILABLE", "HOOK_READ", "HOOK_UNREAD"].indexOf(key) !== -1 && value.indexOf('"') !== -1) return "Tanda kutip ganda tidak diizinkan";
    return null;
  }

  function collectErrors() {
    var present = {};
    fileLines.forEach(function (l) { if (l.key) present[l.key] = 1; });
    var errors = {};
    Object.keys(LABELS).forEach(function (k) {
      var v = values[k];
      if (v === "" && !present[k]) return;
      var msg = validateValue(k, v);
      if (msg) errors[k] = msg;
    });
    var user = values.DASHBOARD_USER || "";
    var pass = values.DASHBOARD_PASS || "";
    if ((user && !pass) || (!user && pass)) errors.DASHBOARD_PASS = "Pengguna dan kata sandi dashboard harus diisi bersamaan";
    if (values.TRANSCODE_ENABLE === "1" && !values.TRANSCODE_PROFILES) errors.TRANSCODE_PROFILES = "Rendisi wajib saat bitrate adaptif aktif";
    return errors;
  }

  function applyFieldErrors(errors) {
    Object.keys(LABELS).forEach(function (k) {
      var wrap = document.querySelector('.field[data-key="' + k + '"]');
      if (!wrap) return;
      var input = wrap.querySelector("input, select");
      var errorNode = wrap.querySelector(".field-error");
      var msg = errors[k] || "";
      wrap.classList.toggle("field-invalid", !!msg);
      if (input) input.setAttribute("aria-invalid", msg ? "true" : "false");
      if (errorNode) {
        errorNode.textContent = msg;
        errorNode.hidden = !msg;
      }
    });
  }

  function showErrors(errors) {
    currentErrors = errors;
    applyFieldErrors(errors);
    var box = els.formErrors;
    if (!box) return;
    box.textContent = "";
    var keys = Object.keys(errors);
    if (!keys.length) {
      box.hidden = true;
      return;
    }
    box.appendChild(el("h3", null, "Ada " + keys.length + " masalah pada konfigurasi"));
    var ul = el("ul");
    keys.forEach(function (k) {
      var li = el("li");
      var a = el("a", null, (LABELS[k] ? LABELS[k].label : k) + ": " + errors[k]);
      a.href = "#f-" + k;
      a.addEventListener("click", function (ev) {
        ev.preventDefault();
        var group = LABELS[k] ? LABELS[k].group : activeGroup;
        if (activeGroup !== group || searchQuery) {
          activeGroup = group;
          searchQuery = "";
          if (els.search) els.search.value = "";
          selectGroup(group);
        }
        var target = document.getElementById("f-" + k);
        if (target) {
          target.focus();
          if (target.scrollIntoView) target.scrollIntoView({ block: "center" });
        }
      });
      li.appendChild(a);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    box.hidden = false;
  }

  function isTyping(target) {
    if (!target) return false;
    var tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  function openConfigShortcuts() {
    var list = el("ul", "shortcut-list");
    [
      ["Ctrl / Cmd K", "Buka command palette"],
      ["Ctrl / Cmd S", "Simpan perubahan"],
      ["/", "Fokus ke pencarian setting"],
      ["?", "Tampilkan daftar shortcut"],
      ["Esc", "Tutup dialog atau palette"]
    ].forEach(function (pair) {
      var li = el("li");
      li.appendChild(el("span", null, pair[1]));
      li.appendChild(el("kbd", "kbd", pair[0]));
      list.appendChild(li);
    });
    UI.infoDialog({ title: "Shortcut keyboard", message: "Shortcut aktif saat fokus tidak berada di input.", content: list });
  }

  function openConfigPalette() {
    var items = [
      { group: "Navigasi", label: "Dashboard", description: "Buka halaman utama", href: "/" },
      { group: "Navigasi", label: "Config", description: "Halaman konfigurasi", href: "/config" },
      { group: "Navigasi", label: "Watch", description: "Buka halaman tonton", href: "/watch" },
      { group: "Aksi", label: "Fokus pencarian setting", shortcut: "/", onSelect: function () { if (els.search) { els.search.focus(); els.search.select(); } } },
      { group: "Aksi", label: "Simpan perubahan", shortcut: "Ctrl S", onSelect: function () { if (!els.save.disabled) save(); } },
      { group: "Aksi", label: "Reset perubahan", onSelect: resetChanges },
      { group: "Aksi", label: "Muat ulang runtime", onSelect: loadRuntime },
      { group: "Aksi", label: "Lihat shortcut keyboard", shortcut: "?", onSelect: openConfigShortcuts }
    ];
    Object.keys(LABELS).forEach(function (key) {
      var spec = LABELS[key];
      items.push({
        group: "Setting",
        label: spec.label || key,
        description: key + " / " + (GROUP_LABELS[spec.group] || spec.group),
        onSelect: function () {
          activeGroup = spec.group;
          searchQuery = "";
          if (els.search) els.search.value = "";
          selectGroup(spec.group);
          var node = document.getElementById("f-" + key);
          if (node) {
            node.focus();
            if (node.scrollIntoView) node.scrollIntoView({ block: "center" });
          }
        }
      });
    });
    UI.commandPalette({ items: items, placeholder: "Cari setting atau aksi..." });
  }

  function field(key) {
    var spec = LABELS[key] || { group: "advanced", label: key };
    var wrap = el("div", "field");
    wrap.dataset.key = key;
    var id = "f-" + key;
    var label = el("label", null, spec.label);
    label.htmlFor = id;
    label.id = "l-" + key;
    wrap.appendChild(label);

    var input;
    if (spec.type === "select") {
      input = el("select");
      spec.options.forEach(function (opt) {
        var o = el("option", null, opt);
        o.value = opt;
        input.appendChild(o);
      });
      input.value = values[key] || spec.options[0];
      wrap.appendChild(input);
    } else if (spec.type === "toggle") {
      input = el("button", "switch", "");
      input.type = "button";
      input.setAttribute("role", "switch");
      input.setAttribute("aria-labelledby", label.id);
      var on = values[key] === "1" || values[key] === "true";
      input.setAttribute("aria-checked", on ? "true" : "false");
      input.appendChild(el("span", "switch-knob"));
      input.addEventListener("click", function () {
        var next = input.getAttribute("aria-checked") !== "true";
        input.setAttribute("aria-checked", next ? "true" : "false");
        values[key] = next ? "1" : "0";
        syncDirty();
      });
      wrap.appendChild(input);
    } else {
      input = el("input");
      input.type = spec.secret ? "password" : "text";
      input.value = values[key] || "";
      input.spellcheck = false;
      input.autocapitalize = "none";
      if (spec.secret) input.autocomplete = "new-password";
      if (/^(RTMP_PORT|RTMPS_CERT_DAYS|HLS_SEGMENT_COUNT|PATH_MAX_READERS|WRITE_QUEUE_SIZE|TRANSCODE_AUDIO_KBPS|TRANSCODE_GOP)$/.test(key)) {
        input.inputMode = "numeric";
      }
      wrap.appendChild(input);
    }
    input.id = id;
    if (spec.hint) wrap.appendChild(el("span", "hint", spec.hint));
    if (RESTART_KEYS[key]) {
      wrap.appendChild(el("span", "hint field-flag", "Perlu restart"));
    } else if (NEXT_STREAM_KEYS[key]) {
      wrap.appendChild(el("span", "hint field-flag", "Stream berikutnya"));
    }
    var errorNode = el("p", "field-error");
    errorNode.id = "e-" + key;
    errorNode.hidden = true;
    wrap.appendChild(errorNode);
    input.setAttribute("aria-describedby", errorNode.id);

    function checkField() {
      var msg = validateValue(key, values[key]);
      wrap.classList.toggle("field-invalid", !!msg);
      input.setAttribute("aria-invalid", msg ? "true" : "false");
      errorNode.textContent = msg || "";
      errorNode.hidden = !msg;
      if (msg) currentErrors[key] = msg;
      else delete currentErrors[key];
      return msg;
    }

    if (spec.type !== "toggle") {
      input.addEventListener("input", function () {
        values[key] = input.value;
        if (wrap.classList.contains("field-invalid")) checkField();
        syncDirty();
      });
      input.addEventListener("change", function () {
        values[key] = input.value;
        if (wrap.classList.contains("field-invalid")) checkField();
        syncDirty();
      });
      input.addEventListener("blur", checkField);
    }
    return wrap;
  }

  function groupMatches(key) {
    if (!searchQuery) return LABELS[key].group === activeGroup;
    var hay = (key + " " + (LABELS[key].label || "") + " " + (LABELS[key].hint || "")).toLowerCase();
    return hay.indexOf(searchQuery) !== -1;
  }

  function renderGroups() {
    var box = els.groups;
    box.textContent = "";
    box.classList.remove("tab-panel");
    void box.offsetWidth;
    box.classList.add("tab-panel");
    var grid = el("div", "form-grid");
    Object.keys(LABELS).forEach(function (key) {
      if (!groupMatches(key)) return;
      grid.appendChild(field(key));
    });
    if (!grid.children.length) {
      box.appendChild(UI.emptyState({
        icon: "search",
        title: searchQuery ? "Tidak ada setting yang cocok" : "Tidak ada setting",
        description: searchQuery ? "Coba kata kunci lain." : "Bagian ini tidak memiliki setting.",
        actionLabel: searchQuery ? "Hapus pencarian" : null,
        onAction: searchQuery ? function () {
          searchQuery = "";
          if (els.search) els.search.value = "";
          renderGroups();
        } : null,
        compact: true
      }));
      els.groups.setAttribute("aria-busy", "false");
      return;
    }
    var fieldset = el("fieldset", "field-group");
    fieldset.appendChild(el("legend", "group-legend", searchQuery ? "Hasil pencarian" : (GROUP_LABELS[activeGroup] || activeGroup)));
    fieldset.appendChild(grid);
    box.appendChild(fieldset);
    applyFieldErrors(currentErrors);
    els.groups.setAttribute("aria-busy", "false");
  }

  function selectGroup(group) {
    activeGroup = group;
    searchQuery = "";
    if (els.search) els.search.value = "";
    els.tabs.querySelectorAll(".tab").forEach(function (t) {
      t.setAttribute("aria-selected", t.dataset.group === group ? "true" : "false");
    });
    UI.syncTabs(els.tabs);
    renderGroups();
  }

  function resetChanges() {
    values = JSON.parse(JSON.stringify(original));
    showErrors({});
    renderRaw();
    renderGroups();
    syncDirty();
    if (els.status) setStatus(els.status, "Perubahan dibatalkan.");
  }

  function writeFile(nextLines) {
    return fetch("/api/rtps/config", {
      method: "PUT",
      headers: { "Content-Type": "text/plain" },
      body: nextLines.join("\n") + "\n",
      credentials: "same-origin"
    }).then(function (res) {
      if (!res.ok) {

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
    var errors = collectErrors();
    if (Object.keys(errors).length) {
      showErrors(errors);
      if (els.formErrors) els.formErrors.focus();
      setStatus(els.status, "Perbaiki " + Object.keys(errors).length + " field sebelum menyimpan.", "live");
      return;
    }
    showErrors({});
    els.save.disabled = true;
    UI.setBusy(els.save, true);
    setStatus(els.status, "Menyimpan...");

    var restart = Object.keys(values).filter(function (k) {
      return RESTART_KEYS[k] && values[k] !== original[k];
    });
    writeFile(mergedLines()).then(function (text) {
      fileLines = parseFile(text);
      buildValues();
      renderRaw();
      renderGroups();
      syncDirty();
      UI.setBusy(els.save, false);
      setStatus(els.status, restart.length
        ? "Tersimpan. Restart service untuk menerapkan " + restart.length + " perubahan."
        : "Tersimpan. Perubahan transcode berlaku untuk stream berikutnya.", "ok");
      UI.toast(restart.length ? "Konfigurasi disimpan, restart diperlukan" : "Konfigurasi disimpan", "ok");
    }).catch(function (err) {
      els.save.disabled = false;
      UI.setBusy(els.save, false);
      setStatus(els.status, "Gagal menyimpan: " + err.message, "live");
      UI.toast("Gagal menyimpan config", "error");
    });
  }

  function renderRaw() {
    els.raw.value = fileLines.map(function (l) {
      return l.key ? l.key + "=" + l.value : l.raw;
    }).join("\n");
  }

  function saveRaw() {
    var lines = els.raw.value.replace(/\r/g, "").split("\n");
    els.rawSave.disabled = true;
    UI.setBusy(els.rawSave, true);
    setStatus(els.rawStatus, "Menyimpan...");
    writeFile(lines).then(function (text) {
      fileLines = parseFile(text);
      buildValues();
      renderRaw();
      renderGroups();
      syncDirty();
      setStatus(els.rawStatus, "Tersimpan. Restart service untuk menerapkan perubahan.", "ok");
      UI.toast("File config disimpan", "ok");
    }).catch(function (err) {
      setStatus(els.rawStatus, "Gagal menyimpan: " + err.message, "live");
      UI.toast("Gagal menyimpan file config", "error");
    }).then(function () {
      els.rawSave.disabled = !meta.editable;
      UI.setBusy(els.rawSave, false);
    });
  }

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
        els.connText.textContent = "Terhubung";
        renderRuntime((data && data.items) || []);
        els.banner.hidden = true;
      })
      .catch(function (err) {
        els.connPill.classList.remove("pill-ok");
        els.connText.textContent = "Terputus";
        els.banner.hidden = false;
        els.bannerText.textContent = "Gagal membaca API (" + err.message + ").";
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
      reset: $("reset-btn"),
      search: $("config-search"),
      restartNotice: $("restart-notice"),
      formErrors: $("form-errors"),
      cmdTrigger: $("cmd-trigger"),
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
    UI.enhanceTabs(els.tabs);
    els.form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      save();
    });
    if (els.reset) els.reset.addEventListener("click", resetChanges);
    if (els.cmdTrigger) els.cmdTrigger.addEventListener("click", openConfigPalette);
    if (els.search) {
      els.search.addEventListener("input", function () {
        searchQuery = els.search.value.trim().toLowerCase();
        renderGroups();
      });
    }
    window.addEventListener("beforeunload", function (ev) {
      if (meta.editable && isDirty()) {
        ev.preventDefault();
        ev.returnValue = "";
      }
    });
    document.addEventListener("keydown", function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") {
        ev.preventDefault();
        openConfigPalette();
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") {
        ev.preventDefault();
        if (!els.save.disabled) save();
        return;
      }
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (isTyping(ev.target)) return;
      if (ev.key === "/") {
        ev.preventDefault();
        if (els.search) els.search.focus();
      } else if (ev.key === "?") {
        ev.preventDefault();
        openConfigShortcuts();
      }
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
