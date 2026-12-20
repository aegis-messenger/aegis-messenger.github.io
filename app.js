// Interactive Crypto Inspector tabs
document.querySelectorAll(".vtab").forEach((btn) => {
  btn.addEventListener("click", () => {
    const mode = btn.dataset.mode;
    document.querySelectorAll(".vtab").forEach((b) => b.classList.toggle("is-active", b === btn));
    document.querySelectorAll(".vault-body").forEach((panel) => {
      panel.classList.toggle("is-hidden", panel.id !== `vault-${mode}`);
    });
  });
});

// Interactive 60-digit Safety Number visualizer
const regenBtn = document.getElementById("regen-fp");
const fpEl = document.getElementById("safety-digits");
if (regenBtn && fpEl) {
  regenBtn.addEventListener("click", () => {
    const groups = [];
    for (let i = 0; i < 12; i++) {
      const n = Math.floor(Math.random() * 100000).toString().padStart(5, "0");
      groups.push(n);
    }
    fpEl.textContent = groups.join(" ");
  });
}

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
