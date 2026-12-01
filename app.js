// Tokloops — alles wordt lokaal op het toestel bewaard (IndexedDB).
// Geen account, geen server: nummers, covers, playlists en audio staan op je gsm.

const audio = document.getElementById("audio");
const TT_ORIGIN = "https://www.tiktok.com";

// ---------- Helpers ----------
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (s) => {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};
const thumb = (src) => (src ? `<img class="thumb" src="${esc(src)}" alt="">` : `<div class="thumb"></div>`);
const bigThumb = (src) => (src ? `<img class="big-thumb" src="${esc(src)}" alt="">` : `<div class="big-thumb"></div>`);
const setImg = (el, src) => { el.src = src || ""; el.hidden = !src; };
const countLabel = (n) => `${n} ${n === 1 ? "nummer" : "nummers"}`;
const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
const isLink = (t) => t?.kind === "tiktok";

let toastTimer;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}
const showErr = (e) => toast(`Fout: ${e?.message || e}`);

// Maakt van een afbeelding (File/Blob) een vierkante JPEG van 320px als data-URL.
function imageToDataUrl(blob, size = 320) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      const s = Math.min(img.width, img.height);
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Afbeelding niet leesbaar")); };
    img.src = url;
  });
}

// Haalt het middelste frame uit een (eigen) videobestand als vierkante JPEG-cover.
function middleFrame(file, size = 320) {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(file);
    const cleanup = () => { clearTimeout(timer); v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); };
    const timer = setTimeout(() => { cleanup(); reject(new Error("Geen frame gevonden")); }, 10000);
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.onloadedmetadata = () => {
      const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
      v.currentTime = d / 2;
    };
    v.onseeked = () => {
      try {
        const w = v.videoWidth, h = v.videoHeight;
        if (!w || !h) throw new Error("Geen beeld in dit bestand");
        const s = Math.min(w, h);
        const c = document.createElement("canvas");
        c.width = size;
        c.height = size;
        c.getContext("2d").drawImage(v, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
        const data = c.toDataURL("image/jpeg", 0.8);
        cleanup();
        resolve(data);
      } catch (err) { cleanup(); reject(err); }
    };
    v.onerror = () => { cleanup(); reject(new Error("Video niet leesbaar")); };
    v.src = url;
  });
}

// ---------- Geluid uit een eigen videobestand halen (mp3) ----------
let lamePromise;
function loadLame() {
  lamePromise ??= new Promise((resolve, reject) => {
    if (window.lamejs?.Mp3Encoder) return resolve(window.lamejs);
    const s = document.createElement("script");
    s.src = "vendor/lame.min.js";
    s.onload = () => (window.lamejs?.Mp3Encoder ? resolve(window.lamejs) : reject(new Error("MP3-encoder niet geladen")));
    s.onerror = () => { lamePromise = null; reject(new Error("MP3-encoder niet geladen")); };
    document.head.appendChild(s);
  });
  return lamePromise;
}

async function decodeAudio(arrayBuffer) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  let ctx;
  try { ctx = new Ctx({ sampleRate: 44100 }); } catch { ctx = new Ctx(); }
  try {
    return await new Promise((resolve, reject) => {
      const p = ctx.decodeAudioData(arrayBuffer, resolve, reject);
      if (p?.then) p.then(resolve, reject);
    });
  } finally {
    ctx.close?.().catch(() => {});
  }
}

