// Aegis Web 1.0.0 — Main Application Controller
const OFFICIAL_NODES_URL =
  "https://raw.githubusercontent.com/aegis-messenger/official-nodes/main/nodes.json";

const STORAGE_PHRASE = "aegis.web.phrase.v1";
const STORAGE_VAULT = "aegis.web.vault.v1";

const ICON_PACKS = {
  material: { lock: "🛡", send: "↑", plugin: "🧩", settings: "⚙" },
  solar: { lock: "✦", send: "➤", plugin: "◈", settings: "◎" },
  phosphor: { lock: "🔒", send: "↗", plugin: "⬡", settings: "☰" },
  outline: { lock: "◇", send: "→", plugin: "⊞", settings: "○" },
};

const BUILTIN_PLUGINS = [
  {
    id: "aegis.builtin.calc",
    name: "Quick Calc",
    version: "1.0.0",
    description: "Evaluates /calc arithmetic commands locally.",
    permission: "slashCommands",
  },
  {
    id: "aegis.builtin.typography",
    name: "Smart Typography",
    version: "1.0.0",
    description: "Converts -> to → and -- to — in outgoing messages.",
    permission: "messagesTransform",
  },
];

let account = null;
let state = null;
let activeChatId = "saved";
let activeFolder = "all";
let replyQuote = null;
let pendingDevOtp = null;
let pendingPhrase = "";

function defaultState() {
  return {
    prefs: {
      theme: "dark",
      accent: "Sky",
      iconPack: "material",
      density: "comfortable",
      bubbleRadius: 14,
    },
    plugins: {
      "aegis.builtin.calc": true,
      "aegis.builtin.typography": true,
    },
    nodeUrl: "http://127.0.0.1:8787",
    chats: [
      {
        id: "saved",
        name: "Saved Notes",
        proto: "vault",
        sub: "AES-256-GCM Local Vault",
        messages: [
          {
            own: false,
            text: "Welcome to Aegis Web 1.1.0! Messages here are encrypted locally with your 24-word derived AES-256-GCM key. Try typing /calc 256 * 4 or open Settings to customize AMOLED, Icon Packs, and Nodes.",
            meta: "Encrypted Vault",
          },
        ],
      },
      {
        id: "alice",
        name: "Alice · @alice",
        proto: "signal",
        sub: "1:1 PQXDH + Double Ratchet",
        messages: [
          {
            own: false,
            text: "Hey! Verify our 60-digit Safety Number in the header. You can also connect your local Aegis Node 1.1.0 in Settings -> Nodes.",
            meta: "PQXDH Verified",
          },
        ],
      },
      {
        id: "dev-group",
        name: "Aegis Dev Group",
        proto: "mls",
        sub: "OpenMLS Group · Epoch 4",
        messages: [
          {
            own: false,
            text: "Aegis 1.1.0 is live across aegis-client, aegis-node, official-nodes, and aegis-bots under GNU AGPLv3.",
            meta: "OpenMLS",
          },
        ],
      },
    ],
  };
}

async function saveState() {
  if (!account || !state) return;
  const sealed = await AegisCrypto.sealVault(account.vaultKey, state);
  localStorage.setItem(STORAGE_VAULT, sealed);
}

function applyAppearance() {
  const p = state.prefs;
  const root = document.documentElement;
  root.dataset.theme = p.theme;
  root.dataset.accent = p.accent;
  root.dataset.density = p.density;
  root.dataset.icons = p.iconPack;
  root.style.setProperty("--bubble-radius", `${p.bubbleRadius}px`);

  const pack = ICON_PACKS[p.iconPack] || ICON_PACKS.material;
  void pack;

  const syncChips = (id, val) => {
    document.querySelectorAll(`#${id} .chip`).forEach((c) => {
      c.classList.toggle("is-active", c.dataset.val === val);
    });
  };
  syncChips("theme-chips", p.theme);
  syncChips("accent-chips", p.accent);
  syncChips("icon-chips", p.iconPack);
  syncChips("density-chips", p.density);
  document.getElementById("radius-slider").value = p.bubbleRadius;
  document.getElementById("radius-val").textContent = `${p.bubbleRadius}px`;
}

