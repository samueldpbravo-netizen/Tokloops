import { firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut, onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, setDoc, updateDoc, deleteDoc, onSnapshot, serverTimestamp, arrayRemove,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ---------- Setup ----------
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
const provider = new GoogleAuthProvider();
const audio = document.getElementById("audio");

// ---------- Helpers ----------
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (s) => {
  if (!Number.isFinite(s)) return "0:00";
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};
const thumb = (src) => (src ? `<img class="thumb" src="${esc(src)}" alt="">` : `<div class="thumb"></div>`);
const bigThumb = (src) => (src ? `<img class="big-thumb" src="${esc(src)}" alt="">` : `<div class="big-thumb"></div>`);
const setImg = (el, src) => { el.src = src || ""; el.hidden = !src; };
const countLabel = (n) => `${n} ${n === 1 ? "nummer" : "nummers"}`;
const createdMs = (t) => t.createdAt?.toMillis?.() ?? Date.now();

let toastTimer;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}
function alertErr(e) {
  toast(e?.code === "permission-denied"
    ? "Geen toegang. Staat je e-mail op de lijst in Firestore-regels?"
    : `Fout: ${e?.message || e}`);
}

// Compresseert een afbeelding tot een vierkante JPEG (320px) als data-URL.
function imageToDataUrl(file, size = 320) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(img.width, img.height);
      const sx = (img.width - s) / 2;
      const sy = (img.height - s) / 2;
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      c.getContext("2d").drawImage(img, sx, sy, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Afbeelding niet leesbaar")); };
    img.src = url;
  });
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