const toInt16 = (f32) => {
  const out = new Int16Array(f32.length);
  for (let i = 0; i < f32.length; i++) {
    const v = Math.max(-1, Math.min(1, f32[i]));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return out;
};

async function videoToMp3(file, kbps = 160) {
  const [lame, buf] = await Promise.all([loadLame(), file.arrayBuffer()]);
  const audioBuf = await decodeAudio(buf);
  const channels = Math.min(2, audioBuf.numberOfChannels);
  const encoder = new lame.Mp3Encoder(channels, audioBuf.sampleRate, kbps);
  const left = toInt16(audioBuf.getChannelData(0));
  const right = channels > 1 ? toInt16(audioBuf.getChannelData(1)) : null;
  const parts = [];
  const BLOCK = 1152 * 20;
  for (let i = 0, n = 0; i < left.length; i += BLOCK, n++) {
    const out = right
      ? encoder.encodeBuffer(left.subarray(i, i + BLOCK), right.subarray(i, i + BLOCK))
      : encoder.encodeBuffer(left.subarray(i, i + BLOCK));
    if (out.length) parts.push(new Uint8Array(out));
    if (n % 40 === 39) await new Promise((r) => setTimeout(r)); // scherm niet laten bevriezen
  }
  const end = encoder.flush();
  if (end.length) parts.push(new Uint8Array(end));
  return { blob: new Blob(parts, { type: "audio/mpeg" }), duration: audioBuf.duration };
}

function getDuration(file) {
  return new Promise((resolve) => {
    const a = document.createElement("audio");
    const url = URL.createObjectURL(file);
    const done = (d) => { URL.revokeObjectURL(url); resolve(Number.isFinite(d) ? d : 0); };
    a.preload = "metadata";
    a.onloadedmetadata = () => done(a.duration);
    a.onerror = () => done(0);
    a.src = url;
  });
}

// ---------- Opslag op het toestel (IndexedDB) ----------
let dbPromise;
function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("tokloops", 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore("audio");                       // id -> Blob
      d.createObjectStore("tracks", { keyPath: "id" });   // nummers en links
      d.createObjectStore("playlists", { keyPath: "id" });
      d.createObjectStore("meta");                        // instellingen
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
function tx(storeName, mode, fn) {
  return openDb().then((conn) => new Promise((resolve, reject) => {
    const t = conn.transaction(storeName, mode);
    const req = fn(t.objectStore(storeName));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}
const db = {
  get: (s, k) => tx(s, "readonly", (o) => o.get(k)),
  all: (s) => tx(s, "readonly", (o) => o.getAll()),
  keys: (s) => tx(s, "readonly", (o) => o.getAllKeys()),
  put: (s, v, k) => tx(s, "readwrite", (o) => (k === undefined ? o.put(v) : o.put(v, k))),
  del: (s, k) => tx(s, "readwrite", (o) => o.delete(k)),
};

// ---------- State ----------
const state = {
  tracks: new Map(),     // id -> { id, kind: "file" | "tiktok", title, artist, cover, ... }
  playlists: new Map(),  // id -> { id, name, cover, trackIds, createdAt }
  localIds: new Set(),   // ids waarvan het audiobestand op dit toestel staat
  openPlaylistId: null,
  context: [],
  order: [],
  pos: -1,
  shuffle: false,
  repeat: "off",         // off | all | one
  currentId: null,
  currentObjUrl: null,
  mode: "audio",         // "audio" (eigen bestand) of "tiktok" (ingesloten speler)
  tt: { playing: false, time: 0, duration: 0 },
  suggestion: null,
};

// ---------- Opslaan / wijzigen ----------
async function saveTrack(t) {
  await db.put("tracks", t);
  state.tracks.set(t.id, t);
  renderAll();
}
async function updateTrack(id, patch) {
  const t = state.tracks.get(id);
  if (!t) return;
  const next = { ...t, ...patch };
  await db.put("tracks", next);
  state.tracks.set(id, next);
  renderAll();
}
async function savePlaylist(p) {
  await db.put("playlists", p);
  state.playlists.set(p.id, p);
  renderAll();
}
async function updatePlaylist(id, patch) {
  const p = state.playlists.get(id);
  if (!p) return;
  await savePlaylist({ ...p, ...patch });
}

// ---------- Opstarten ----------
async function init() {
  try {
    const [tracks, playlists, audioKeys, prefs] = await Promise.all([
      db.all("tracks"), db.all("playlists"), db.keys("audio"), db.get("meta", "prefs"),
    ]);
    state.tracks = new Map(tracks.map((t) => [t.id, t]));
    state.playlists = new Map(playlists.map((p) => [p.id, p]));
    state.localIds = new Set(audioKeys);
    if (prefs) { state.shuffle = !!prefs.shuffle; state.repeat = prefs.repeat || "off"; }
  } catch (e) {
    toast(`Opslag niet beschikbaar: ${e?.message || e}`);
  }
  renderAll();
  // Vraag de browser om je opgeslagen audio niet automatisch op te ruimen.
  navigator.storage?.persist?.().catch(() => {});
  handleSharedLink();
  checkClipboard();
}
const savePrefs = () => db.put("meta", { shuffle: state.shuffle, repeat: state.repeat }, "prefs").catch(() => {});

// ---------- Rendering ----------
function renderAll() {
  renderLibrary();
  renderPlaylists();
  if (state.openPlaylistId) renderPlaylistView();
  updatePlayerUI();
}

const sortedTracks = () => [...state.tracks.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

function isPlayable(id) {
  const t = state.tracks.get(id);
  if (!t) return false;
  return isLink(t) ? navigator.onLine : state.localIds.has(id);
}

function trackRow(t, extraButtons) {
  const playable = isPlayable(t.id);
  const note = isLink(t)
    ? `<span class="tag">TikTok</span>`
    : (state.localIds.has(t.id) ? "" : " · niet op dit apparaat");
  return `
    <li class="row ${playable ? "" : "dim"} ${t.id === state.currentId ? "now" : ""}" data-id="${esc(t.id)}">
      ${thumb(t.cover)}
      <div class="meta">
        <div class="title">${esc(t.title)}</div>
        <div class="sub">${note}${esc(t.artist || "")}</div>
      </div>
      ${extraButtons}
    </li>`;
}

function renderLibrary() {
  const tracks = sortedTracks();
  $("#trackList").innerHTML = tracks.length
    ? tracks.map((t) => trackRow(t, `<button class="icon" data-edit="${esc(t.id)}" aria-label="Bewerken">✎</button>`)).join("")
    : `<li class="empty">Nog niets hier. Kopieer een TikTok-link of tik op “+ Upload” om een audiobestand toe te voegen.</li>`;
}

function renderPlaylists() {
  const pls = [...state.playlists.values()].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  $("#playlistGrid").innerHTML = pls.length
    ? pls.map((p) => `
        <button class="card" data-pl="${esc(p.id)}">
          ${thumb(p.cover)}
          <span>${esc(p.name)}</span>
          <small>${countLabel((p.trackIds || []).filter((id) => state.tracks.has(id)).length)}</small>
        </button>`).join("")
    : `<p class="empty">Nog geen playlists. Maak er een met “+ Playlist”.</p>`;
}

function renderPlaylistView() {
  const p = state.playlists.get(state.openPlaylistId);
  if (!p) return closePlaylist();
  const ids = (p.trackIds || []).filter((id) => state.tracks.has(id));
  $("#playlistView").innerHTML = `
    <button class="btn ghost small" data-action="back">← Terug</button>
    <div class="pl-head">
      ${bigThumb(p.cover)}
      <div>
        <h2>${esc(p.name)}</h2>
        <p class="sub">${countLabel(ids.length)}</p>
      </div>
    </div>
    <div class="pl-actions">
      <button class="btn primary" data-action="play">▶ Speel</button>
      <button class="btn" data-action="shuffle">🔀 Shuffle</button>
      <button class="btn small" data-action="add">+ Nummers</button>
      <button class="btn small" data-action="editpl">Bewerken</button>
      <button class="btn small danger" data-action="delpl">Verwijderen</button>
    </div>
    <ol class="list">
      ${ids.length ? ids.map((id, i) => trackRow(state.tracks.get(id), `
          <button class="icon" data-move="-1" data-id-move="${esc(id)}" aria-label="Omhoog" ${i === 0 ? "disabled" : ""}>↑</button>
          <button class="icon" data-move="1" data-id-move="${esc(id)}" aria-label="Omlaag" ${i === ids.length - 1 ? "disabled" : ""}>↓</button>
          <button class="icon" data-remove="${esc(id)}" aria-label="Uit playlist halen">✕</button>`)).join("")
        : `<li class="empty">Lege playlist.</li>`}
    </ol>`;
}

const isPlaying = () => (state.mode === "tiktok" ? state.tt.playing : !audio.paused);

function updatePlayerUI() {
  const t = state.tracks.get(state.currentId);
  $("#player").classList.toggle("hidden", !t);
  if (!t) closeNowPlaying();
  document.body.classList.toggle("has-player", !!t);
  if (t) {
    $("#pTitle").textContent = t.title;
    $("#pArtist").textContent = t.artist || "";
    // Lege, transparante afbeelding als er geen cover is, zodat het vak blijft staan.
    $("#pCover").src = t.cover || "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
    setMediaSession(t);
    $("#npTitle").textContent = t.title;
    $("#npArtist").textContent = t.artist || "";
    setImg($("#npCover"), t.cover);
  }
  const playing = isPlaying();
  $("#playBtn").classList.toggle("playing", playing);
  $("#playBtn").setAttribute("aria-label", playing ? "Pauzeren" : "Afspelen");
  $("#shuffleBtn").classList.toggle("on", state.shuffle);
  $("#repeatBtn").classList.toggle("on", state.repeat !== "off");
  $("#repeatBtn").classList.toggle("one", state.repeat === "one");
  $("#videoBtn").classList.toggle("hidden", state.mode !== "tiktok");
}

function updateProgress() {
  const cur = state.mode === "tiktok" ? state.tt.time : audio.currentTime;
  const d = (state.mode === "tiktok" ? state.tt.duration : audio.duration) || 0;
  $("#seek").value = d ? (cur / d) * 1000 : 0;
  $("#curTime").textContent = fmt(cur);
  $("#totTime").textContent = fmt(d);
}

// ---------- Nu aan het spelen (grote cover) ----------
function openNowPlaying() { $("#np").classList.remove("hidden"); }
function closeNowPlaying() { $("#np").classList.add("hidden"); }
$("#npClose").onclick = closeNowPlaying;

// ---------- Tabs & navigatie ----------
function switchTab(name) {
  $$(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  $$(".tab-panel").forEach((p) => p.classList.toggle("hidden", p.id !== `tab-${name}`));
}
$$(".tab").forEach((b) => (b.onclick = () => switchTab(b.dataset.tab)));

function openPlaylist(id) {
  state.openPlaylistId = id;
  $("#playlistGrid").classList.add("hidden");
  $("#playlistView").classList.remove("hidden");
  renderPlaylistView();
}
function closePlaylist() {
  state.openPlaylistId = null;
  $("#playlistView").classList.add("hidden");
  $("#playlistView").innerHTML = "";
  $("#playlistGrid").classList.remove("hidden");
}

$("#playlistGrid").onclick = (e) => {
  const card = e.target.closest("[data-pl]");
  if (card) openPlaylist(card.dataset.pl);
};

$("#playlistView").onclick = (e) => {
  const p = state.playlists.get(state.openPlaylistId);
  if (!p) return;
  const ids = (p.trackIds || []).filter((id) => state.tracks.has(id));

  const rm = e.target.closest("[data-remove]");
  if (rm) {
    updatePlaylist(p.id, { trackIds: (p.trackIds || []).filter((x) => x !== rm.dataset.remove) }).catch(showErr);
    return;
  }
  const mv = e.target.closest("[data-move]");
  if (mv) {
    const list = [...(p.trackIds || [])];
    const from = list.indexOf(mv.dataset.idMove);
    const to = from + Number(mv.dataset.move);
    if (from < 0 || to < 0 || to >= list.length) return;
    [list[from], list[to]] = [list[to], list[from]];
    updatePlaylist(p.id, { trackIds: list }).catch(showErr);
    return;
  }
  const action = e.target.closest("[data-action]")?.dataset.action;
  if (action) {
    switch (action) {
      case "back": return closePlaylist();
      case "play": return playContext(ids);
      case "shuffle": state.shuffle = true; savePrefs(); return playContext(ids);
      case "add": return openAddDialog();
      case "editpl": return openPlaylistDialog(p.id);
      case "delpl": return deletePlaylist(p.id);
    }
  }
  const row = e.target.closest("li[data-id]");
  if (row) playContext(ids, row.dataset.id);
};

$("#trackList").onclick = (e) => {
  const edit = e.target.closest("[data-edit]");
  if (edit) return openTrackEdit(edit.dataset.edit);
  const row = e.target.closest("li[data-id]");
  if (row) playContext(sortedTracks().map((t) => t.id), row.dataset.id);
};

$("#playAll").onclick = () => playContext(sortedTracks().map((t) => t.id));
$("#shuffleAll").onclick = () => { state.shuffle = true; savePrefs(); playContext(sortedTracks().map((t) => t.id)); };
$("#newPlaylistBtn").onclick = () => openPlaylistDialog(null);

// ---------- Eigen audiobestanden uploaden ----------
$("#fileInput").onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  if (!files.length) return;
  toast(`Toevoegen: ${files.length} bestand(en)…`);
  for (const file of files) {
    const id = newId();
    try {
      const isVideo = file.type.startsWith("video/");
      let stored = file;
      let duration = await getDuration(file);
      let cover = "";
      if (isVideo) {
        // Eigen videobestand: middelste frame wordt de cover, en alleen het
        // geluid wordt bewaard (als mp3). De video zelf wordt niet opgeslagen.
        cover = await middleFrame(file).catch(() => "");
        toast(`Geluid uit “${file.name}” halen…`);
        try {
          const mp3 = await videoToMp3(file);
          stored = mp3.blob;
          duration = mp3.duration;
        } catch (err) {
          toast("Geluid apart zetten lukte niet; de video wordt bewaard.");
        }
      }
      await db.put("audio", stored, id);
      state.localIds.add(id);
      await saveTrack({
        id,
        kind: "file",
        title: file.name.replace(/\.[^.]+$/, ""),
        artist: "",
        cover,
        duration,
        createdAt: Date.now(),
      });
    } catch (err) {
      toast(`Opslaan van “${file.name}” mislukt: ${err?.message || err}`);
    }
  }
};

// ---------- TikTok-links: klembord, delen en plakken ----------
const LINK_RE = /https?:\/\/(?:[a-z0-9-]+\.)*tiktok\.com\/[^\s"'<>]+/i;
const findLink = (text) => (typeof text === "string" ? text.match(LINK_RE)?.[0].replace(/[),.!?]+$/, "") ?? null : null);
const videoIdFrom = (url) => url?.match(/\/(?:video|photo)\/(\d+)/)?.[1] ?? null;
const linkKey = (url) => videoIdFrom(url) || String(url).split("?")[0].replace(/\/$/, "").toLowerCase();

function hasLink(url) {
  const key = linkKey(url);
  return [...state.tracks.values()].some((t) => isLink(t) && (t.videoId === key || linkKey(t.url) === key));
}

let lastClipText = null;
let clipBusy = false;
// Leest het klembord. Automatisch (bij openen/terugkeren naar de app) of
// handmatig via de knop "Plak link" (nodig op iPhone, waar lezen een tik vereist).
async function checkClipboard({ manual = false } = {}) {
  if (clipBusy) return;
  if (!navigator.clipboard?.readText) { if (manual) promptForLink(); return; }
  clipBusy = true;
  try {
    let text;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      if (manual) promptForLink();
      return;
    }
    if (!manual && text === lastClipText) return;
    lastClipText = text;
    const link = findLink(text);
    if (!link) { if (manual) promptForLink(); return; }
    await suggestLink(link, { manual });
  } finally {
    clipBusy = false;
  }
}

async function suggestLink(link, { manual = false } = {}) {
  if (hasLink(link)) {
    if (manual) toast("Deze link staat al in je bibliotheek.");
    return;
  }
  const dismissed = (await db.get("meta", "dismissed").catch(() => null)) || [];
  if (!manual && dismissed.includes(linkKey(link))) return;
  state.suggestion = link;
  $("#suggestLink").textContent = link;
  $("#suggest").classList.remove("hidden");
}
function hideSuggestion() {
  state.suggestion = null;
  $("#suggest").classList.add("hidden");
}
$("#suggestAdd").onclick = () => {
  const link = state.suggestion;
  hideSuggestion();
  if (link) addLink(link).catch(showErr);
};
$("#suggestDismiss").onclick = async () => {
  const link = state.suggestion;
  hideSuggestion();
  if (!link) return;
  const dismissed = (await db.get("meta", "dismissed").catch(() => null)) || [];
  dismissed.push(linkKey(link));
  db.put("meta", dismissed.slice(-300), "dismissed").catch(() => {});
};

window.addEventListener("focus", () => checkClipboard());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") checkClipboard();
});
$("#pasteBtn").onclick = () => checkClipboard({ manual: true });

function promptForLink() {
  $("#linkInput").value = "";
  $("#linkDialog").showModal();
}
$("#linkForm").onsubmit = (e) => {
  e.preventDefault();
  const link = findLink($("#linkInput").value);
  $("#linkDialog").close();
  if (!link) return toast("Geen geldige TikTok-link.");
  if (hasLink(link)) return toast("Deze link staat al in je bibliotheek.");
  addLink(link).catch(showErr);
};

// Gedeeld vanuit de TikTok-app via "Delen → Tokloops" (Android, geïnstalleerde app).
function handleSharedLink() {
  const p = new URLSearchParams(location.search);
  const text = [p.get("url"), p.get("text"), p.get("title")].filter(Boolean).join(" ");
  if (!text) return;
  history.replaceState(null, "", location.pathname);
  const link = findLink(text);
  if (link) suggestLink(link, { manual: true });
  else toast("Geen TikTok-link gevonden in wat je deelde.");
}

async function addLink(url) {
  const t = {
    id: newId(),
    kind: "tiktok",
    url,
    videoId: videoIdFrom(url),
    title: "TikTok",
    artist: "",
    cover: "",
    createdAt: Date.now(),
  };
  await saveTrack(t);
  toast("Link toegevoegd");
  enrichLink(t.id);
}

// Haalt titel, maker en thumbnail op via TikTok's openbare oEmbed.
async function enrichLink(id) {
  const t = state.tracks.get(id);
  if (!t) return;
  let info;
  try {
    const r = await fetch(`${TT_ORIGIN}/oembed?url=${encodeURIComponent(t.url)}`);
    if (!r.ok) return;
    info = await r.json();
  } catch {
    return; // offline of geblokkeerd: de link werkt nog steeds
  }
  const cur = state.tracks.get(id);
  if (!cur) return;
  const patch = {};
  if (!cur.videoId && info.embed_product_id) patch.videoId = String(info.embed_product_id);
  if (cur.title === "TikTok") {
    const caption = String(info.title || "").replace(/#\S+/g, "").replace(/\s+/g, " ").trim();
    patch.title = (caption || (info.author_name ? `TikTok van ${info.author_name}` : "TikTok")).slice(0, 100);
  }
  if (!cur.artist && info.author_name) patch.artist = info.author_name;
  if (!cur.cover && info.thumbnail_url) patch.cover = await imageUrlToDataUrl(info.thumbnail_url);
  if (Object.keys(patch).length) await updateTrack(id, patch).catch(() => {});
}
async function imageUrlToDataUrl(url) {
  try {
    const r = await fetch(url);
    if (!r.ok) return "";
    return await imageToDataUrl(await r.blob());
  } catch {
    return "";
  }
}

// ---------- Afspelen ----------
function shuffled(ids, firstId = null) {
  const arr = [...ids];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (firstId && arr.includes(firstId)) {
    arr.splice(arr.indexOf(firstId), 1);
    arr.unshift(firstId);
  }
  return arr;
}

async function playContext(ids, startId = null) {
  const playable = ids.filter(isPlayable);
  if (startId && !playable.includes(startId)) {
    const t = state.tracks.get(startId);
    return toast(isLink(t)
      ? "Geen internet: TikTok-links spelen alleen online."
      : "Dit nummer staat niet op dit apparaat.");
  }
  if (!playable.length) return toast("Niets om af te spelen.");
  state.context = playable;
  state.order = state.shuffle ? shuffled(playable, startId) : [...playable];
  state.pos = startId ? state.order.indexOf(startId) : 0;
  await loadCurrent(true);
  if (state.mode === "audio" && state.currentId) openNowPlaying();
}

function skipMissing(id, msg) {
  toast(msg);
  state.order.splice(state.pos, 1);
  state.context = state.context.filter((x) => x !== id);
  state.pos--;
  if (state.order.length) return next();
  return stopPlayback();
}

function releaseAudio() {
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  if (state.currentObjUrl) URL.revokeObjectURL(state.currentObjUrl);
  state.currentObjUrl = null;
}

async function loadCurrent(autoplay) {
  const id = state.order[state.pos];
  if (!id) return;
  const t = state.tracks.get(id);
  if (!t) return skipMissing(id, "Nummer niet gevonden");
  if (isLink(t)) { closeNowPlaying(); return loadTikTok(t); }

  closeTikTok();
  state.mode = "audio";
  const blob = await db.get("audio", id).catch(() => undefined);
  if (!blob) return skipMissing(id, "Audio niet gevonden op dit apparaat");
  if (state.currentObjUrl) URL.revokeObjectURL(state.currentObjUrl);
  state.currentObjUrl = URL.createObjectURL(blob);
  state.currentId = id;
  audio.src = state.currentObjUrl;
  fadeInActive = false;
  audio.volume = 1;
  renderAll();
  if (autoplay) audio.play().catch(() => {});
}

// --- TikTok: officiële ingesloten speler (alleen online) ---
async function loadTikTok(t) {
  releaseAudio();
  state.mode = "tiktok";
  state.currentId = t.id;
  state.tt = { playing: false, time: 0, duration: 0 };
  if (!t.videoId) await enrichLink(t.id);
  const cur = state.tracks.get(t.id) || t;
  openTikTok(cur);
  renderAll();
}

function openTikTok(t) {
  $("#ttOpen").href = t.url;
  const loop = state.repeat === "one" ? 1 : 0;
  $("#ttBody").innerHTML = t.videoId
    ? `<iframe id="ttFrame" title="TikTok-speler"
         src="${TT_ORIGIN}/player/v1/${encodeURIComponent(t.videoId)}?autoplay=1&loop=${loop}&music_info=1&description=1&rel=0"
         allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen></iframe>`
    : `<p class="empty">Deze video kan hier niet ingesloten worden. Open hem in TikTok.</p>`;
  $("#ttSheet").classList.remove("hidden", "min");
}
function closeTikTok() {
  $("#ttBody").innerHTML = "";
  $("#ttSheet").classList.add("hidden");
}
function ttSend(type, value) {
  const frame = $("#ttFrame");
  if (!frame?.contentWindow) return;
  const msg = { type, "x-tiktok-player": true };
  if (value !== undefined) msg.value = value;
  frame.contentWindow.postMessage(msg, TT_ORIGIN);
}
window.addEventListener("message", (e) => {
  if (e.origin !== TT_ORIGIN || state.mode !== "tiktok") return;
  let d = e.data;
  if (typeof d === "string") { try { d = JSON.parse(d); } catch { return; } }
  if (!d || !d["x-tiktok-player"]) return;
  switch (d.type) {
    case "onPlayerReady":
      ttSend("play");
      break;
    case "onStateChange":
      if (d.value === 0) { state.tt.playing = false; next(false); }      // afgelopen
      else if (d.value === 1) state.tt.playing = true;                    // speelt
      else if (d.value === 2) state.tt.playing = false;                   // gepauzeerd
      updatePlayerUI();
      break;
    case "onCurrentTime":
      state.tt.time = Number(d.value?.currentTime) || 0;
      state.tt.duration = Number(d.value?.duration) || 0;
      updateProgress();
      break;
  }
});
$("#ttHide").onclick = () => $("#ttSheet").classList.add("min");
$("#videoBtn").onclick = () => $("#ttSheet").classList.toggle("min");

// --- Bediening (werkt voor beide soorten) ---
function togglePlay() {
  if (state.mode === "tiktok") {
    ttSend(state.tt.playing ? "pause" : "play");
    state.tt.playing = !state.tt.playing;
    updatePlayerUI();
  } else if (audio.paused) {
    audio.play().catch(() => {});
  } else {
    audio.pause();
  }
}
function restartCurrent({ loop = false } = {}) {
  if (state.mode === "tiktok") { ttSend("seekTo", 0); ttSend("play"); return; }
  if (loop) { fadeInActive = true; audio.volume = 0; } // zacht opnieuw beginnen
  audio.currentTime = 0;
  audio.play().catch(() => {});
}

// --- Fade bij herhalen (eigen bestanden) ---
// Op het einde zacht uitfaden en na elke herhaling zacht weer infaden.
// De eerste keer afspelen begint gewoon op vol volume.
const FADE_SECONDS = 1.5;
let fadeInActive = false;
const willLoop = () => state.repeat === "one" || (state.repeat === "all" && state.order.length === 1);
function fadeLength() {
  const d = audio.duration;
  return Number.isFinite(d) && d > 0 ? Math.min(FADE_SECONDS, d * 0.2) : FADE_SECONDS;
}
function applyFade() {
  if (state.mode !== "audio" || !state.currentObjUrl) return;
  const t = audio.currentTime;
  const d = audio.duration;
  const f = fadeLength();
  let v = 1;
  if (fadeInActive) {
    if (t < f) v = Math.min(v, t / f);
    else fadeInActive = false;
  }
  if (willLoop() && Number.isFinite(d) && d - t < f) v = Math.min(v, Math.max(0, (d - t) / f));
  const vol = Math.max(0, Math.min(1, v));
  if (audio.volume !== vol && (Math.abs(audio.volume - vol) > 0.005 || vol === 0 || vol === 1)) audio.volume = vol;
}
// Vloeiend terwijl de app open is; met scherm uit via "timeupdate" hieronder.
setInterval(() => { if (!audio.paused) applyFade(); }, 50);

function next(manual = true) {
  if (!state.order.length) return;
  if (!manual && willLoop()) return restartCurrent({ loop: true });
  let p = state.pos + 1;
  if (p >= state.order.length) {
    if (state.repeat !== "all") {
      if (state.mode === "audio") audio.pause();
      return updatePlayerUI();
    }
    p = 0;
  }
  state.pos = p;
  loadCurrent(true);
}

function prev() {
  const time = state.mode === "tiktok" ? state.tt.time : audio.currentTime;
  if (time > 3) return restartCurrent();
  state.pos = Math.max(0, state.pos - 1);
  loadCurrent(true);
}

function toggleShuffle() {
  state.shuffle = !state.shuffle;
  savePrefs();
  if (state.context.length) {
    state.order = state.shuffle ? shuffled(state.context, state.currentId) : [...state.context];
    state.pos = state.order.indexOf(state.currentId);
  }
  updatePlayerUI();
}

function stopPlayback() {
  releaseAudio();
  closeTikTok();
  closeNowPlaying();
  Object.assign(state, { currentId: null, order: [], context: [], pos: -1, mode: "audio" });
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
  renderAll();
}

function setMediaSession(t) {
  if (!("mediaSession" in navigator) || !t || typeof MediaMetadata === "undefined") return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist || "",
    album: "Tokloops",
    artwork: t.cover?.startsWith("data:") ? [{ src: t.cover, sizes: "320x320", type: "image/jpeg" }] : [],
  });
}

if ("mediaSession" in navigator) {
  const m = navigator.mediaSession;
  const on = (action, fn) => { try { m.setActionHandler(action, fn); } catch { /* niet ondersteund */ } };
  on("play", () => { if (!isPlaying()) togglePlay(); });
  on("pause", () => { if (isPlaying()) togglePlay(); });
  on("previoustrack", () => prev());
  on("nexttrack", () => next());
  on("seekto", (d) => {
    if (state.mode === "tiktok") ttSend("seekTo", d.seekTime);
    else audio.currentTime = d.seekTime;
  });
}

// Zorgt dat de tijdlijn op het vergrendelscherm klopt.
function syncMediaPosition() {
  if (!("mediaSession" in navigator) || state.mode !== "audio") return;
  navigator.mediaSession.playbackState = audio.paused ? "paused" : "playing";
  if (navigator.mediaSession.setPositionState && Number.isFinite(audio.duration) && audio.duration > 0) {
    try {
      navigator.mediaSession.setPositionState({
        duration: audio.duration,
        playbackRate: audio.playbackRate,
        position: Math.min(audio.currentTime, audio.duration),
      });
    } catch { /* sommige browsers weigeren dit; niet erg */ }
  }
}

audio.addEventListener("ended", () => next(false));
audio.addEventListener("timeupdate", () => { applyFade(); updateProgress(); });
audio.addEventListener("loadedmetadata", () => { updateProgress(); syncMediaPosition(); });
audio.addEventListener("play", () => { updatePlayerUI(); syncMediaPosition(); });
audio.addEventListener("pause", () => { updatePlayerUI(); syncMediaPosition(); });
audio.addEventListener("seeked", syncMediaPosition);

let errorStreak = 0; // voorkomt eindeloos doorspringen als niets afspeelbaar is
audio.addEventListener("playing", () => { errorStreak = 0; });
audio.addEventListener("error", () => {
  if (state.mode !== "audio" || !state.currentObjUrl) return;
  errorStreak++;
  toast("Dit bestand kan niet afgespeeld worden.");
  if (state.order.length > 1 && errorStreak < state.order.length) next();
});

$("#playBtn").onclick = togglePlay;
$("#nextBtn").onclick = () => next();
$("#prevBtn").onclick = prev;
$("#shuffleBtn").onclick = toggleShuffle;
$("#repeatBtn").onclick = () => {
  state.repeat = { off: "all", all: "one", one: "off" }[state.repeat];
  savePrefs();
  updatePlayerUI();
};
function openCurrentView() {
  if (state.mode === "tiktok") $("#ttSheet").classList.remove("min");
  else if (state.currentId) openNowPlaying();
}
$("#pCover").onclick = openCurrentView;
$(".pinfo").onclick = openCurrentView;
$("#seek").addEventListener("input", (e) => {
  const frac = e.target.value / 1000;
  if (state.mode === "tiktok") {
    if (state.tt.duration) ttSend("seekTo", frac * state.tt.duration);
  } else if (Number.isFinite(audio.duration)) {
    audio.currentTime = frac * audio.duration;
  }
});
window.addEventListener("online", renderAll);
window.addEventListener("offline", renderAll);

// ---------- Nummer bewerken / verwijderen ----------
let pendingCover = null; // null = niet gewijzigd, "" = verwijderd, string = nieuwe data-URL

function openTrackEdit(id) {
  const t = state.tracks.get(id);
  if (!t) return;
  const d = $("#trackDialog");
  d.dataset.id = id;
  pendingCover = null;
  $("#tTitle").value = t.title || "";
  $("#tArtist").value = t.artist || "";
  setImg($("#tCoverPreview"), t.cover);
  $("#tLink").hidden = !isLink(t);
  if (isLink(t)) $("#tLink").href = t.url;
  d.showModal();
}

$("#tCover").onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    pendingCover = await imageToDataUrl(f);
    setImg($("#tCoverPreview"), pendingCover);
  } catch (err) { showErr(err); }
};
$("#tCoverClear").onclick = () => { pendingCover = ""; setImg($("#tCoverPreview"), ""); };