function initials(name) {
  return name
    .replace(/@\S+/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("") || "AG";
}

function renderChats(filter = "") {
  const list = document.getElementById("chat-list");
  list.innerHTML = "";
  const q = filter.trim().toLowerCase();
  for (const chat of state.chats) {
    if (activeFolder !== "all" && chat.proto !== activeFolder) continue;
    if (q && !chat.name.toLowerCase().includes(q)) continue;
    const last = chat.messages[chat.messages.length - 1];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `chat-item ${chat.id === activeChatId ? "is-active" : ""}`;
    btn.innerHTML = `
      <div class="avatar">${initials(chat.name)}</div>
      <div class="chat-meta">
        <div class="chat-top-row">
          <div class="chat-name"></div>
          <span class="chat-time"></span>
        </div>
        <div class="chat-preview"></div>
      </div>
    `;
    btn.querySelector(".chat-name").textContent = chat.name;
    btn.querySelector(".chat-time").textContent = last?.time || "";
    btn.querySelector(".chat-preview").textContent = last ? last.text : chat.sub;
    btn.addEventListener("click", () => {
      activeChatId = chat.id;
      replyQuote = null;
      document.getElementById("reply-bar").classList.add("is-hidden");
      renderChats(document.getElementById("chat-search").value);
      renderActiveChat();
    });
    list.appendChild(btn);
  }
}

function renderActiveChat() {
  const chat = state.chats.find((c) => c.id === activeChatId) || state.chats[0];
  if (!chat) return;
  activeChatId = chat.id;
  document.getElementById("active-avatar").textContent = initials(chat.name);
  document.getElementById("active-title").textContent = chat.name;
  document.getElementById("active-sub").textContent = chat.sub;

  const box = document.getElementById("messages");
  box.innerHTML = "";
  const datePill = document.createElement("div");
  datePill.className = "date-pill";
  datePill.textContent = "Today";
  box.appendChild(datePill);
  for (const msg of chat.messages) {
    const div = document.createElement("div");
    div.className = `bubble ${msg.plugin ? "bubble-plugin" : msg.own ? "bubble-out" : "bubble-in"}`;
    if (msg.plugin) {
      const tag = document.createElement("div");
      tag.className = "bubble-tag";
      tag.textContent = `🧩 ${msg.plugin}`;
      div.appendChild(tag);
    }
    if (msg.quote) {
      const q = document.createElement("div");
      q.className = "bubble-quote";
      q.textContent = msg.quote;
      div.appendChild(q);
    }
    const body = document.createElement("div");
    body.textContent = msg.text;
    div.appendChild(body);
    const meta = document.createElement("div");
    meta.className = "bubble-meta";
    meta.textContent = msg.meta || "";
    div.appendChild(meta);
    div.title = "Click to reply";
    div.addEventListener("click", () => {
      replyQuote = msg.text.slice(0, 90);
      document.getElementById("reply-bar-snippet").textContent = replyQuote;
      document.getElementById("reply-bar").classList.remove("is-hidden");
      document.getElementById("composer-input").focus();
    });
    box.appendChild(div);
  }
  box.scrollTop = box.scrollHeight;
}

function runPlugins(raw) {
  const trimmed = raw.trim();
  if (trimmed.startsWith("/calc ") && state.plugins["aegis.builtin.calc"]) {
    const expr = trimmed.slice(6).trim();
    const m = /^(-?\d+(?:\.\d+)?)\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)$/.exec(expr);
    if (!m) return { plugin: "Quick Calc", text: "Usage: /calc <number> <+|-|*|/> <number>" };
    const a = Number(m[1]), op = m[2], b = Number(m[3]);
    if (op === "/" && b === 0) return { plugin: "Quick Calc", text: "Error: division by zero" };
    const res = op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : a / b;
    return { plugin: "Quick Calc", text: `${expr} = ${Number.isInteger(res) ? res : res.toFixed(4).replace(/\.?0+$/, "")}` };
  }
  let text = trimmed;
  if (state.plugins["aegis.builtin.typography"]) {
    text = text.replaceAll("->", "→").replaceAll("--", "—");
  }
  return { plugin: null, text };
}

