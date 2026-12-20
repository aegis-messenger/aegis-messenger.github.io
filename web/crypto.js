// Aegis Web 1.0.0 — Client-Side Web Crypto API Module
// Real SHA-256 / HKDF-SHA256 key derivation, AES-256-GCM vault sealing, and 60-digit Safety Numbers.

const AEGIS_WORDS = [
  "anchor","atlas","aurora","beacon","birch","bliss","border","breeze","bridge","bronze",
  "canyon","carbon","cedar","cipher","citadel","cliff","cloud","cobalt","comet","compass",
  "copper","coral","cosmos","crater","crest","crystal","current","dawn","delta","drift",
  "dune","echo","eclipse","elder","ember","emerald","epoch","equinox","falcon","feather",
  "ferry","fjord","flame","flint","flora","forest","forge","fossil","frost","galaxy",
  "garden","garnet","glacier","glade","gleam","granite","grove","harbor","haven","hawk",
  "hazel","hearth","helium","heron","horizon","indigo","inlet","iron","island","ivory",
  "jade","jasper","jet","juniper","keel","kernel","kestrel","keystone","kinetic","lagoon",
  "lantern","larch","laser","lattice","laurel","ledge","lichen","light","linden","lotus",
  "lunar","lynx","magnet","maple","marble","marine","meadow","mercury","mesa","meteor",
  "mica","mint","mirror","mist","monolith","moss","nebula","nectar","needle","nexus",
  "nimbus","noble","north","nova","oak","oasis","obsidian","ocean","ochre","olive",
  "onyx","opal","orbit","orchid","origin","osprey","otter","oxide","ozone","palace",
  "palm","panther","paradox","path","peak","pearl","pebble","pelican","pendulum","petal",
  "phantom","phoenix","photon","pillar","pine","pioneer","pixel","planet","plasma","plume",
  "polar","poplar","portal","prairie","prism","pulse","pulsar","quartz","quasar","quest",
  "quill","radar","radian","radiant","rain","raven","ray","reef","relay","relic",
  "ridge","ripple","river","robin","rocket","rose","ruby","rune","sable","saffron",
  "sage","sail","salmon","sand","sapphire","saturn","savanna","scarlet","scepter","scout",
  "scroll","seal","sector","seed","sequoia","serene","shadow","shale","shell","shield",
  "shimmer","shore","sierra","signal","silica","silk","silver","sky","slate","snow",
  "solar","solstice","sonar","spark","spectra","sphere","spire","spirit","spruce","star",
  "static","steel","stellar","stone","storm","strata","stream","summit","sun","surge",
  "swift","symbol","talon","tangerine","tempest","terra","thistle","thunder","tide","timber",
  "titan","topaz","torch","torrent","tower","trail","transit","trident","tundra","turbine",
  "twilight","umbra","unison","utopia","vale","valley","valor","vanguard","vapor","vault",
  "vector","velvet","venture","verbena","verdant","vertex","vesper","vessel","vortex","voyage"
];

function toHex(buf) {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function generatePhrase24() {
  const rnd = new Uint8Array(24);
  crypto.getRandomValues(rnd);
  return Array.from(rnd, (b) => AEGIS_WORDS[b % AEGIS_WORDS.length]).join(" ");
}

function validatePhrase24(phrase) {
  const words = phrase.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return words.length === 24;
}

async function deriveAccount(phrase) {
  const normalized = phrase.trim().toLowerCase().split(/\s+/).join(" ");
  const enc = new TextEncoder();
  const rootBytes = await crypto.subtle.digest("SHA-256", enc.encode(`aegis-lab-1/root/${normalized}`));
  const baseKey = await crypto.subtle.importKey("raw", rootBytes, "HKDF", false, ["deriveBits", "deriveKey"]);

  const addrBits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode("aegis-lab-1/payments") },
    baseKey,
    256
  );
  const vaultKey = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode("aegis-lab-1/history") },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
  return {
    phrase: normalized,
    address: toHex(addrBits),
    vaultKey,
  };
}

async function sealVault(vaultKey, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  // Fixed 4 KiB bucket padding so local storage size does not leak exact message length
  const bucket = Math.ceil((4 + raw.length) / 4096) * 4096;
  const padded = new Uint8Array(bucket);
  new DataView(padded.buffer).setUint32(0, raw.length, false);
  padded.set(raw, 4);
  crypto.getRandomValues(padded.subarray(4 + raw.length));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, vaultKey, padded);
  padded.fill(0);
  return JSON.stringify({
    v: 2,
    iv: btoa(String.fromCharCode(...iv)),
    ct: btoa(String.fromCharCode(...new Uint8Array(ct))),
  });
}

async function openVault(vaultKey, raw) {
  const parsed = JSON.parse(raw);
  const iv = Uint8Array.from(atob(parsed.iv), (c) => c.charCodeAt(0));
  const ct = Uint8Array.from(atob(parsed.ct), (c) => c.charCodeAt(0));
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, vaultKey, ct));
  if (parsed.v === 2) {
    const len = new DataView(pt.buffer).getUint32(0, false);
    const slice = pt.subarray(4, 4 + len);
    return JSON.parse(new TextDecoder().decode(slice));
  }
  return JSON.parse(new TextDecoder().decode(pt));
}

async function computeSafetyNumber(localAddr, peerId) {
  const ordered = [localAddr, peerId].sort().join("|");
  let hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`aegis-safety-v1/${ordered}`)));
  let digits = "";
  while (digits.length < 60) {
    for (let i = 0; i < hash.length && digits.length < 60; i += 2) {
      const val = ((hash[i] << 8) | hash[(i + 1) % hash.length]) % 100000;
      digits += String(val).padStart(5, "0");
    }
    hash = new Uint8Array(await crypto.subtle.digest("SHA-256", hash));
  }
  return digits.slice(0, 60).match(/.{1,5}/g).join(" ");
}

async function chatTopic(chatId) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`aegis-lab-1/web-topic/${chatId}`));
  return toHex(hash);
}

async function deriveChatKey(chatId) {
  const enc = new TextEncoder();
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(`aegis-lab-1/web-chat/${chatId}`));
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function encryptChatMessage(chatId, text) {
  const key = await deriveChatKey(chatId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text));
  return JSON.stringify({
    v: 1,
    iv: btoa(String.fromCharCode(...iv)),
    ct: btoa(String.fromCharCode(...new Uint8Array(ct))),
  });
}

async function decryptChatMessage(chatId, wire) {
  const parsed = JSON.parse(wire);
  const key = await deriveChatKey(chatId);
  const iv = Uint8Array.from(atob(parsed.iv), (c) => c.charCodeAt(0));
  const ct = Uint8Array.from(atob(parsed.ct), (c) => c.charCodeAt(0));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return new TextDecoder().decode(pt);
}

window.AegisCrypto = {
  generatePhrase24,
  validatePhrase24,
  deriveAccount,
  sealVault,
  openVault,
  computeSafetyNumber,
  chatTopic,
  encryptChatMessage,
  decryptChatMessage,
};