$("#trackForm").onsubmit = (e) => {
  e.preventDefault();
  const id = $("#trackDialog").dataset.id;
  const patch = {
    title: $("#tTitle").value.trim() || "Naamloos",
    artist: $("#tArtist").value.trim(),
  };
  if (pendingCover !== null) patch.cover = pendingCover;
  updateTrack(id, patch).catch(showErr);
  $("#trackDialog").close();
};

$("#tDelete").onclick = () => {
  const id = $("#trackDialog").dataset.id;
  if (!confirm("Dit nummer verwijderen? Het wordt ook uit alle playlists gehaald.")) return;
  $("#trackDialog").close();
  deleteTrack(id).catch(showErr);
};

async function deleteTrack(id) {
  if (state.currentId === id) stopPlayback();
  state.order = state.order.filter((x) => x !== id);
  state.context = state.context.filter((x) => x !== id);
  for (const p of state.playlists.values()) {
    if ((p.trackIds || []).includes(id)) {
      await updatePlaylist(p.id, { trackIds: p.trackIds.filter((x) => x !== id) });
    }
  }
  await db.del("audio", id).catch(() => {});
  await db.del("tracks", id);
  state.localIds.delete(id);
  state.tracks.delete(id);
  renderAll();
}

// ---------- Playlist maken / bewerken / verwijderen ----------
let pendingPlCover = null;