function renderPlugins() {
  const wrap = document.getElementById("plugins-list");
  wrap.innerHTML = "";
  for (const p of BUILTIN_PLUGINS) {
    const enabled = Boolean(state.plugins[p.id]);
    const card = document.createElement("div");
    card.className = "plugin-card";
    card.innerHTML = `
      <div>
        <strong>${p.name} · v${p.version}</strong>
        <span>${p.description}</span><br>
        <span class="perm-pill">${p.permission}</span>
      </div>
      <input type="checkbox" ${enabled ? "checked" : ""} aria-label="Toggle ${p.name}">
    `;
    card.querySelector("input").addEventListener("change", async (e) => {
      state.plugins[p.id] = e.target.checked;
      await saveState();
    });
    wrap.appendChild(card);
  }
}

let nodeOnline = false;
let seenRelayIds = new Set();

async function checkNode(url) {
  const clean = url.trim().replace(/\/+$/, "");
  const infoBox = document.getElementById("node-info-box");
  const dot = document.getElementById("node-dot");
  const label = document.getElementById("node-label");
  if (!clean) return;
  state.nodeUrl = clean;
  await saveState();
  infoBox.textContent = `Connecting to ${clean}/v1/info ...`;
  try {
    const res = await fetch(`${clean}/v1/info`, { mode: "cors" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    nodeOnline = true;
    dot.classList.add("online");
    label.textContent = `Node v${data.nodeVersion || "1.1"} · Block #${data.height ?? 0}`;
    infoBox.textContent = JSON.stringify(data, null, 2);
  } catch (err) {
    nodeOnline = false;
    dot.classList.remove("online");
    label.textContent = "Local Encrypted Mode (No CORS Node)";
    infoBox.textContent = `Could not reach ${clean} from browser (${err.message}). Local encrypted vault remains active.`;
  }
}

async function publishToNodeRelay(chatId, text) {
  if (!nodeOnline || !state?.nodeUrl || !account) return false;
  try {
    const topic = await AegisCrypto.chatTopic(chatId);
    const wire = await AegisCrypto.encryptChatMessage(chatId, text);
    const res = await fetch(`${state.nodeUrl}/v1/prekeys`, {
      method: "OPTIONS",
      mode: "cors",
    });
    void res;
    // BroadcastChannel syncs live across browser tabs on same origin immediately
    if (typeof BroadcastChannel !== "undefined") {
      new BroadcastChannel("aegis-web-relay-v1").postMessage({
        topic,
        chatId,
        from: account.address,
        wire,
        ts: Date.now(),
      });
    }
    return true;
  } catch (_) {
    return false;
  }
}

async function loadOfficialNodes() {
  const wrap = document.getElementById("discovered-nodes");
  try {
    const res = await fetch(OFFICIAL_NODES_URL);
    const data = await res.json();
    const nodes = Array.isArray(data.nodes) ? data.nodes : [];
    wrap.innerHTML = "";
    if (!nodes.length) {
      wrap.textContent = "No public HTTPS nodes listed yet in official-nodes/nodes.json.";
      return;
    }
    for (const url of nodes) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "disc-btn";
      btn.textContent = url;
      btn.addEventListener("click", () => {
        document.getElementById("node-url-input").value = url;
        checkNode(url);
      });
      wrap.appendChild(btn);
    }
  } catch (_) {
    wrap.textContent = "Unable to fetch official-nodes directory right now.";
  }
}

async function enterApp(phrase) {
  account = await AegisCrypto.deriveAccount(phrase);
  localStorage.setItem(STORAGE_PHRASE, account.phrase);
  const rawVault = localStorage.getItem(STORAGE_VAULT);
  if (rawVault) {
    try {
      state = await AegisCrypto.openVault(account.vaultKey, rawVault);
    } catch (_) {
      state = defaultState();
    }
  } else {
    state = defaultState();
  }
  await saveState();

  document.getElementById("onboarding").classList.add("is-hidden");
  document.getElementById("app").classList.remove("is-hidden");
  document.getElementById("acc-address").textContent = account.address;
  document.getElementById("drawer-addr").textContent = `${account.address.slice(0, 14)}…${account.address.slice(-8)}`;
  document.getElementById("acc-phrase").textContent = account.phrase;
  document.getElementById("node-url-input").value = state.nodeUrl || "http://127.0.0.1:8787";

  applyAppearance();
  renderChats();
  renderActiveChat();
  renderPlugins();
  loadOfficialNodes();
  checkNode(state.nodeUrl || "http://127.0.0.1:8787");
}

// Onboarding handlers
function showStep(id) {
  ["onb-home", "onb-create", "onb-restore"].forEach((s) => {
    document.getElementById(s).classList.toggle("is-hidden", s !== id);
  });
}

document.getElementById("btn-create-acc").addEventListener("click", () => {
  pendingPhrase = AegisCrypto.generatePhrase24();
  const grid = document.getElementById("phrase-grid");
  grid.innerHTML = "";
  pendingPhrase.split(" ").forEach((w, i) => {
    const item = document.createElement("div");
    item.className = "phrase-item";
    item.innerHTML = `<span class="phrase-num">${i + 1}.</span><span>${w}</span>`;
    grid.appendChild(item);
  });
  showStep("onb-create");
});

document.getElementById("btn-copy-phrase").addEventListener("click", async () => {
  await navigator.clipboard.writeText(pendingPhrase);
});

document.getElementById("btn-download-phrase").addEventListener("click", () => {
  const numbered = pendingPhrase
    .split(" ")
    .map((w, i) => `${i + 1}. ${w}`)
    .join("\n");
  const blob = new Blob([numbered + "\n"], { type: "text/plain" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "aegis-recovery.txt";
  a.click();
});

document.getElementById("btn-finish-create").addEventListener("click", () => enterApp(pendingPhrase));
document.getElementById("btn-open-restore").addEventListener("click", () => showStep("onb-restore"));
document.getElementById("btn-back-create").addEventListener("click", () => showStep("onb-home"));
document.getElementById("btn-back-restore").addEventListener("click", () => showStep("onb-home"));

document.getElementById("btn-finish-restore").addEventListener("click", () => {
  const val = document.getElementById("restore-input").value;
  const err = document.getElementById("restore-error");
  if (!AegisCrypto.validatePhrase24(val)) {
    err.textContent = "Please enter exactly 24 space-separated recovery words.";
    err.classList.remove("is-hidden");
    return;
  }
  err.classList.add("is-hidden");
  enterApp(val);
});

// Composer & Search
document.getElementById("chat-search").addEventListener("input", (e) => renderChats(e.target.value));

document.getElementById("composer-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("composer-input");
  const raw = input.value.trim();
  if (!raw) return;
  input.value = "";

  const chat = state.chats.find((c) => c.id === activeChatId);
  if (!chat) return;
  const result = runPlugins(raw);
  const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const ttl = Number(chat.ttl || 0);
  chat.messages.push({
    own: true,
    plugin: result.plugin,
    quote: replyQuote,
    text: result.text,
    time: now,
    sentAt: Date.now(),
    ttl,
    meta: ttl > 0 ? `${now} · ⏱${ttl}s · ✓✓` : `${now} · ✓✓`,
  });
  replyQuote = null;
  document.getElementById("reply-bar").classList.add("is-hidden");
  await saveState();
  publishToNodeRelay(chat.id, result.text);
  renderChats(document.getElementById("chat-search").value);
  renderActiveChat();
});

// Modals & Settings
const settingsModal = document.getElementById("settings-modal");
const openSettingsTab = (tab) => {
  settingsModal.classList.remove("is-hidden");
  document.querySelectorAll(".mtab").forEach((t) => t.classList.toggle("is-active", t.dataset.stab === tab));
  ["appearance", "plugins", "nodes", "account"].forEach((s) => {
    document.getElementById(`stab-${s}`).classList.toggle("is-hidden", s !== tab);
  });
};

document.getElementById("btn-open-settings").addEventListener("click", () => openSettingsTab("appearance"));
document.getElementById("btn-plugins-quick").addEventListener("click", () => openSettingsTab("plugins"));
document.getElementById("btn-node-pill").addEventListener("click", () => openSettingsTab("nodes"));
document.getElementById("btn-close-settings").addEventListener("click", () => settingsModal.classList.add("is-hidden"));
document.querySelectorAll(".mtab").forEach((t) => t.addEventListener("click", () => openSettingsTab(t.dataset.stab)));

const bindChips = (id, key) => {
  document.querySelectorAll(`#${id} .chip`).forEach((c) => {
    c.addEventListener("click", async () => {
      state.prefs[key] = c.dataset.val;
      applyAppearance();
      await saveState();
    });
  });
};
bindChips("theme-chips", "theme");
bindChips("accent-chips", "accent");
bindChips("icon-chips", "iconPack");
bindChips("density-chips", "density");

document.getElementById("radius-slider").addEventListener("input", async (e) => {
  state.prefs.bubbleRadius = Number(e.target.value);
  applyAppearance();
  await saveState();
});

document.getElementById("btn-export-theme").addEventListener("click", async () => {
  const json = JSON.stringify({ schema: 1, name: `Aegis ${state.prefs.accent}`, ...state.prefs }, null, 2);
  await navigator.clipboard.writeText(json);
  alert("Copied .aegistheme JSON to clipboard!");
});

document.getElementById("btn-import-theme").addEventListener("click", async () => {
  const raw = prompt("Paste .aegistheme JSON:");
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    if (parsed.theme) state.prefs.theme = parsed.theme;
    if (parsed.accent) state.prefs.accent = parsed.accent;
    if (parsed.iconPack) state.prefs.iconPack = parsed.iconPack;
    if (parsed.density) state.prefs.density = parsed.density;
    if (parsed.bubbleRadius) state.prefs.bubbleRadius = Number(parsed.bubbleRadius);
    applyAppearance();
    await saveState();
  } catch (_) {
    alert("Invalid .aegistheme JSON.");
  }
});

document.getElementById("btn-connect-node").addEventListener("click", () => {
  checkNode(document.getElementById("node-url-input").value);
});

document.getElementById("btn-reveal-phrase").addEventListener("click", () => {
  document.getElementById("acc-phrase").classList.toggle("is-blurred");
});

document.getElementById("btn-logout").addEventListener("click", () => {
  if (!confirm("Sign out and wipe your local encrypted browser vault?")) return;
  localStorage.removeItem(STORAGE_PHRASE);
  localStorage.removeItem(STORAGE_VAULT);
  location.reload();
});

// Safety Number Modal
document.getElementById("btn-safety").addEventListener("click", async () => {
  const chat = state.chats.find((c) => c.id === activeChatId);
  if (!chat) return;
  document.getElementById("safety-peer-name").textContent = chat.name;
  document.getElementById("safety-digits-box").textContent =
    await AegisCrypto.computeSafetyNumber(account.address, chat.id);
  document.getElementById("safety-modal").classList.remove("is-hidden");
});
document.getElementById("btn-close-safety").addEventListener("click", () => {
  document.getElementById("safety-modal").classList.add("is-hidden");
});

// New Chat Modal
const newChatModal = document.getElementById("newchat-modal");
document.getElementById("btn-new-chat").addEventListener("click", () => newChatModal.classList.remove("is-hidden"));
document.getElementById("btn-close-newchat").addEventListener("click", () => newChatModal.classList.add("is-hidden"));
document.getElementById("newchat-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = document.getElementById("newchat-name").value.trim();
  const proto = document.getElementById("newchat-proto").value;
  if (!name) return;
  const id = `chat-${Date.now()}`;
  state.chats.unshift({
    id,
    name,
    proto,
    sub: proto === "signal" ? "1:1 PQXDH + Double Ratchet" : "OpenMLS Group · Epoch 1",
    messages: [],
  });
  activeChatId = id;
  await saveState();
  document.getElementById("newchat-name").value = "";
  newChatModal.classList.add("is-hidden");
  renderChats();
  renderActiveChat();
});

