const navToggle = document.querySelector(".nav-toggle");
const nav = document.querySelector("#primary-nav");
if (navToggle && nav) {
  navToggle.addEventListener("click", () => {
    const open = nav.classList.toggle("is-open");
    navToggle.setAttribute("aria-expanded", String(open));
  });
}

const buttons = document.querySelectorAll(".filter-btn");
const cards = document.querySelectorAll("#portfolio-grid .card");
const grid = document.querySelector("#portfolio-grid");

const syncFilterPressed = (activeBtn) => {
  if (window.iwA11y?.syncToggleGroup) {
    window.iwA11y.syncToggleGroup(buttons, activeBtn);
  } else {
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b === activeBtn)));
  }
};

let filterStatus = null;
if (buttons.length) {
  const initialActive =
    Array.from(buttons).find((b) => b.classList.contains("is-active")) || buttons[0];
  buttons.forEach((b) => b.classList.toggle("is-active", b === initialActive));
  syncFilterPressed(initialActive);

  const host = grid?.parentElement || buttons[0].parentElement || document.body;
  if (window.iwA11y?.ensureStatusRegion) {
    filterStatus = window.iwA11y.ensureStatusRegion(host, "portfolio-filter-status");
  } else {
    filterStatus = document.getElementById("portfolio-filter-status");
    if (!filterStatus) {
      filterStatus = document.createElement("p");
      filterStatus.id = "portfolio-filter-status";
      filterStatus.className = "iw-sr-only";
      filterStatus.setAttribute("role", "status");
      filterStatus.setAttribute("aria-live", "polite");
      filterStatus.setAttribute("aria-atomic", "true");
      filterStatus.style.cssText =
        "position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);clip-path:inset(50%);white-space:nowrap;border:0";
      host.append(filterStatus);
    }
  }
}

buttons.forEach((btn) => {
  btn.addEventListener("click", () => {
    const filter = btn.dataset.filter;
    buttons.forEach((b) => b.classList.toggle("is-active", b === btn));
    syncFilterPressed(btn);
    let visible = 0;
    cards.forEach((card) => {
      const show = filter === "all" || card.dataset.category === filter;
      card.classList.toggle("is-hidden", !show);
      if (show) visible += 1;
    });
    if (filterStatus) {
      const label = btn.textContent.trim();
      const message =
        filter && filter !== "all"
          ? `Showing ${visible} ${visible === 1 ? "item" : "items"} in ${label}.`
          : `Showing ${visible} ${visible === 1 ? "item" : "items"}.`;
      if (window.iwA11y?.announceStatus) {
        window.iwA11y.announceStatus(filterStatus, message);
      } else {
        filterStatus.textContent = message;
      }
    }
  });
});