function openPlaylistDialog(id) {
  const p = id ? state.playlists.get(id) : null;
  const d = $("#plDialog");
  d.dataset.id = p ? p.id : "";
  $("#plTitle").textContent = p ? "Playlist bewerken" : "Nieuwe playlist";
  $("#plName").value = p?.name || "";
  pendingPlCover = null;
  setImg($("#plCoverPreview"), p?.cover);
  d.showModal();
}

$("#plCover").onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    pendingPlCover = await imageToDataUrl(f);
    setImg($("#plCoverPreview"), pendingPlCover);
  } catch (err) { showErr(err); }
};
$("#plCoverClear").onclick = () => { pendingPlCover = ""; setImg($("#plCoverPreview"), ""); };

$("#plForm").onsubmit = (e) => {
  e.preventDefault();
  const d = $("#plDialog");
  const id = d.dataset.id;
  const name = $("#plName").value.trim() || "Playlist";
  if (id) {
    const patch = { name };
    if (pendingPlCover !== null) patch.cover = pendingPlCover;
    updatePlaylist(id, patch).catch(showErr);
  } else {
    savePlaylist({ id: newId(), name, cover: pendingPlCover || "", trackIds: [], createdAt: Date.now() }).catch(showErr);
    switchTab("playlists");
  }
  d.close();
};