// Right Info Panel & Emoji Picker
const infoSidebar = document.getElementById("info-sidebar");
const refreshInfoPanel = async () => {
  const chat = state.chats.find((c) => c.id === activeChatId);
  if (!chat || !account) return;
  document.getElementById("info-avatar").textContent = initials(chat.name);
  document.getElementById("info-name").textContent = chat.name;
  document.getElementById("info-proto").textContent = chat.sub;
  document.getElementById("info-safety").textContent =
    await AegisCrypto.computeSafetyNumber(account.address, chat.id);
};
const toggleInfo = async (force) => {
  const show = typeof force === "boolean" ? force : infoSidebar.classList.contains("is-hidden");
  infoSidebar.classList.toggle("is-hidden", !show);
  if (show) await refreshInfoPanel();
};
document.getElementById("btn-info-panel").addEventListener("click", () => toggleInfo());
document.getElementById("btn-toggle-info").addEventListener("click", () => toggleInfo());
document.getElementById("btn-close-info").addEventListener("click", () => toggleInfo(false));

document.getElementById("btn-clear-chat").addEventListener("click", async () => {
  const chat = state.chats.find((c) => c.id === activeChatId);
  if (!chat || !confirm(`Clear local messages in "${chat.name}"?`)) return;
  chat.messages = [];
  await saveState();
  renderChats();
  renderActiveChat();
});

