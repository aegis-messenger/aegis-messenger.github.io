// Live Interactive Preview Theme Switcher
const preview = document.getElementById("live-preview");
document.querySelectorAll(".tsw").forEach((btn) => {
  btn.addEventListener("click", () => {
    const t = btn.dataset.ptheme;
    if (preview) preview.dataset.previewTheme = t;
    document.querySelectorAll(".tsw").forEach((b) => b.classList.toggle("is-active", b === btn));
  });
});

// Copy quickstart command
document.querySelectorAll(".copy-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(btn.dataset.copy);
      const prev = btn.textContent;
      btn.textContent = "Copied ✓";
      setTimeout(() => (btn.textContent = prev), 1600);
    } catch (_) {}
  });
});