async function deletePlaylist(id) {
  if (!confirm("Deze playlist verwijderen? De nummers blijven gewoon bestaan.")) return;
  closePlaylist();
  await db.del("playlists", id).catch(showErr);
  state.playlists.delete(id);
  renderAll();
}

// ---------- Nummers toevoegen aan playlist ----------
function openAddDialog() {
  const p = state.playlists.get(state.openPlaylistId);
  if (!p) return;
  const current = new Set(p.trackIds || []);
  const tracks = sortedTracks();
  $("#addList").innerHTML = tracks.length
    ? tracks.map((t) => `
        <label class="row">
          <input type="checkbox" value="${esc(t.id)}" ${current.has(t.id) ? "checked" : ""}>
          ${thumb(t.cover)}
          <div class="meta">
            <div class="title">${esc(t.title)}</div>
            <div class="sub">${isLink(t) ? `<span class="tag">TikTok</span>` : ""}${esc(t.artist || "")}</div>
          </div>
        </label>`).join("")
    : `<p class="empty">Voeg eerst nummers of links toe.</p>`;
  $("#addDialog").showModal();
}

$("#addForm").onsubmit = (e) => {
  e.preventDefault();
  const p = state.playlists.get(state.openPlaylistId);
  if (!p) return;
  const checked = $$("#addList input:checked").map((i) => i.value);
  const kept = (p.trackIds || []).filter((id) => checked.includes(id));
  const added = checked.filter((id) => !kept.includes(id));
  updatePlaylist(p.id, { trackIds: [...kept, ...added] }).catch(showErr);
  $("#addDialog").close();
};

// ---------- Dialogen sluiten ----------
$$("[data-close]").forEach((b) => (b.onclick = () => b.closest("dialog").close()));

init();