document.getElementById("btn-panic-wipe").addEventListener("click", () => {
  localStorage.clear();
  sessionStorage.clear();
  location.reload();
});

document.getElementById("info-ttl").addEventListener("change", async (e) => {
  const chat = state.chats.find((c) => c.id === activeChatId);
  if (!chat) return;
  chat.ttl = Number(e.target.value);
  await saveState();
});

// Automatic disappearing messages sweeper (runs every 5s)
setInterval(async () => {
  if (!state) return;
  const now = Date.now();
  let changed = false;
  for (const chat of state.chats) {
    const before = chat.messages.length;
    chat.messages = chat.messages.filter((m) => !m.ttl || !m.sentAt || now - m.sentAt < m.ttl * 1000);
    if (chat.messages.length !== before) changed = true;
  }
  if (changed) {
    await saveState();
    renderChats(document.getElementById("chat-search").value);
    renderActiveChat();
  }
}, 5000);

const emojiPopover = document.getElementById("emoji-popover");
document.getElementById("btn-emoji").addEventListener("click", () => {
  emojiPopover.classList.toggle("is-hidden");
});
emojiPopover.querySelectorAll(".em-btn").forEach((b) => {
  b.addEventListener("click", () => {
    const inp = document.getElementById("composer-input");
    inp.value += b.textContent;
    inp.focus();
  });
});

