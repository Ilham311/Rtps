(function () {
  "use strict";

  function $(id) {
    return document.getElementById(id);
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function icon(name) {
    var NS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "icon");
    var use = document.createElementNS(NS, "use");
    use.setAttribute("href", "/vendor/icons-sprite.svg#i-" + name);
    svg.appendChild(use);
    return svg;
  }

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function toast(message, kind, opts) {
    opts = opts || {};
    var host = document.getElementById("toast-region");
    if (!host) {
      host = el("div", "toast-region");
      host.id = "toast-region";
      host.setAttribute("role", "status");
      host.setAttribute("aria-live", "polite");
      document.body.appendChild(host);
    }
    var item = el("div", "toast" + (kind ? " toast-" + kind : ""));
    if (kind === "error") item.setAttribute("role", "alert");
    item.appendChild(el("span", "toast-text", message));
    if (opts.actionLabel && typeof opts.onAction === "function") {
      var action = el("button", "toast-action", opts.actionLabel);
      action.type = "button";
      action.addEventListener("click", function () {
        opts.onAction();
        remove();
      });
      item.appendChild(action);
    }
    var close = el("button", "toast-close");
    close.type = "button";
    close.setAttribute("aria-label", "Tutup notifikasi");
    close.appendChild(icon("x"));
    item.appendChild(close);
    host.appendChild(item);

    var timer = null;
    var duration = opts.duration || 3600;
    var remove = function () {
      if (!item.parentNode) return;
      setTimeout(function () {
        if (item.parentNode) item.parentNode.removeChild(item);
      }, reducedMotion() ? 0 : 200);
      item.classList.add("is-leaving");
    };
    var startTimer = function () {
      if (timer) clearTimeout(timer);
      timer = setTimeout(remove, duration);
    };
    var stopTimer = function () {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    close.addEventListener("click", function () {
      stopTimer();
      remove();
    });
    item.addEventListener("mouseenter", stopTimer);
    item.addEventListener("mouseleave", function () {
      if (item.parentNode && !item.classList.contains("is-leaving")) startTimer();
    });
    item.addEventListener("focusin", stopTimer);
    item.addEventListener("focusout", function () {
      if (item.parentNode && !item.classList.contains("is-leaving")) startTimer();
    });
    startTimer();
    return item;
  }

  function copyText(value) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(value);
    }
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement("textarea");
        ta.value = value;
        ta.setAttribute("readonly", "");
        ta.className = "copy-fallback";
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error("copy failed"));
      } catch (e) {
        reject(e);
      }
    });
  }

  function stateBlock(opts) {
    opts = opts || {};
    var wrap = el("div", "state-block" + (opts.compact ? " state-compact" : "") + (opts.kind === "error" ? " state-error" : ""));
    if (opts.icon) {
      var ic = icon(opts.icon);
      ic.classList.add("state-icon");
      wrap.appendChild(ic);
    }
    wrap.appendChild(el("h3", "state-title", opts.title || ""));
    if (opts.description) wrap.appendChild(el("p", "state-description", opts.description));
    if (opts.actionLabel) {
      if (opts.href) {
        var link = el("a", "btn btn-sm state-action", opts.actionLabel);
        link.href = opts.href;
        wrap.appendChild(link);
      } else {
        var btn = el("button", "btn btn-sm state-action", opts.actionLabel);
        btn.type = "button";
        btn.addEventListener("click", function () {
          if (typeof opts.onAction === "function") opts.onAction();
        });
        wrap.appendChild(btn);
      }
    }
    return wrap;
  }

  function emptyState(opts) {
    opts = opts || {};
    return stateBlock({
      icon: opts.icon || "info",
      title: opts.title || "Belum ada data",
      description: opts.description || "",
      actionLabel: opts.actionLabel,
      onAction: opts.onAction,
      href: opts.href,
      compact: opts.compact
    });
  }

  function errorState(opts) {
    opts = opts || {};
    return stateBlock({
      kind: "error",
      icon: opts.icon || "triangle-alert",
      title: opts.title || "Gagal memuat data",
      description: opts.description || "",
      actionLabel: opts.actionLabel || "Coba lagi",
      onAction: opts.onAction,
      compact: opts.compact
    });
  }

  function skeletonBlock(lines) {
    var n = lines || 3;
    var wrap = el("div", "skeleton-wrap skeleton-block");
    for (var i = 0; i < n; i++) {
      var line = el("div", "skeleton skeleton-line" + (i % 3 === 1 ? " w60" : i % 3 === 2 ? " w40" : ""));
      wrap.appendChild(line);
    }
    return wrap;
  }

  function skeletonRows(rows, cols) {
    var rowCount = rows || 3;
    var colCount = cols || 5;
    var wrap = el("div", "skeleton-table");
    wrap.setAttribute("aria-hidden", "true");
    for (var r = 0; r < rowCount; r++) {
      var row = el("div", "skeleton-table-row");
      for (var c = 0; c < colCount; c++) {
        row.appendChild(el("span", "skeleton skeleton-cell" + (c === 0 ? " w60" : "")));
      }
      wrap.appendChild(row);
    }
    return wrap;
  }

  function setBusy(btn, busy) {
    if (!btn) return;
    btn.classList.toggle("is-loading", !!busy);
    btn.setAttribute("aria-busy", busy ? "true" : "false");
  }

  function buildModal(opts, withInput) {
    return new Promise(function (resolve) {
      var opener = document.activeElement;
      var dialog = el("dialog", "modal-dialog");
      var form = el("form", "modal-form");
      form.setAttribute("novalidate", "");
      var titleId = "modal-title-" + Date.now();
      var descId = "modal-desc-" + Date.now();
      dialog.setAttribute("aria-labelledby", titleId);
      if (opts.message) dialog.setAttribute("aria-describedby", descId);
      var title = el("h2", "modal-title", opts.title || "Konfirmasi");
      title.id = titleId;
      form.appendChild(title);
      if (opts.message) {
        var msg = el("p", "modal-text", opts.message);
        msg.id = descId;
        form.appendChild(msg);
      }
      var input = null;
      var error = null;
      if (withInput) {
        var field = el("div", "field modal-field");
        var label = el("label", null, opts.inputLabel || "Ketik konfirmasi");
        var inputId = "modal-input-" + Date.now();
        label.htmlFor = inputId;
        input = el("input");
        input.type = "text";
        input.id = inputId;
        input.autocomplete = "off";
        input.spellcheck = false;
        input.placeholder = opts.requiredText || "";
        error = el("p", "field-error");
        error.id = "modal-error-" + Date.now();
        error.hidden = true;
        input.setAttribute("aria-describedby", error.id);
        field.appendChild(label);
        field.appendChild(input);
        field.appendChild(error);
        form.appendChild(field);
      }
      var actions = el("div", "modal-actions");
      var cancel = el("button", "btn", opts.cancelLabel || "Batal");
      cancel.type = "button";
      var confirm = el("button", "btn " + (opts.danger ? "btn-danger" : "btn-primary"), opts.confirmLabel || "Konfirmasi");
      confirm.type = "submit";
      actions.appendChild(cancel);
      actions.appendChild(confirm);
      form.appendChild(actions);
      dialog.appendChild(form);
      document.body.appendChild(dialog);

      var done = false;
      var result = null;
      function finish() {
        if (done) return;
        done = true;
        if (dialog.parentNode) dialog.parentNode.removeChild(dialog);
        if (opener && opener.focus) {
          try { opener.focus(); } catch (e) {}
        }
        resolve(result);
      }
      function close(value) {
        result = value;
        if (dialog.open) dialog.close();
        else finish();
      }
      cancel.addEventListener("click", function () { close(null); });
      dialog.addEventListener("close", finish);
      dialog.addEventListener("cancel", function (ev) {
        ev.preventDefault();
        close(null);
      });
      dialog.addEventListener("click", function (ev) {
        if (ev.target === dialog) close(null);
      });
      form.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (withInput) {
          var value = input.value.trim();
          if (value !== (opts.requiredText || "")) {
            error.textContent = "Ketik " + (opts.requiredText || "") + " untuk konfirmasi.";
            error.hidden = false;
            input.setAttribute("aria-invalid", "true");
            input.focus();
            input.select();
            return;
          }
          close(value);
          return;
        }
        close(true);
      });
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
      if (input) input.focus();
      else cancel.focus();
    });
  }

  function confirmDialog(opts) {
    opts = opts || {};
    return buildModal(opts, false).then(function (r) { return r === true; });
  }

  function promptDialog(opts) {
    opts = opts || {};
    return buildModal(opts, true);
  }

  function infoDialog(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var opener = document.activeElement;
      var dialog = el("dialog", "modal-dialog");
      var body = el("div", "modal-form");
      var title = el("h2", "modal-title", opts.title || "Informasi");
      title.id = "modal-info-title-" + Date.now();
      dialog.setAttribute("aria-labelledby", title.id);
      body.appendChild(title);
      if (opts.message) body.appendChild(el("p", "modal-text", opts.message));
      if (opts.content) body.appendChild(opts.content);
      var actions = el("div", "modal-actions");
      var close = el("button", "btn btn-primary", opts.closeLabel || "Tutup");
      close.type = "button";
      actions.appendChild(close);
      body.appendChild(actions);
      dialog.appendChild(body);
      document.body.appendChild(dialog);
      var done = false;
      function finish() {
        if (done) return;
        done = true;
        if (dialog.parentNode) dialog.parentNode.removeChild(dialog);
        if (opener && opener.focus) {
          try { opener.focus(); } catch (e) {}
        }
        resolve();
      }
      close.addEventListener("click", function () {
        if (dialog.open) dialog.close();
        else finish();
      });
      dialog.addEventListener("close", finish);
      dialog.addEventListener("click", function (ev) {
        if (ev.target === dialog) dialog.close();
      });
      dialog.addEventListener("cancel", function (ev) {
        ev.preventDefault();
        dialog.close();
      });
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
      close.focus();
    });
  }

  function commandPalette(opts) {
    opts = opts || {};
    var opener = document.activeElement;
    var dialog = el("dialog", "command-dialog");
    dialog.setAttribute("aria-label", opts.title || "Command palette");
    var box = el("div", "command-box");
    var head = el("div", "command-head");
    head.appendChild(icon("search"));
    var input = el("input", "command-input");
    input.type = "text";
    input.placeholder = opts.placeholder || "Cari perintah atau halaman...";
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-controls", "command-list");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("autocomplete", "off");
    input.setAttribute("spellcheck", "false");
    head.appendChild(input);
    var kbd = el("kbd", "kbd", "Esc");
    head.appendChild(kbd);
    box.appendChild(head);
    var list = el("div", "command-list");
    list.id = "command-list";
    list.setAttribute("role", "listbox");
    box.appendChild(list);
    dialog.appendChild(box);
    document.body.appendChild(dialog);

    var items = (opts.items || []).filter(function (item) { return item && item.label; });
    var visible = [];
    var active = -1;
    var navigating = false;

    function close() {
      if (dialog.open) dialog.close();
      else finish();
    }
    function finish() {
      if (dialog.parentNode) dialog.parentNode.removeChild(dialog);
      if (!navigating && opener && opener.focus) {
        try { opener.focus(); } catch (e) {}
      }
    }
    function choose(item) {
      if (!item) return;
      if (item.href) {
        navigating = true;
        dialog.close();
        window.location.href = item.href;
        return;
      }
      dialog.close();
      setTimeout(function () {
        if (typeof item.onSelect === "function") item.onSelect();
      }, 0);
    }
    function setActive(index) {
      active = index;
      list.querySelectorAll(".command-item").forEach(function (node, i) {
        var on = i === active;
        node.classList.toggle("is-active", on);
        node.setAttribute("aria-selected", on ? "true" : "false");
        if (on) {
          input.setAttribute("aria-activedescendant", node.id);
          if (node.scrollIntoView) node.scrollIntoView({ block: "nearest" });
        }
      });
      if (active < 0) input.removeAttribute("aria-activedescendant");
    }
    function render() {
      var q = input.value.trim().toLowerCase();
      var filtered = items.filter(function (item) {
        if (!q) return true;
        var hay = (item.label + " " + (item.description || "") + " " + (item.group || "")).toLowerCase();
        return hay.indexOf(q) !== -1;
      });
      visible = filtered;
      active = -1;
      list.textContent = "";
      if (!filtered.length) {
        list.appendChild(emptyState({
          icon: "search",
          title: "Tidak ada hasil",
          description: "Coba kata kunci lain atau periksa ejaan.",
          compact: true
        }));
        input.removeAttribute("aria-activedescendant");
        return;
      }
      var lastGroup = null;
      var idx = 0;
      filtered.forEach(function (item) {
        if (item.group && item.group !== lastGroup) {
          lastGroup = item.group;
          var heading = el("div", "command-group", item.group);
          heading.setAttribute("role", "presentation");
          list.appendChild(heading);
        }
        var itemIndex = idx;
        var row = el("div", "command-item");
        row.id = "command-item-" + itemIndex;
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", "false");
        row.dataset.index = String(itemIndex);
        var main = el("div", "command-main");
        main.appendChild(el("span", "command-label", item.label));
        if (item.description) main.appendChild(el("span", "command-desc", item.description));
        row.appendChild(main);
        if (item.shortcut) row.appendChild(el("kbd", "kbd", item.shortcut));
        row.addEventListener("click", function () { choose(item); });
        row.addEventListener("mousemove", function () { setActive(itemIndex); });
        list.appendChild(row);
        idx++;
      });
      if (filtered.length) setActive(0);
    }
    input.addEventListener("input", render);
    input.addEventListener("keydown", function (ev) {
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        if (visible.length) setActive((active + 1) % visible.length);
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        if (visible.length) setActive((active - 1 + visible.length) % visible.length);
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        if (active >= 0 && visible[active]) choose(visible[active]);
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        close();
      }
    });
    dialog.addEventListener("click", function (ev) {
      if (ev.target === dialog) close();
    });
    dialog.addEventListener("cancel", function (ev) {
      ev.preventDefault();
      close();
    });
    dialog.addEventListener("close", finish);
    render();
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    input.focus();
  }

  function enhanceTabs(tablist) {
    if (!tablist) return;
    var tabs = Array.prototype.slice.call(tablist.querySelectorAll('[role="tab"]'));
    tabs.forEach(function (tab, i) {
      tab.tabIndex = tab.getAttribute("aria-selected") === "true" ? 0 : -1;
      tab.addEventListener("keydown", function (ev) {
        var next = -1;
        if (ev.key === "ArrowRight") next = (i + 1) % tabs.length;
        else if (ev.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
        else if (ev.key === "Home") next = 0;
        else if (ev.key === "End") next = tabs.length - 1;
        if (next === -1) return;
        ev.preventDefault();
        tabs[next].focus();
        tabs[next].click();
      });
    });
  }

  function syncTabs(tablist) {
    if (!tablist) return;
    tablist.querySelectorAll('[role="tab"]').forEach(function (tab) {
      tab.tabIndex = tab.getAttribute("aria-selected") === "true" ? 0 : -1;
    });
  }

  var tooltipNode = null;

  function ensureTooltip() {
    if (!tooltipNode) {
      tooltipNode = el("div", "tooltip");
      tooltipNode.id = "rtps-tooltip";
      tooltipNode.setAttribute("role", "tooltip");
      tooltipNode.hidden = true;
      document.body.appendChild(tooltipNode);
    }
    return tooltipNode;
  }

  function showTooltip(target) {
    var text = target.getAttribute("data-tooltip");
    if (!text) return;
    var tip = ensureTooltip();
    tip.textContent = text;
    tip.hidden = false;
    target.setAttribute("aria-describedby", "rtps-tooltip");
    var rect = target.getBoundingClientRect();
    var width = Math.min(260, window.innerWidth - 16);
    tip.style.maxWidth = width + "px";
    var left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left + rect.width / 2 - width / 2));
    var top = rect.bottom + 8;
    if (top + 60 > window.innerHeight) top = Math.max(8, rect.top - 60);
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  }

  function hideTooltip(target) {
    if (target) target.removeAttribute("aria-describedby");
    if (tooltipNode) tooltipNode.hidden = true;
  }

  function initTooltips() {
    document.addEventListener("mouseover", function (ev) {
      var target = ev.target && ev.target.closest ? ev.target.closest("[data-tooltip]") : null;
      if (target) showTooltip(target);
    });
    document.addEventListener("mouseout", function (ev) {
      var target = ev.target && ev.target.closest ? ev.target.closest("[data-tooltip]") : null;
      if (target) hideTooltip(target);
    });
    document.addEventListener("focusin", function (ev) {
      var target = ev.target && ev.target.closest ? ev.target.closest("[data-tooltip]") : null;
      if (target) showTooltip(target);
    });
    document.addEventListener("focusout", function (ev) {
      var target = ev.target && ev.target.closest ? ev.target.closest("[data-tooltip]") : null;
      if (target) hideTooltip(target);
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") hideTooltip();
    });
  }

  function init() {
    initTooltips();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.RtpsUI = {
    $: $,
    el: el,
    icon: icon,
    toast: toast,
    copyText: copyText,
    reducedMotion: reducedMotion,
    emptyState: emptyState,
    errorState: errorState,
    stateBlock: stateBlock,
    skeletonBlock: skeletonBlock,
    skeletonRows: skeletonRows,
    setBusy: setBusy,
    confirmDialog: confirmDialog,
    promptDialog: promptDialog,
    infoDialog: infoDialog,
    commandPalette: commandPalette,
    enhanceTabs: enhanceTabs,
    syncTabs: syncTabs,
    tooltips: initTooltips
  };
})();