// ---------- Lokale audio (IndexedDB, werkt offline) ----------
// Audio blijft op het apparaat waarop je hem uploadt. Metadata (titel, cover,
// playlists) staat in Firestore en is voor alle drie gedeeld.
let dbPromise;
function openIdb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("tokloops-audio", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("audio");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
function idbTx(mode, fn) {
  return openIdb().then((conn) => new Promise((resolve, reject) => {
    const tx = conn.transaction("audio", mode);
    const req = fn(tx.objectStore("audio"));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}
const saveAudio = (id, blob) => idbTx("readwrite", (s) => s.put(blob, id));
const deleteAudio = (id) => idbTx("readwrite", (s) => s.delete(id));
const loadAudio = (id) => idbTx("readonly", (s) => s.get(id));
const listAudioIds = () => idbTx("readonly", (s) => s.getAllKeys());

// ---------- State ----------
const state = {
  user: null,
  tracks: new Map(),     // id -> track (Firestore)
  playlists: new Map(),  // id -> playlist (Firestore)
  localIds: new Set(),   // track-ids waarvan de audio op dit apparaat staat
  openPlaylistId: null,
  context: [],           // speellijst waaruit gekozen wordt (alleen met audio)
  order: [],             // volgorde van afspelen (shuffled of niet)
  pos: -1,
  shuffle: false,
  repeat: "off",         // off | all | one
  currentId: null,
  currentObjUrl: null,
};

// ---------- Auth ----------
$("#loginBtn").onclick = async () => {
  $("#loginError").textContent = "";
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    if (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment") {
      await signInWithRedirect(auth, provider);
    } else {
      $("#loginError").textContent = e.message;
    }
  }
};
$("#logoutBtn").onclick = () => { stopPlayback(); signOut(auth); };

// Toont fouten van een inlog via redirect (gebruikt als popups geblokkeerd zijn).
getRedirectResult(auth).catch((e) => { $("#loginError").textContent = e.message; });

onAuthStateChanged(auth, (user) => {
  state.user = user;
  $("#login").classList.toggle("hidden", !!user);
  $("#app").classList.toggle("hidden", !user);
  if (user) {
    $("#loginError").textContent = "";
    startListeners();
    // Vraag de browser om de opgeslagen audio niet automatisch op te ruimen.
    navigator.storage?.persist?.().catch(() => {});
  } else {
    stopListeners();
  }
});

// Iemand die niet op de lijst in firestore.rules staat: terug naar het inlogscherm.
function onListenError(e) {
  if (e?.code !== "permission-denied") return alertErr(e);
  stopPlayback();
  signOut(auth).finally(() => {
    $("#loginError").textContent =
      `Geen toegang voor ${e.email || "dit account"}. Vraag om je e-mail toe te voegen aan de lijst.`;
  });
}

// ---------- Firestore-luisteraars ----------
let unsubs = [];
function startListeners() {
  stopListeners();
  const email = state.user?.email;
  const onErr = (e) => onListenError(Object.assign(e, { email }));
  unsubs.push(onSnapshot(collection(db, "tracks"), (snap) => {
    state.tracks = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
    renderAll();
  }, onErr));
  unsubs.push(onSnapshot(collection(db, "playlists"), (snap) => {
    state.playlists = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
    renderAll();
  }, onErr));
  refreshLocalIds();
}
function stopListeners() {
  unsubs.forEach((u) => u());
  unsubs = [];
}
async function refreshLocalIds() {
  try {
    state.localIds = new Set(await listAudioIds());
  } catch {
    state.localIds = new Set();
  }
  renderAll();
}

// ---------- Rendering ----------
function renderAll() {
  renderLibrary();
  renderPlaylists();
  if (state.openPlaylistId) renderPlaylistView();
  updatePlayerUI();
}

function sortedTracks() {
  return [...state.tracks.values()].sort((a, b) => createdMs(b) - createdMs(a));
}

function renderLibrary() {
  const tracks = sortedTracks();
  $("#trackList").innerHTML = tracks.length
    ? tracks.map((t) => {
        const local = state.localIds.has(t.id);
        return `
          <li class="row ${local ? "" : "dim"} ${t.id === state.currentId ? "now" : ""}" data-id="${esc(t.id)}">
            ${thumb(t.cover)}
            <div class="meta">
              <div class="title">${esc(t.title)}</div>
              <div class="sub">${esc(t.artist || "")}${local ? "" : " · niet op dit apparaat"}</div>
            </div>
            <button class="icon" data-edit="${esc(t.id)}" aria-label="Bewerken">✎</button>
          </li>`;
      }).join("")
    : `<li class="empty">Nog geen nummers. Tik op “+ Upload” om een audiobestand toe te voegen.</li>`;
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
      ${ids.length ? ids.map((id, i) => {
        const t = state.tracks.get(id);
        const local = state.localIds.has(id);
        return `
          <li class="row ${local ? "" : "dim"} ${id === state.currentId ? "now" : ""}" data-id="${esc(id)}">
            ${thumb(t.cover)}
            <div class="meta">
              <div class="title">${esc(t.title)}</div>
              <div class="sub">${esc(t.artist || "")}${local ? "" : " · niet op dit apparaat"}</div>
            </div>
            <button class="icon" data-move="-1" data-id-move="${esc(id)}" aria-label="Omhoog" ${i === 0 ? "disabled" : ""}>↑</button>
            <button class="icon" data-move="1" data-id-move="${esc(id)}" aria-label="Omlaag" ${i === ids.length - 1 ? "disabled" : ""}>↓</button>
            <button class="icon" data-remove="${esc(id)}" aria-label="Uit playlist halen">✕</button>
          </li>`;
      }).join("") : `<li class="empty">Lege playlist.</li>`}
    </ol>`;
}

function updatePlayerUI() {
  const t = state.tracks.get(state.currentId);
  $("#player").classList.toggle("hidden", !t);
  if (t) {
    $("#pTitle").textContent = t.title;
    $("#pArtist").textContent = t.artist || "";
    setImg($("#pCover"), t.cover);
    setMediaSession(t);
  }
  $("#playBtn").classList.toggle("playing", !audio.paused);
  $("#playBtn").setAttribute("aria-label", audio.paused ? "Afspelen" : "Pauzeren");
  $("#shuffleBtn").classList.toggle("on", state.shuffle);
  $("#repeatBtn").classList.toggle("on", state.repeat !== "off");
  $("#repeatBtn").classList.toggle("one", state.repeat === "one");
}

function updateProgress() {
  const d = audio.duration || 0;
  $("#seek").value = d ? (audio.currentTime / d) * 1000 : 0;
  $("#curTime").textContent = fmt(audio.currentTime);
  $("#totTime").textContent = fmt(d);
}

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
    updateDoc(doc(db, "playlists", p.id), { trackIds: arrayRemove(rm.dataset.remove) }).catch(alertErr);
    return;
  }
  const mv = e.target.closest("[data-move]");
  if (mv) {
    const list = [...(p.trackIds || [])];
    const from = list.indexOf(mv.dataset.idMove);
    const to = from + Number(mv.dataset.move);
    if (from < 0 || to < 0 || to >= list.length) return;
    [list[from], list[to]] = [list[to], list[from]];
    updateDoc(doc(db, "playlists", p.id), { trackIds: list }).catch(alertErr);
    return;
  }
  const action = e.target.closest("[data-action]")?.dataset.action;
  if (action) {
    switch (action) {
      case "back": return closePlaylist();
      case "play": return playContext(ids);
      case "shuffle": state.shuffle = true; return playContext(ids);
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
$("#shuffleAll").onclick = () => { state.shuffle = true; playContext(sortedTracks().map((t) => t.id)); };
$("#newPlaylistBtn").onclick = () => openPlaylistDialog(null);

// ---------- Upload ----------
$("#fileInput").onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  if (!files.length || !state.user) return;
  toast(`Uploaden: ${files.length} bestand(en)…`);
  for (const file of files) {
    const ref = doc(collection(db, "tracks"));
    const duration = await getDuration(file);
    try {
      await saveAudio(ref.id, file);
    } catch {
      toast(`Opslaan van “${file.name}” mislukt`);
      continue;
    }
    state.localIds.add(ref.id);
    setDoc(ref, {
      title: file.name.replace(/\.[^.]+$/, ""),
      artist: "",
      cover: "",
      duration,
      ownerId: state.user.uid,
      createdAt: serverTimestamp(),
    }).catch(alertErr);
  }
  renderAll();
};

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
  const playable = ids.filter((id) => state.localIds.has(id));
  if (!playable.length) return toast("Geen nummers met audio op dit apparaat.");
  if (startId && !playable.includes(startId)) {
    return toast("Dit nummer staat niet op dit apparaat. Upload het bestand hier.");
  }
  state.context = playable;
  state.order = state.shuffle ? shuffled(playable, startId) : [...playable];
  state.pos = startId ? state.order.indexOf(startId) : 0;
  await loadCurrent(true);
}

async function loadCurrent(autoplay) {
  const id = state.order[state.pos];
  if (!id) return;
  const blob = await loadAudio(id).catch(() => undefined);
  if (!blob) {
    // Bestand ontbreekt: haal uit de wachtrij en ga door.
    toast("Audio niet gevonden op dit apparaat");
    state.order.splice(state.pos, 1);
    state.context = state.context.filter((x) => x !== id);
    state.pos--;
    if (state.order.length) return next();
    return stopPlayback();
  }
  if (state.currentObjUrl) URL.revokeObjectURL(state.currentObjUrl);
  state.currentObjUrl = URL.createObjectURL(blob);
  state.currentId = id;
  audio.src = state.currentObjUrl;
  renderAll(); // ook de "nu bezig"-markering in de lijsten bijwerken
  if (autoplay) audio.play().catch(() => {});
}

function next(manual = true) {
  if (!state.order.length) return;
  if (!manual && state.repeat === "one") {
    audio.currentTime = 0;
    audio.play();
    return;
  }
  let p = state.pos + 1;
  if (p >= state.order.length) {
    if (state.repeat === "all") p = 0;
    else { audio.pause(); return; }
  }
  state.pos = p;
  loadCurrent(true);
}

function prev() {
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  state.pos = Math.max(0, state.pos - 1);
  loadCurrent(true);
}

function toggleShuffle() {
  state.shuffle = !state.shuffle;
  if (state.context.length) {
    state.order = state.shuffle ? shuffled(state.context, state.currentId) : [...state.context];
    state.pos = state.order.indexOf(state.currentId);
  }
  updatePlayerUI();
}

function stopPlayback() {
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  if (state.currentObjUrl) URL.revokeObjectURL(state.currentObjUrl);
  Object.assign(state, { currentObjUrl: null, currentId: null, order: [], context: [], pos: -1 });
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
  renderAll();
}

function setMediaSession(t) {
  if (!("mediaSession" in navigator) || !t || typeof MediaMetadata === "undefined") return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist || "",
    album: "Tokloops",
    artwork: t.cover ? [{ src: t.cover, sizes: "320x320", type: "image/jpeg" }] : [],
  });
}

if ("mediaSession" in navigator) {
  const m = navigator.mediaSession;
  m.setActionHandler("play", () => audio.play());
  m.setActionHandler("pause", () => audio.pause());
  m.setActionHandler("previoustrack", () => prev());
  m.setActionHandler("nexttrack", () => next());
  m.setActionHandler("seekto", (d) => { audio.currentTime = d.seekTime; });
}

// Zorgt dat de tijdlijn op het vergrendelscherm klopt.
function syncMediaPosition() {
  if (!("mediaSession" in navigator)) return;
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
audio.addEventListener("timeupdate", updateProgress);
audio.addEventListener("loadedmetadata", () => { updateProgress(); syncMediaPosition(); });
audio.addEventListener("play", () => { updatePlayerUI(); syncMediaPosition(); });
audio.addEventListener("pause", () => { updatePlayerUI(); syncMediaPosition(); });
audio.addEventListener("seeked", syncMediaPosition);
let errorStreak = 0; // voorkomt eindeloos doorspringen als niets afspeelbaar is
audio.addEventListener("playing", () => { errorStreak = 0; });
audio.addEventListener("error", () => {
  if (!state.currentId) return; // src leeggemaakt door stopPlayback
  errorStreak++;
  toast("Dit bestand kan niet afgespeeld worden.");
  if (state.order.length > 1 && errorStreak < state.order.length) next();
});

$("#playBtn").onclick = () => (audio.paused ? audio.play() : audio.pause());
$("#nextBtn").onclick = () => next();
$("#prevBtn").onclick = prev;
$("#shuffleBtn").onclick = toggleShuffle;
$("#repeatBtn").onclick = () => {
  state.repeat = { off: "all", all: "one", one: "off" }[state.repeat];
  updatePlayerUI();
};
$("#seek").addEventListener("input", (e) => {
  if (Number.isFinite(audio.duration)) audio.currentTime = (e.target.value / 1000) * audio.duration;
});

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
  d.showModal();
}

$("#tCover").onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    pendingCover = await imageToDataUrl(f);
    setImg($("#tCoverPreview"), pendingCover);
  } catch (err) { alertErr(err); }
};
$("#tCoverClear").onclick = () => { pendingCover = ""; setImg($("#tCoverPreview"), ""); };

$("#trackForm").onsubmit = (e) => {
  e.preventDefault();
  const id = $("#trackDialog").dataset.id;
  const data = {
    title: $("#tTitle").value.trim() || "Naamloos",
    artist: $("#tArtist").value.trim(),
  };
  if (pendingCover !== null) data.cover = pendingCover;
  updateDoc(doc(db, "tracks", id), data).catch(alertErr);
  $("#trackDialog").close();
};

$("#tDelete").onclick = () => {
  const id = $("#trackDialog").dataset.id;
  if (!confirm("Dit nummer verwijderen? Het wordt ook uit alle playlists gehaald.")) return;
  $("#trackDialog").close();
  deleteTrack(id);
};

async function deleteTrack(id) {
  if (state.currentId === id) stopPlayback();
  state.localIds.delete(id);
  deleteAudio(id).catch(() => {});
  for (const p of state.playlists.values()) {
    if ((p.trackIds || []).includes(id)) {
      updateDoc(doc(db, "playlists", p.id), { trackIds: arrayRemove(id) }).catch(alertErr);
    }
  }
  deleteDoc(doc(db, "tracks", id)).catch(alertErr);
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
  } catch (err) { alertErr(err); }
};
$("#plCoverClear").onclick = () => { pendingPlCover = ""; setImg($("#plCoverPreview"), ""); };

$("#plForm").onsubmit = (e) => {
  e.preventDefault();
  const d = $("#plDialog");
  const id = d.dataset.id;
  const name = $("#plName").value.trim() || "Playlist";
  if (id) {
    const data = { name };
    if (pendingPlCover !== null) data.cover = pendingPlCover;
    updateDoc(doc(db, "playlists", id), data).catch(alertErr);
  } else {
    setDoc(doc(collection(db, "playlists")), {
      name,
      cover: pendingPlCover || "",
      trackIds: [],
      ownerId: state.user.uid,
      createdAt: serverTimestamp(),
    }).catch(alertErr);
    switchTab("playlists");
  }
  d.close();
};

async function deletePlaylist(id) {
  if (!confirm("Deze playlist verwijderen? De nummers blijven gewoon bestaan.")) return;
  closePlaylist();
  deleteDoc(doc(db, "playlists", id)).catch(alertErr);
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
            <div class="sub">${esc(t.artist || "")}</div>
          </div>
        </label>`).join("")
    : `<p class="empty">Upload eerst nummers.</p>`;
  $("#addDialog").showModal();
}

$("#addForm").onsubmit = (e) => {
  e.preventDefault();
  const p = state.playlists.get(state.openPlaylistId);
  if (!p) return;
  const checked = $$("#addList input:checked").map((i) => i.value);
  const kept = (p.trackIds || []).filter((id) => checked.includes(id));
  const added = checked.filter((id) => !kept.includes(id));
  updateDoc(doc(db, "playlists", p.id), { trackIds: [...kept, ...added] }).catch(alertErr);
  $("#addDialog").close();
};

// ---------- Dialogen sluiten ----------
$$("[data-close]").forEach((b) => (b.onclick = () => b.closest("dialog").close()));
