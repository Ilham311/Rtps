(function () {
  "use strict";

  function toLogin() {
    if (window.location.pathname === "/login") return;
    window.location.replace("/login");
  }

  var originalFetch = window.fetch;
  if (originalFetch) {
    window.fetch = function (input, init) {
      return originalFetch.call(this, input, init).then(function (res) {
        if (res && res.status === 401) {
          var url = typeof input === "string" ? input : (input && input.url) || "";
          if (url.indexOf("/api/rtps/login") === -1 && url.indexOf("/api/rtps/session") === -1) {
            toLogin();
          }
        }
        return res;
      });
    };
  }

  function logout() {
    var btn = document.getElementById("logout-btn");
    if (btn) btn.disabled = true;
    fetch("/api/rtps/logout", {
      method: "POST",
      credentials: "same-origin"
    }).then(function () {
      window.location.replace("/login");
    }).catch(function () {
      window.location.replace("/login");
    });
  }

  function init() {
    var btn = document.getElementById("logout-btn");
    if (btn) btn.addEventListener("click", logout);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
