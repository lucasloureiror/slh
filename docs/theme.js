// Apply the saved theme before the first paint, even on the static guides.
(() => {
  function apply(theme) {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = theme === "light" ? "#f7f8f4" : "#141719";
  }

  try {
    if (localStorage.getItem("theme-preference") === "light") apply("light");
  } catch { /* Storage is optional. */ }

  document.addEventListener("DOMContentLoaded", () => {
    const toggle = document.getElementById("theme");
    toggle.hidden = false;
    toggle.setAttribute("aria-pressed", String(document.documentElement.dataset.theme === "light"));
    toggle.addEventListener("click", () => {
      const theme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      apply(theme);
      toggle.setAttribute("aria-pressed", String(theme === "light"));
      try { localStorage.setItem("theme-preference", theme); } catch { /* Private window. */ }
    });
  });
})();