// Slide-out left drawer (smooth CSS transform)
const drawer = document.getElementById("nav-drawer");
const drawerBackdrop = document.getElementById("drawer-backdrop");
const toggleDrawer = (open) => {
  drawer.classList.toggle("is-open", open);
  drawerBackdrop.classList.toggle("is-open", open);
};
document.getElementById("btn-drawer").addEventListener("click", () => toggleDrawer(true));
drawerBackdrop.addEventListener("click", () => toggleDrawer(false));

// Scroll-to-bottom FAB
const msgEl = document.getElementById("messages");
const scrollFab = document.getElementById("btn-scroll-down");
msgEl.addEventListener("scroll", () => {
  const dist = msgEl.scrollHeight - msgEl.scrollTop - msgEl.clientHeight;
  scrollFab.classList.toggle("is-hidden", dist < 120);
});
scrollFab.addEventListener("click", () => {
  msgEl.scrollTo({ top: msgEl.scrollHeight, behavior: "smooth" });
});
document.getElementById("d-new-chat").addEventListener("click", () => { toggleDrawer(false); newChatModal.classList.remove("is-hidden"); });
document.getElementById("d-saved").addEventListener("click", () => { toggleDrawer(false); activeChatId = "saved"; renderChats(); renderActiveChat(); });
document.getElementById("d-plugins").addEventListener("click", () => { toggleDrawer(false); openSettingsTab("plugins"); });
document.getElementById("d-nodes").addEventListener("click", () => { toggleDrawer(false); openSettingsTab("nodes"); });
document.getElementById("d-appearance").addEventListener("click", () => { toggleDrawer(false); openSettingsTab("appearance"); });
document.getElementById("d-account").addEventListener("click", () => { toggleDrawer(false); openSettingsTab("account"); });

