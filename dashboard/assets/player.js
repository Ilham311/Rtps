(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function icon(name) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "icon");
    var u = document.createElementNS("http://www.w3.org/2000/svg", "use");
    u.setAttribute("href", "/vendor/icons-sprite.svg#i-" + name);
    svg.appendChild(u);
    return svg;
  }
  function fmtBytes(n) {
    if (!n) return "0 B";
    var u = ["B", "KB", "MB", "GB"];
    var i = Math.floor(Math.log(n) / Math.log(1024));
    i = Math.max(0, Math.min(u.length - 1, i));
    return (n / Math.pow(1024, i)).toFixed(i ? 1 : 0) + " " + u[i];
  }
  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString();
  }
  function jsonFetch(url, opts) {
    return fetch(url, Object.assign({ credentials: "same-origin", cache: "no-store" }, opts || {})).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error((t || "").trim() || ("HTTP " + r.status)); });
      return r.json();
    });
  }
  function setStatus(node, text, kind) {
    if (!node) return;
    node.textContent = text || "";
    node.className = "card-note" + (kind ? " state-" + kind : "");
  }
  function copyButton(value, label) {
    var wrap = el("div", "copy-row");
    var code = el("code", "mono", value);
    var btn = el("button", "btn btn-sm");
    btn.type = "button";
    btn.appendChild(icon("copy"));
    btn.appendChild(document.createTextNode(" " + (label || "Copy")));
    btn.addEventListener("click", function () {
      function done() { btn.lastChild.textContent = " Copied"; setTimeout(function () { btn.lastChild.textContent = " " + (label || "Copy"); }, 1200); }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(value).then(done).catch(done);
      } else {
        var t = document.createElement("textarea");
        t.value = value; document.body.appendChild(t); t.select();
        try { document.execCommand("copy"); } catch (e) {}
        document.body.removeChild(t); done();
      }
    });
    wrap.appendChild(code);
    wrap.appendChild(btn);
    return wrap;
  }

  var state = { config: null, playback: true };

  function loadState() {
    return Promise.all([
      jsonFetch("/config.json").catch(function () { return null; }),
      jsonFetch("/api/rtps/playback").catch(function () { return { playback: true }; })
    ]).then(function (r) {
      state.config = r[0] || {};
      state.playback = !!(r[1] && r[1].playback);
    });
  }

  function renderPlayback(body) {
    body.textContent = "";
    var status = el("p", "card-note");
    var row = el("div", "setting-row");
    var info = el("div", "setting-info");
    info.appendChild(el("span", "setting-name", "Public playback"));
    info.appendChild(el("span", "setting-hint", state.playback ? "Viewers can watch /watch and /hls." : "Public viewing is blocked. Your dashboard preview still works."));
    var toggle = el("button", "toggle" + (state.playback ? " is-on" : ""));
    toggle.type = "button";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-checked", state.playback ? "true" : "false");
    toggle.appendChild(el("span", "toggle-knob"));
    toggle.addEventListener("click", function () {
      var next = !state.playback;
      toggle.disabled = true;
      jsonFetch("/api/rtps/playback/set", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playback: next })
      }).then(function (d) {
        state.playback = !!d.playback;
        renderPlayback(body);
      }).catch(function (err) {
        toggle.disabled = false;
        setStatus(status, "Failed: " + err.message, "live");
      });
    });
    row.appendChild(info);
    row.appendChild(toggle);
    body.appendChild(row);
    body.appendChild(status);
  }

  function embedSnippet(opts) {
    var c = state.config || {};
    var app = c.app || "live";
    var proto = location.protocol === "https:" ? "https" : "http";
    var src = proto + "://" + location.host + "/watch?stream=" + encodeURIComponent(app + "/demo");
    if (opts.autoplay) src += "&autoplay=1";
    if (opts.muted) src += "&muted=1";
    if (opts.controls) src += "&controls=1";
    var w = opts.width || 960;
    var h = opts.height || 540;
    return '<iframe src="' + src + '" width="' + w + '" height="' + h +
      '" allow="autoplay; fullscreen" frameborder="0" title="Rtps player"></iframe>';
  }

  function renderEmbed(body) {
    body.textContent = "";
    var form = el("div", "embed-form");
    var size = el("div", "field");
    var sizeLabel = el("label", null, "Size");
    var sizeSel = el("select");
    [["960x540", 960, 540], ["640x360", 640, 360], ["1280x720", 1280, 720]].forEach(function (o) {
      var opt = el("option", null, o[0]);
      opt.value = o[0];
      sizeSel.appendChild(opt);
    });
    var id = "embed-size";
    sizeSel.id = id;
    sizeLabel.htmlFor = id;
    size.appendChild(sizeLabel);
    size.appendChild(sizeSel);
    form.appendChild(size);

    var toggles = el("div", "embed-toggles");
    function check(label, key, def) {
      var wrap = el("label", "check");
      var cb = el("input");
      cb.type = "checkbox";
      cb.checked = def;
      cb.dataset.key = key;
      wrap.appendChild(cb);
      wrap.appendChild(document.createTextNode(" " + label));
      toggles.appendChild(wrap);
      return cb;
    }
    var cbAutoplay = check("Autoplay", "autoplay", true);
    var cbMuted = check("Muted", "muted", true);
    var cbControls = check("Controls", "controls", true);
    form.appendChild(toggles);
    body.appendChild(form);

    var out = el("pre", "code-block");
    var copyWrap = el("div");
    function refresh() {
      var dims = sizeSel.value.split("x");
      var code = embedSnippet({
        width: dims[0], height: dims[1],
        autoplay: cbAutoplay.checked, muted: cbMuted.checked, controls: cbControls.checked
      });
      out.textContent = code;
      copyWrap.textContent = "";
      copyWrap.appendChild(copyButton(code, "Copy embed"));
    }
    sizeSel.addEventListener("change", refresh);
    [cbAutoplay, cbMuted, cbControls].forEach(function (cb) { cb.addEventListener("change", refresh); });
    body.appendChild(out);
    body.appendChild(copyWrap);
    refresh();
  }

  function renderRotate(body) {
    body.textContent = "";
    var info = el("div", "setting-info");
    info.appendChild(el("span", "setting-name", "Stream key"));
    info.appendChild(el("span", "setting-hint", (state.config && state.config.stream_key_required) ? "Publishing requires a key. Rotating disconnects encoders until they use the new key." : "No key is set. Rotating enables key-protected publishing."));
    body.appendChild(info);
    var btn = el("button", "btn btn-danger");
    btn.type = "button";
    btn.appendChild(icon("refresh-cw"));
    btn.appendChild(document.createTextNode(" Rotate key"));
    body.appendChild(btn);

    var result = el("div", "rotate-result");
    body.appendChild(result);

    btn.addEventListener("click", function () {
      var typed = window.prompt("Type ROTATE to confirm. Active encoders will be disconnected and must use the new key.");
      if (typed !== "ROTATE") return;
      btn.disabled = true;
      jsonFetch("/api/rtps/rotate-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}"
      }).then(function (d) {
        result.textContent = "";
        result.appendChild(el("p", "card-note state-ok", "New key generated. Restart the service to apply, then update your encoder."));
        result.appendChild(copyButton(d.streamKey, "Copy key"));
      }).catch(function (err) {
        setStatus(result, "Failed: " + err.message, "live");
      }).then(function () { btn.disabled = false; });
    });
  }

  var recSignature = null;

  function renderRecordings(force) {
    var body = $("rec-body");
    var count = $("rec-count");
    if (!body) return;
    if (!state.config || !state.config.recording_enabled) {
      body.textContent = "";
      var empty = el("div", "empty");
      empty.appendChild(el("p", null, "Recording is off. Enable it in Config, Recording."));
      body.appendChild(empty);
      if (count) count.textContent = "off";
      recSignature = null;
      return;
    }
    if (force) {
      body.textContent = "";
      body.appendChild(el("div", "loading-note", "Loading recordings..."));
    }
    jsonFetch("/api/rtps/recordings").then(function (d) {
      var items = (d && d.items) || [];
      var total = 0;
      items.forEach(function (s) { total += s.count; });
      if (count) count.textContent = total + (total === 1 ? " file" : " files");
      var sig = JSON.stringify(items);
      if (!force && sig === recSignature) return;
      recSignature = sig;
      body.textContent = "";
      if (!items.length) {
        var e = el("div", "empty");
        e.appendChild(el("p", null, "No recordings yet."));
        body.appendChild(e);
        return;
      }
      items.forEach(function (stream) {
        var block = el("div", "rec-stream");
        var head = el("div", "rec-stream-head");
        head.appendChild(el("span", "mono", stream.path));
        head.appendChild(el("span", "card-note", stream.count + " files"));
        block.appendChild(head);
        if (!stream.files || !stream.files.length) {
          block.appendChild(el("p", "card-note", "No playable files."));
        } else {
          var list = el("ul", "rec-list");
          var parts = stream.path.split("/");
          stream.files.forEach(function (f) {
            var li = el("li", "rec-item");
            var meta = el("div", "rec-meta");
            meta.appendChild(el("span", "rec-name mono", f.name));
            meta.appendChild(el("span", "card-note", fmtBytes(f.size) + " . " + fmtDate(f.mtime)));
            li.appendChild(meta);
            var actions = el("div", "rec-actions");
            var url = "/api/rtps/recordings/file?app=" + encodeURIComponent(parts[0]) +
              "&stream=" + encodeURIComponent(parts[1]) + "&file=" + encodeURIComponent(f.name);
            var play = el("a", "btn btn-sm", "Play");
            play.href = url;
            play.target = "_blank";
            play.rel = "noopener";
            actions.appendChild(play);
            var dl = el("a", "btn btn-sm", "Download");
            dl.href = url;
            dl.setAttribute("download", f.name);
            actions.appendChild(dl);
            var del = el("button", "btn btn-sm btn-danger", "Delete");
            del.type = "button";
            del.addEventListener("click", function () {
              if (!window.confirm("Delete " + f.name + "? This cannot be undone.")) return;
              del.disabled = true;
              jsonFetch("/api/rtps/recordings/delete?app=" + encodeURIComponent(parts[0]) +
                "&stream=" + encodeURIComponent(parts[1]) + "&file=" + encodeURIComponent(f.name),
                { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }
              ).then(function () { renderRecordings(true); })
                .catch(function (err) { del.disabled = false; window.alert("Delete failed: " + err.message); });
            });
            actions.appendChild(del);
            li.appendChild(actions);
            list.appendChild(li);
          });
          block.appendChild(list);
        }
        body.appendChild(block);
      });
    }).catch(function (err) {
      if (!force && recSignature !== null) return;
      body.textContent = "";
      var e = el("div", "empty");
      e.appendChild(el("p", "state state-live", "Could not load recordings: " + err.message));
      body.appendChild(e);
    });
  }

  function init() {
    loadState().then(function () {
      var pb = $("playback-body");
      if (pb) {
        pb.textContent = "";
        var tabs = el("div", "tabs");
        var panel = el("div");
        var views = {
          playback: function () { var d = el("div", "card-body-inner"); renderPlayback(d); return d; },
          embed: function () { var d = el("div", "card-body-inner"); renderEmbed(d); return d; },
          key: function () { var d = el("div", "card-body-inner"); renderRotate(d); return d; }
        };
        [["playback", "Playback"], ["embed", "Player"], ["key", "Stream key"]].forEach(function (t, i) {
          var b = el("button", "tab", t[1]);
          b.type = "button";
          b.setAttribute("role", "tab");
          b.setAttribute("aria-selected", i === 0 ? "true" : "false");
          b.dataset.view = t[0];
          b.addEventListener("click", function () {
            tabs.querySelectorAll(".tab").forEach(function (x) { x.setAttribute("aria-selected", "false"); });
            b.setAttribute("aria-selected", "true");
            panel.textContent = "";
            panel.appendChild(views[t[0]]());
          });
          tabs.appendChild(b);
        });
        pb.appendChild(tabs);
        pb.appendChild(panel);
        panel.appendChild(views.playback());
      }
      renderRecordings(true);
      setInterval(function () { if (!document.hidden) renderRecordings(false); }, 15000);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
