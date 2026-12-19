(function () {
  var path = location.pathname.replace(/\/+$/, "");
  document.querySelectorAll(".site-nav a").forEach(function (a) {
    var target = new URL(a.href, location.href).pathname.replace(/\/+$/, "");
    if (path === target || (target.endsWith("/index.html") && (path === "" || path.endsWith("/portfolio")))) {
      a.setAttribute("aria-current", "page");
    }
  });
  var btn = document.querySelector(".nav-toggle");
  var nav = document.querySelector(".site-nav");
  if (btn && nav) {
    btn.addEventListener("click", function () {
      var open = nav.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(open));
    });
  }
})();