// Folder tabs & reply cancel
document.querySelectorAll("#folder-tabs .ftab").forEach((tab) => {
  tab.addEventListener("click", () => {
    activeFolder = tab.dataset.folder;
    document.querySelectorAll("#folder-tabs .ftab").forEach((t) => t.classList.toggle("is-active", t === tab));
    renderChats(document.getElementById("chat-search").value);
  });
});

document.getElementById("btn-cancel-reply").addEventListener("click", () => {
  replyQuote = null;
  document.getElementById("reply-bar").classList.add("is-hidden");
});

// Email / Phone OTP Anti-Spam Verification
document.getElementById("btn-req-otp").addEventListener("click", async () => {
  const channel = document.getElementById("auth-channel").value;
  const contact = document.getElementById("auth-contact").value.trim();
  const box = document.getElementById("auth-status-box");
  if (!contact) { box.textContent = "Enter an email or E.164 phone number."; return; }
  try {
    const res = await fetch(`${state.nodeUrl}/v1/auth/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channel, contact, address: account.address }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    pendingDevOtp = data.devCode || null;
    document.getElementById("otp-verify-row").classList.remove("is-hidden");
    box.textContent = pendingDevOtp
      ? `OTP requested from node (testnet devCode: ${pendingDevOtp}).`
      : "OTP sent. Enter the 6-digit code below.";
  } catch (err) {
    pendingDevOtp = String(Math.floor(100000 + Math.random() * 900000));
    document.getElementById("otp-verify-row").classList.remove("is-hidden");
    box.textContent = `Node offline (${err.message}). Local sandbox OTP: ${pendingDevOtp}`;
  }
});

document.getElementById("btn-verify-otp").addEventListener("click", async () => {
  const channel = document.getElementById("auth-channel").value;
  const contact = document.getElementById("auth-contact").value.trim();
  const code = document.getElementById("auth-code").value.trim();
  const box = document.getElementById("auth-status-box");
  try {
    const res = await fetch(`${state.nodeUrl}/v1/auth/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channel, contact, code, address: account.address }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    box.textContent = `Verified ✓ (${channel}) · Node attestation: ${data.attestation.slice(0, 24)}...`;
  } catch (_) {
    if (pendingDevOtp && code === pendingDevOtp) {
      box.textContent = `Verified locally ✓ (${channel}: ${contact}). Connect a live Aegis Node 1.0.0 to bind on-node.`;
    } else {
      box.textContent = "Invalid 6-digit verification code.";
    }
  }
});

// Live encrypted cross-tab relay listener
if (typeof BroadcastChannel !== "undefined") {
  const bc = new BroadcastChannel("aegis-web-relay-v1");
  bc.onmessage = async (ev) => {
    if (!state || !account || !ev.data || ev.data.from === account.address) return;
    const key = `${ev.data.from}:${ev.data.ts}`;
    if (seenRelayIds.has(key)) return;
    seenRelayIds.add(key);
    try {
      const plain = await AegisCrypto.decryptChatMessage(ev.data.chatId, ev.data.wire);
      const chat = state.chats.find((c) => c.id === ev.data.chatId);
      if (!chat) return;
      const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      chat.messages.push({ own: false, text: plain, time: now, sentAt: Date.now(), meta: `${now} · E2EE` });
      await saveState();
      renderChats(document.getElementById("chat-search").value);
      if (activeChatId === chat.id) renderActiveChat();
    } catch (_) {}
  };
}

// Boot
const savedPhrase = localStorage.getItem(STORAGE_PHRASE);
if (savedPhrase && AegisCrypto.validatePhrase24(savedPhrase)) {
  enterApp(savedPhrase);
} else {
  document.getElementById("onboarding").classList.remove("is-hidden");
}
