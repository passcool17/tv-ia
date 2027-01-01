import { createExtras, readStore, writeStore } from "./extras.js";
import { createPlus } from "./plus.js";
import { newVideoIds } from "./feed-new.js";
import { createCinema } from "./cinema.js";
import { initParentalStore } from "./parental.js";
import { compareApp, funnyScore, weightedPick, priorityDiff, isFeaturedAuthor, authorRank, compareRecent, isTopPick } from "./ranking.js";

const FAV_KEY = "tv-ia-favorites";
const AUTO_KEY = "tv-ia-autonext";
const DEFAULT_SECONDS = 30;

const state = {
  data: null,
  strings: {},
  channel: "chats",
  index: 0,
  favorites: [],
  votes: {},
  auto: false,
  timer: null,
  tick: null,
  remaining: 0,
  widgetsReady: null,
};

const $ = (id) => document.getElementById(id);
let extras = null;
let plus = null;
let cinema = null;
let currentIdBeforeLock = null;
function extrasSaveCurrent() { currentIdBeforeLock = current()?.id || null; }
const locked = () => !!extras?.isLocked();

function loadVotes() {
  const saved = readStore("tv-ia-votes", {});
  state.votes = {};
  if (saved && typeof saved === "object" && !Array.isArray(saved)) {
    for (const [id, vote] of Object.entries(saved)) {
      if ((vote === "up" || vote === "down") && byId(id)) state.votes[id] = vote;
    }
  }
}
function saveVotes() { writeStore("tv-ia-votes", state.votes); }

function likedCategories() {
  const counts = {};
  for (const [id, vote] of Object.entries(state.votes)) {
    if (vote === "up") {
      const v = byId(id);
      if (v) counts[v.category] = (counts[v.category] || 0) + 1;
    }
  }
  return counts;
}

function t(key, vars = {}) {
  let s = state.strings[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.replaceAll("{" + k + "}", String(v));
  return s;
}

function loadFavs() {
  try {
    const saved = JSON.parse(localStorage.getItem(FAV_KEY) || "[]");
    const valid = Array.isArray(saved) ? [...new Set(saved.filter((x) => typeof x === "string" && byId(x)))] : [];
    if (localStorage.getItem(FAV_KEY) !== null) saveFavs(valid);
    return valid;
  }
  catch { return []; }
}
function saveFavs(list = state.favorites) { localStorage.setItem(FAV_KEY, JSON.stringify(list)); }

function videos() { return state.data.videos; }
function byId(id) { return videos().find((v) => v.id === id); }

const BASE_CHANNELS = ["chats", "recent", "animaux", "bebes", "cinema", "espace", "absurde", "musique", "favoris"];

function available(v) {
  return !!v && v.kid_safe !== false && v.needs_review !== true && state.votes[v.id] !== "down";
}

function channelVideos(channel = state.channel) {
  let list;
  if (channel === "favoris") list = state.favorites.map(byId).filter(available);
  else if (channel === "recent") {
    const ids = state.data.recent?.ids || [];
    list = ids.map(byId).filter((v) => available(v) && v.kid_safe !== false);
  } else list = videos().filter((v) => v.category === channel && available(v));

  const liked = likedCategories();
  const ranked = [...list].sort((a, b) => {
    const pinnedDiff = Number(b.pinned === true) - Number(a.pinned === true);
    if (pinnedDiff) return pinnedDiff;
    if (channel !== "favoris" && channel !== "recent") {
      const leadDiff = (a.leadPick ?? 999) - (b.leadPick ?? 999);
      if (leadDiff) return leadDiff;
    }
    if (channel === "recent") {
      const recentDiff = compareRecent(a, b);
      if (recentDiff) return recentDiff;
    } else if (channel === "chats" || (!["favoris", "recent"].includes(channel) && (isTopPick(a) || isTopPick(b)))) {
      const featuredDiff = authorRank(a) - authorRank(b);
      if (featuredDiff) return featuredDiff;
    }
    if (channel === "favoris") {
      const diff = (liked[b.category] || 0) - (liked[a.category] || 0);
      if (diff) return diff;
    }
    return compareApp(a, b);
  });
  if (orderMode() !== "random" || channel === "favoris") {
    const leaders = priorityLeaders(ranked);
    return [...leaders, ...ranked.filter((v) => !isPriorityVideo(v))];
  }
  return randomOrder(ranked, channel);
}

// 1.3.3: pinned video first, then every pick of Pascal, before any other video.
function isPriorityVideo(v) {
  return !!v && (v.pinned === true || Number.isInteger(v.leadPick) || isTopPick(v));
}
function priorityLeaders(list) {
  const pinned = list.filter((v) => v.pinned === true);
  const picks = list.filter((v) => v.pinned !== true && isPriorityVideo(v))
    .sort((a, b) => (a.leadPick ?? 999) - (b.leadPick ?? 999));
  return [...pinned, ...picks];
}

// 1.3.0: default order is a weighted shuffle, new for each session.
const ORDER_KEY = "tv-ia-order";
const SEEN_KEY = "tv-ia-seen-channels";
function orderMode() {
  return readStore(ORDER_KEY, "random") === "ranked" ? "ranked" : "random";
}
function sessionSeed() {
  const forced = new URLSearchParams(location.search).get("shuffleSeed");
  if (forced && /^\d+$/.test(forced)) return Number(forced) >>> 0;
  try {
    let s = sessionStorage.getItem("tv-ia-shuffle-seed");
    if (!s) {
      s = String(crypto.getRandomValues(new Uint32Array(1))[0] || 1);
      sessionStorage.setItem("tv-ia-shuffle-seed", s);
    }
    return Number(s) >>> 0;
  } catch { return 12345; }
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashText(text) {
  let h = 2166136261;
  for (const ch of text) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function shuffleWeight(v) {
  let w = Math.pow(2, funnyScore(v) / 2.5);
  if (isTopPick(v)) w *= 3;
  const h = String(v.author_handle || "").toLowerCase();
  if (h === "viramimoza") w *= 2.2;
  else if (h === "kedivekokteyl") w *= 1.8;
  else if (h === "u_kiyonma") w *= 1.5;
  if (v.music === true) w *= 0.35;
  return Math.max(0.05, w);
}
const shuffleCache = new Map();
function randomOrder(ranked, channel) {
  const pinned = priorityLeaders(ranked);
  const rest = ranked.filter((v) => !isPriorityVideo(v));
  const key = channel + "|" + rest.map((v) => v.id).join(",");
  if (shuffleCache.has(key)) return [...pinned, ...shuffleCache.get(key)];
  const rand = mulberry32(sessionSeed() ^ hashText(channel));
  const pool = [...rest];
  const out = [];
  while (pool.length) {
    const total = pool.reduce((sum, v) => sum + shuffleWeight(v), 0);
    let target = rand() * total;
    let idx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      target -= shuffleWeight(pool[i]);
      if (target < 0) { idx = i; break; }
    }
    out.push(pool.splice(idx, 1)[0]);
  }
  shuffleCache.set(key, out);
  return [...pinned, ...out];
}
function seenMap() {
  const m = readStore(SEEN_KEY, {});
  return m && typeof m === "object" && !Array.isArray(m) ? m : {};
}
// Priority videos are served once per session, even if an earlier session showed them.
const PRIORITY_SEEN_KEY = "tv-ia-session-priority";
let priorityMemory = {};
function prioritySeen() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PRIORITY_SEEN_KEY) || "null");
    if (saved && typeof saved === "object") return saved;
    return priorityMemory;
  } catch { return priorityMemory; }
}
function pendingPriority(list) {
  const seen = prioritySeen()[state.channel] || [];
  const cur = list[state.index];
  return list.findIndex((v) => isPriorityVideo(v) && !seen.includes(String(v.id)) && String(v.id) !== String(cur?.id));
}
function markSeen(channel, id) {
  if (!id || orderMode() !== "random") return;
  if (isPriorityVideo(byId(id))) {
    const p = prioritySeen();
    const ids = Array.isArray(p[channel]) ? p[channel] : [];
    if (!ids.includes(String(id))) ids.push(String(id));
    p[channel] = ids;
    priorityMemory = p;
    try { sessionStorage.setItem(PRIORITY_SEEN_KEY, JSON.stringify(p)); } catch {}
  }
  const m = seenMap();
  const list = Array.isArray(m[channel]) ? m[channel].map(String) : [];
  if (!list.includes(String(id))) list.push(String(id));
  m[channel] = list;
  writeStore(SEEN_KEY, m);
}
function nextRandomIndex(list, dir) {
  const m = seenMap();
  let seen = new Set(Array.isArray(m[state.channel]) ? m[state.channel].map(String) : []);
  const cur = list[state.index];
  if (cur) seen.add(String(cur.id));
  const n = list.length;
  if (dir > 0) {
    const priority = pendingPriority(list);
    if (priority >= 0) return priority;
  }
  const unseen = [];
  for (let k = 1; k <= n; k++) {
    const i = (state.index + dir * k + n * 2) % n;
    if (!seen.has(String(list[i].id))) unseen.push(i);
  }
  if (unseen.length) return unseen[0];
  // Every video of this channel was seen: start a new round.
  const all = seenMap();
  all[state.channel] = cur ? [String(cur.id)] : [];
  writeStore(SEEN_KEY, all);
  return (state.index + dir + n) % n;
}

function channelVisible(id) {
  // Favorites stays available so viewers can see how to save a video.
  return id === "favoris" || channelVideos(id).length >= 3;
}

function orderedChannels() {
  const liked = likedCategories();
  const ids = BASE_CHANNELS.filter(channelVisible);
  const preferred = ids.filter((id) => id !== "recent" && id !== "favoris" && liked[id]);
  preferred.sort((a, b) => liked[b] - liked[a] || BASE_CHANNELS.indexOf(a) - BASE_CHANNELS.indexOf(b));
  return [...preferred, ...ids.filter((id) => !preferred.includes(id))];
}

function surprisePool() {
  const seen = new Map();
  for (const id of orderedChannels()) {
    if (id === "favoris") continue;
    for (const v of channelVideos(id)) {
      if (v.kid_safe === true && v.logged_out_play?.ok !== false) seen.set(v.id, v);
    }
  }
  const cur = current();
  if (cur) seen.delete(cur.id);
  return [...seen.values()];
}

function normalizeChannel() {
  if (channelVisible(state.channel)) return;
  const next = orderedChannels().find((id) => id !== "favoris");
  if (next) {
    state.channel = next;
    state.index = 0;
  }
}

function openVideo(v, preferred = v?.category) {
  if (!v || locked()) return;
  let channel = preferred;
  if (!channelVisible(channel) || !channelVideos(channel).some((x) => x.id === v.id)) {
    channel = [v.category, ...orderedChannels()].find((id) => channelVisible(id) && channelVideos(id).some((x) => x.id === v.id));
  }
  if (!channel) return;
  state.channel = channel;
  state.index = channelVideos(channel).findIndex((x) => x.id === v.id);
  if (feedActive()) feedJump(v);
  renderAll();
}

function recentLabel() {
  const saved = state.data.recent?.windowHours;
  const h = saved === 4 || saved === 8 ? saved : 24;
  return t("ch_recent" + h);
}

function torontoTime(iso) {
  if (!iso) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Toronto" }).formatToParts(new Date(iso));
  const hh = parts.find((x) => x.type === "hour")?.value ?? "00";
  const mm = parts.find((x) => x.type === "minute")?.value ?? "00";
  return hh.padStart(2, "0") + ":" + mm.padStart(2, "0");
}


// 1.3.0: endless vertical feed, default on phone portrait.
const FEED_VIEW_KEY = "tv-ia-view";
const feed = { history: [], pos: -1, upcoming: [], seen: new Set(), nouveau: new Set(), known: new Set(), timer: null, built: false };

function phonePortrait() {
  return window.matchMedia("(max-width: 480px) and (orientation: portrait)").matches;
}
function feedWanted() {
  const saved = readStore(FEED_VIEW_KEY, null);
  if (saved === "feed" || saved === "classic") return saved === "feed";
  return phonePortrait();
}
function feedActive() {
  return document.body.classList.contains("feed-mode");
}
function addedTime(v) {
  const n = Date.parse(v.addedAt || v.added || "");
  return Number.isFinite(n) ? n : 0;
}
function feedPool() {
  return videos().filter((v) => available(v) && v.kid_safe !== false);
}
function weightedShuffle(list) {
  const pool = [...list];
  const out = [];
  const rand = mulberry32((sessionSeed() ^ (Date.now() & 0xffff) ^ (feed.history.length * 2654435761)) >>> 0);
  while (pool.length) {
    const total = pool.reduce((sum, v) => sum + shuffleWeight(v), 0);
    let target = rand() * total;
    let idx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      target -= shuffleWeight(pool[i]);
      if (target < 0) { idx = i; break; }
    }
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
}
function buildFeed(startId) {
  const pool = feedPool();
  feed.known = new Set(pool.map((v) => String(v.id)));
  if (!pool.length) { feed.history = []; feed.pos = -1; feed.upcoming = []; feed.built = true; return; }
  feed.nouveau = newVideoIds(pool);
  const leaders = priorityLeaders(pool);
  const leaderIds = new Set(leaders.map((v) => String(v.id)));
  const newest = pool.filter((v) => !leaderIds.has(String(v.id)) && feed.nouveau.has(String(v.id)));
  const rest = pool.filter((v) => !leaderIds.has(String(v.id)) && !feed.nouveau.has(String(v.id)));
  const order = [...leaders, ...weightedShuffle(newest), ...weightedShuffle(rest)].map((v) => String(v.id));
  if (startId && order.includes(String(startId))) {
    const i = order.indexOf(String(startId));
    order.splice(i, 1);
    order.unshift(String(startId));
  }
  feed.refilled = false;
  feed.history = [order[0]];
  feed.pos = 0;
  feed.upcoming = order.slice(1);
  feed.seen = new Set([order[0]]);
  feed.built = true;
}
function refillFeed() {
  feed.refilled = true;
  const cur = feed.history[feed.pos];
  const pool = feedPool().filter((v) => String(v.id) !== String(cur));
  feed.upcoming = weightedShuffle(pool).map((v) => String(v.id));
  feed.seen = new Set(cur ? [String(cur)] : []);
}
function feedCurrentId() {
  return feed.history[feed.pos] || null;
}
function feedPeekId() {
  if (feed.pos < feed.history.length - 1) return feed.history[feed.pos + 1];
  if (!feed.upcoming.length) refillFeed();
  return feed.upcoming[0] || null;
}
function feedStep(dir) {
  if (!feed.built) buildFeed();
  if (dir < 0) {
    if (feed.pos > 0) feed.pos -= 1;
    renderAll();
    navigator.vibrate?.(10);
    return;
  }
  if (feed.pos < feed.history.length - 1) {
    feed.pos += 1;
  } else {
    if (!feed.upcoming.length) refillFeed();
    const next = feed.upcoming.shift();
    if (!next) return;
    feed.history.push(next);
    feed.pos = feed.history.length - 1;
    feed.seen.add(String(next));
  }
  renderAll();
  navigator.vibrate?.(10);
}
function renderFeedChrome() {
  const badge = $("feedBadge");
  const toggle = $("feedToggle");
  const id = feedCurrentId();
  if (badge) {
    const cv = id && byId(id);
    const recent = cv && Date.now() - addedTime(cv) <= 24 * 3600 * 1000;
    const show = feedActive() && id && recent && feed.nouveau.has(String(id));
    badge.hidden = !show;
    badge.textContent = t("feedNew");
  }
  if (toggle) {
    toggle.textContent = feedActive() ? t("feedClassic") : t("feedOpen");
    toggle.setAttribute("aria-pressed", feedActive() ? "true" : "false");
  }
}
function feedJump(v) {
  if (!v) return;
  if (!feed.built) buildFeed();
  const id = String(v.id);
  if (String(feedCurrentId()) === id) return;
  feed.history = feed.history.slice(0, feed.pos + 1);
  feed.upcoming = feed.upcoming.filter((x) => String(x) !== id);
  feed.history.push(id);
  feed.pos = feed.history.length - 1;
  feed.seen.add(id);
}
function setFeedMode(on, remember) {
  const before = current();
  document.body.classList.toggle("feed-mode", on);
  if (remember) writeStore(FEED_VIEW_KEY, on ? "feed" : "classic");
  if (on) {
    if (!feed.built) buildFeed();
    if (before) feedJump(before);
  } else if (before) {
    let channel = state.channel;
    if (!channelVideos(channel).some((x) => x.id === before.id)) channel = before.category;
    const index = channelVideos(channel).findIndex((x) => x.id === before.id);
    if (index >= 0) { state.channel = channel; state.index = index; }
  }
  renderAll();
}
function showFeedToast(n) {
  const el = $("feedToast");
  if (!el || n < 1) return;
  el.hidden = false;
  el.textContent = n === 1 ? t("feedAddedOne") : t("feedAddedMany", { n });
  clearTimeout(showFeedToast.timer);
  showFeedToast.timer = setTimeout(() => { el.hidden = true; }, 4200);
}
function injectNewVideos(list) {
  const fresh = [];
  for (const v of list) {
    const id = String(v.id);
    if (feed.known.has(id)) continue;
    if (!state.data.videos.some((x) => String(x.id) === id)) state.data.videos.push(v);
    if (!available(byId(id))) { feed.known.add(id); continue; }
    fresh.push(id);
    feed.known.add(id);
  }
  if (!fresh.length) return 0;
  feed.nouveau = newVideoIds(feedPool());
  const cur = feedCurrentId();
  const queued = new Set([...feed.history.map(String), ...feed.upcoming.map(String)]);
  const add = fresh.filter((id) => id !== String(cur) && !queued.has(id));
  // Put brand-new approved videos immediately after the current one, ahead of the rest.
  let next;
  if (feed.pos < feed.history.length - 1) {
    const forward = feed.history.slice(feed.pos + 1);
    feed.history = feed.history.slice(0, feed.pos + 1);
    next = [...forward, ...feed.upcoming];
  } else {
    next = feed.upcoming;
  }
  // New videos wait until the remaining priority videos have been served.
  let prefix = 0;
  if (!feed.refilled) {
    while (prefix < next.length && isPriorityVideo(byId(next[prefix])) && !feed.seen.has(String(next[prefix]))) prefix++;
  }
  feed.upcoming = [...next.slice(0, prefix), ...add, ...next.slice(prefix)];
  return add.length;
}
async function checkFeedUpdates() {
  if (document.visibilityState !== "visible" || !navigator.onLine) return;
  try {
    const res = await fetch("data/videos.json", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    if (!data || !Array.isArray(data.videos)) return;
    if (!feed.built) buildFeed();
    const n = injectNewVideos(data.videos);
    if (n) {
      showFeedToast(n);
      renderChannels();
      renderPlaylist();
      renderFeedChrome();
      if (feedActive()) preloadNext();
    }
  } catch { /* offline or bad json: keep the current catalog */ }
}
function startFeedUpdates() {
  clearInterval(feed.timer);
  feed.timer = setInterval(() => { if (document.visibilityState === "visible") checkFeedUpdates(); }, 15 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkFeedUpdates(); });
}
function bindFeedInput() {
  $("feedToggle")?.addEventListener("click", () => setFeedMode(!feedActive(), true));
  let wheelLock = 0;
  window.addEventListener("wheel", (e) => {
    if (!feedActive() || locked()) return;
    if (e.target instanceof Element && e.target.closest("dialog")) return;
    if (Math.abs(e.deltaY) < 18) return;
    e.preventDefault();
    const now = Date.now();
    if (now - wheelLock < 450) return;
    wheelLock = now;
    feedStep(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
}

function current() {
  if (feedActive() && feed.built) {
    const v = byId(feedCurrentId());
    if (v && available(v)) return v;
  }
  const list = channelVideos();
  if (state.channel !== "favoris" && list.length < 3) {
    // A channel hidden for having fewer than three videos must not expose its remaining videos.
    if (state.data) return null;
  }
  if (!list.length) return null;
  if (state.index >= list.length) state.index = 0;
  if (state.index < 0) state.index = list.length - 1;
  return list[state.index];
}

function formatDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

function loadWidgets() {
  if (state.widgetsReady) return state.widgetsReady;
  state.widgetsReady = new Promise((resolve, reject) => {
    if (window.twttr && window.twttr.widgets) { resolve(window.twttr); return; }
    const s = document.createElement("script");
    s.src = "https://platform.twitter.com/widgets.js";
    s.async = true;
    s.onload = () => {
      if (window.twttr && window.twttr.ready) window.twttr.ready(() => resolve(window.twttr));
      else resolve(window.twttr);
    };
    s.onerror = () => reject(new Error("widgets"));
    document.head.appendChild(s);
  });
  return state.widgetsReady;
}

function stopAuto() {
  clearTimeout(state.timer);
  clearInterval(state.tick);
  state.timer = null;
  state.tick = null;
  $("autonext").hidden = true;
}

function startAuto(video) {
  stopAuto();
  if (video) autoSeen.add(video.id);
  if (!state.auto || !video || locked()) return;
  const seconds = video.duration_s && video.duration_s > 0 ? Math.min(Math.max(video.duration_s + 3, 8), 240) : DEFAULT_SECONDS;
  state.remaining = seconds;
  $("autonext").hidden = false;
  $("countdownText").textContent = t("countdown", { s: state.remaining });
  state.tick = setInterval(() => {
    state.remaining -= 1;
    if (state.remaining < 0) state.remaining = 0;
    $("countdownText").textContent = t("countdown", { s: state.remaining });
  }, 1000);
  state.timer = setTimeout(() => { stopAuto(); autoNext(); }, seconds * 1000);
}

function setOfflineBanner() {
  const off = !navigator.onLine;
  const el = $("offline");
  el.hidden = !off;
  el.textContent = t("offline") + " " + t("offlineHint");
}

let embedGeneration = 0;
function peekNextVideo() {
  if (!feedActive() && orderMode() === "random" && state.channel !== "favoris") {
    const forward = randomTrails.get(state.channel)?.forward || [];
    if (forward.length) {
      const list = channelVideos();
      for (let i = forward.length - 1; i >= 0; i--) {
        const v = list.find(x => String(x.id) === String(forward[i]));
        if (v) return v;
      }
    }
  }
  if (feedActive()) {
    const id = feedPeekId();
    return id ? byId(id) : null;
  }
  const list = channelVideos();
  if (list.length < 2) return null;
  if (orderMode() === "random" && state.channel !== "favoris") {
    const priority = pendingPriority(list);
    if (priority >= 0) return list[priority];
    const m = seenMap();
    const seen = new Set(Array.isArray(m[state.channel]) ? m[state.channel].map(String) : []);
    const cur = list[state.index];
    if (cur) seen.add(String(cur.id));
    const n = list.length;
    for (let k = 1; k <= n; k++) {
      const i = (state.index + k) % n;
      if (!seen.has(String(list[i].id))) return list[i];
    }
    return list[(state.index + 1) % n];
  }
  return list[(state.index + 1) % list.length];
}

let preloadState = { id: null, ready: false };
function clearPreload() {
  const box = $("preload");
  if (box) box.replaceChildren();
  preloadState = { id: null, ready: false };
}
function saveDataOn() {
  return !!(navigator.connection && navigator.connection.saveData);
}
async function preloadNext() {
  const box = $("preload");
  if (!box || saveDataOn() || !navigator.onLine || locked()) { clearPreload(); return; }
  const next = peekNextVideo();
  if (!next) { clearPreload(); return; }
  if (preloadState.id === next.id) return;
  clearPreload();
  preloadState = { id: next.id, ready: false };
  const embedBox = $("embed");
  const w = embedBox.clientWidth || 360;
  const h = embedBox.clientHeight || 480;
  box.style.width = w + "px";
  box.style.height = h + "px";
  const bq = document.createElement("blockquote");
  bq.className = "twitter-tweet";
  bq.setAttribute("data-theme", "dark");
  bq.setAttribute("data-dnt", "true");
  bq.setAttribute("data-lang", "fr");
  const a = document.createElement("a");
  a.href = next.url;
  a.textContent = next.url;
  bq.appendChild(a);
  box.appendChild(bq);
  const id = next.id;
  try {
    const twttr = await loadWidgets();
    if (preloadState.id !== id) return;
    try { await twttr.widgets.load(box); } catch {}
    for (let i = 0; i < 24 && !box.querySelector("iframe"); i++) {
      await new Promise((r) => setTimeout(r, 250));
      if (preloadState.id !== id) return;
    }
    if (preloadState.id === id && box.querySelector("iframe")) preloadState.ready = true;
  } catch {}
}
function takePreload(video) {
  const box = $("preload");
  const embed = $("embed");
  if (!video || !box || preloadState.id !== video.id || !preloadState.ready) return false;
  const node = box.querySelector(".twitter-tweet-rendered") || box.querySelector("iframe")?.parentElement;
  if (!node || !box.querySelector("iframe")) return false;
  embed.replaceChildren(node);
  preloadState = { id: null, ready: false };
  box.replaceChildren();
  return true;
}

async function renderEmbed(video) {
  const generation = ++embedGeneration;
  const box = $("embed");
  const msg = $("stageMsg");
  cinema?.beforeRender();
  if (takePreload(video)) {
    msg.hidden = true;
    scheduleFit();
    setTimeout(preloadNext, 400);
    return;
  }
  box.replaceChildren();
  msg.hidden = true;
  if (!video || locked()) { clearPreload(); return; }
  if (!navigator.onLine) {
    msg.hidden = false;
    msg.textContent = t("offline");
    return;
  }
  msg.hidden = false;
  msg.textContent = t("loading");
  const bq = document.createElement("blockquote");
  bq.className = "twitter-tweet";
  bq.setAttribute("data-theme", "dark");
  bq.setAttribute("data-dnt", "true");
  bq.setAttribute("data-lang", "fr");
  const a = document.createElement("a");
  a.href = video.url;
  a.textContent = video.url;
  bq.appendChild(a);
  box.appendChild(bq);
  try {
    const twttr = await loadWidgets();
    if (generation !== embedGeneration || locked()) return;
    try { await twttr.widgets.load(box); } catch { /* X peut signaler une erreur interne même si l’iframe est là */ }
    let iframe = box.querySelector("iframe");
    for (let i = 0; i < 16 && !iframe; i++) {
      await new Promise((r) => setTimeout(r, 250));
      if (generation !== embedGeneration || locked()) return;
      iframe = box.querySelector("iframe");
    }
    if (generation !== embedGeneration || locked()) return;
    if (!iframe) throw new Error("no iframe");
    msg.hidden = true;
    setTimeout(preloadNext, 600);
  } catch {
    if (generation !== embedGeneration || locked()) return;
    msg.hidden = false;
    msg.textContent = navigator.onLine ? t("embedFail") : t("offline");
  }
}

function renderDaily() {
  const daily = state.data.daily;
  const eligible = orderedChannels()
    .filter((id) => id !== "favoris" && id !== "recent")
    .flatMap((id) => channelVideos(id))
    .filter((v) => v.kid_safe === true && v.logged_out_play?.ok !== false)
    .sort(compareApp);
  let v = daily && byId(daily.id);
  if (!v || !eligible.some((x) => x.id === v.id)) {
    v = eligible[0] || null;
  }
  const root = $("daily");
  if (!v) { root.hidden = true; return; }
  root.hidden = false;
  root.replaceChildren();
  const card = document.createElement("div");
  card.className = "daily-card";
  const text = document.createElement("div");
  const k = document.createElement("p");
  k.className = "kicker";
  k.id = "dailyKicker";
  k.textContent = t("dailyKicker");
  const h = document.createElement("h2");
  h.textContent = v.text || t("videoOf");
  const date = document.createElement("p");
  date.className = "daily-date";
  date.id = "dailyDate";
  date.dateTime = daily.date;
  date.textContent = formatDate(daily.date);
  const credit = document.createElement("p");
  credit.className = "daily-credit";
  credit.textContent = t("credit") + " @" + v.author_handle;
  text.append(k, h, date, credit);
  const dailyBadge = extras?.badge(v);
  if (dailyBadge) k.append(" ", dailyBadge);
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "daily-watch";
  btn.id = "dailyWatch";
  btn.textContent = t("dailyWatch");
  btn.addEventListener("click", () => {
    pushView();
    openVideo(v, v.category);
    $("stage").focus({ preventScroll: true });
    $("stage").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });
  card.append(text, btn);
  root.append(card);
}

function renderChannels() {
  const root = $("channels");
  root.replaceChildren();
  const ids = orderedChannels();
  for (const id of ids) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "channel";
    b.setAttribute("role", "tab");
    b.dataset.channel = id;
    b.setAttribute("aria-selected", state.channel === id ? "true" : "false");
    const n = channelVideos(id).length;
    const label = id === "recent" ? recentLabel() : t("ch_" + id);
    b.textContent = label + " · " + n;
    b.addEventListener("click", () => {
      pushView();
      state.channel = id;
      state.index = 0;
      renderAll();
      document.querySelector('.channel[data-channel="' + id + '"]')?.focus({ preventScroll: true });
    });
    root.append(b);
  }
}

function renderPlaylist() {
  const list = channelVideos();
  const ol = $("playlist");
  const empty = $("emptyFav");
  ol.replaceChildren();
  empty.hidden = true;
  if (state.channel === "favoris" && list.length === 0) {
    empty.hidden = false;
    empty.replaceChildren();
    const h = document.createElement("h3");
    h.textContent = t("emptyFavTitle");
    const p = document.createElement("p");
    p.textContent = t("emptyFavText");
    const b = document.createElement("button");
    b.type = "button";
    b.className = "daily-watch";
    b.textContent = t("emptyFavAction");
    b.addEventListener("click", () => { pushView(); state.channel = "chats"; state.index = 0; renderAll(); });
    empty.append(h, p, b);
    return;
  }
  document.getElementById("recentUpdated")?.remove();
  if (state.channel === "recent") {
    const note = document.createElement("p");
    note.className = "credit";
    note.id = "recentUpdated";
    note.textContent = t("updatedAt", { time: torontoTime(state.data.recent?.updatedAt) });
    ol.before(note);
  }
  list.forEach((v, i) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.id = v.id;
    if (i === state.index) b.setAttribute("aria-current", "true");
    const title = document.createElement("span");
    title.className = "t";
    title.textContent = v.text || ("@" + v.author_handle);
    const c = document.createElement("span");
    c.className = "c";
    c.textContent = "@" + v.author_handle + " · " + (i + 1);
    const badge = extras?.badge(v);
    if (badge) title.prepend(badge, " ");
    b.append(title, c);
    b.addEventListener("click", () => { pushView(); state.index = i; renderAll(); document.querySelector('#playlist button[data-id="' + v.id + '"]')?.focus({ preventScroll: true }); });
    li.append(b);
    ol.append(li);
  });
}

function renderTitle() {
  const v = current();
  const h = $("videoTitle");
  if (!h) return;
  const title = v && (v.title_fr || v.text);
  h.textContent = title || "";
  h.hidden = !title;
  renderFeedChrome();
}

function renderMeta() {
  const v = current();
  const meta = $("meta");
  meta.replaceChildren();
  const fav = $("favBtn");
  if (!v) {
    fav.disabled = true;
    $("prevBtn").disabled = true;
    $("nextBtn").disabled = true;
    return;
  }
  fav.disabled = false;
  $("prevBtn").disabled = false;
  $("nextBtn").disabled = false;
  const h = document.createElement("h2");
  h.id = "nowTitle";
  h.textContent = v.text || ("@" + v.author_handle);
  const p = document.createElement("p");
  p.className = "credit";
  p.append(document.createTextNode(t("credit") + " "));
  const a = document.createElement("a");
  a.href = v.url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = "@" + v.author_handle;
  p.append(a, document.createTextNode(" · " + (v.author_name || "")));
  const pos = document.createElement("p");
  pos.className = "credit num";
  pos.id = "position";
  const list = channelVideos();
  pos.textContent = t("position", { i: state.index + 1, n: list.length });
  const badge = extras?.badge(v);
  if (badge) h.prepend(badge, " ");
  meta.append(h, p, pos);
  const loved = state.favorites.includes(v.id);
  fav.setAttribute("aria-pressed", loved ? "true" : "false");
  $("favLabel").textContent = loved ? t("favorited") : t("favorite");
  fav.setAttribute("aria-label", loved ? t("favorited") : t("favorite"));
}

function renderAll() {
  if (locked()) {
    renderDaily();
    renderChannels();
    renderPlaylist();
    renderMeta();
    renderTitle();
    renderEmbed(null);
    extras?.render();
    setOfflineBanner();
    return;
  }
  normalizeChannel();
  renderDaily();
  renderChannels();
  renderPlaylist();
  renderMeta();
  renderTitle();
  const v = current();
  renderEmbed(v);
  if (v) { markSeen(state.channel, v.id); plus?.noteWatch(v); }
  plus?.presentDaily();
  cinema?.update();
  startAuto(v);
  setOfflineBanner();
  extras?.render();
}

const randomTrails = new Map();
function step(dir) {
  if (locked()) return;
  if (feedActive()) { feedStep(dir); return; }
  const list = channelVideos();
  if (!list.length) return;
  pushView();
  if (orderMode() === "random" && state.channel !== "favoris") {
    const trail = randomTrails.get(state.channel) || { back: [], forward: [] };
    randomTrails.set(state.channel, trail);
    const cur = list[state.index];
    const targetStack = dir < 0 ? trail.back : trail.forward;
    const otherStack = dir < 0 ? trail.forward : trail.back;
    let found = -1;
    while (targetStack.length && found < 0) {
      const id = targetStack.pop();
      found = list.findIndex(v => String(v.id) === String(id));
    }
    if (found >= 0) {
      if (cur) otherStack.push(String(cur.id));
      state.index = found;
    } else if (dir < 0) {
      // No earlier video in this session: step to the preceding position without resetting the round.
      state.index = (state.index - 1 + list.length) % list.length;
    } else {
      state.index = nextRandomIndex(list, dir);
      if (cur) trail.back.push(String(cur.id));
      if (trail.back.length > 300) trail.back.shift();
    }
  } else state.index = (state.index + dir + list.length) % list.length;
  renderAll();
  navigator.vibrate?.(10);
}

const autoSeen = new Set();
let autoFollowing = 0;
function autoNext() {
  if (locked()) return;
  if (orderMode() === "random" && state.channel !== "favoris") { step(1); return; }
  const cur = current();
  const list = channelVideos();
  const choices = list.filter((v) => v.id !== cur?.id);
  let next = null;
  const hasPinned = list.some((v) => v.pinned === true);
  const inPriority = (v) => state.channel === "chats" ? isFeaturedAuthor(v)
    : (!["favoris", "recent"].includes(state.channel) && isTopPick(v));
  const featuredChannel = list.some(inPriority);
  if (hasPinned || featuredChannel) {
    if (cur) autoSeen.add(cur.id);
    const pinned = list.find((v) => v.pinned === true && !autoSeen.has(v.id) && v.id !== cur?.id);
    const featured = featuredChannel ? choices.filter((v) => inPriority(v) && v.pinned !== true && !autoSeen.has(v.id)) : [];
    if (pinned) next = pinned;
    else if (featured.length) {
      const bestRank = Math.min(...featured.map(authorRank));
      next = weightedPick(featured.filter((v) => authorRank(v) === bestRank));
    }
    else {
      const ordinary = choices.filter((v) => v.pinned !== true && !(featuredChannel && inPriority(v)));
      next = weightedPick(ordinary.length ? ordinary : choices);
      autoFollowing++;
      if (autoFollowing >= Math.max(1, ordinary.length)) {
        autoSeen.clear();
        autoFollowing = 0;
      }
    }
  } else {
    next = weightedPick(choices);
  }
  if (!next) return;
  autoSeen.add(next.id);
  pushView();
  state.index = list.findIndex((v) => v.id === next.id);
  renderAll();
}

function surprise() {
  if (locked()) return;
  const next = weightedPick(surprisePool());
  if (!next) return;
  pushView();
  openVideo(next, next.category);
  navigator.vibrate?.(10);
  $("surpriseBtn").focus({ preventScroll: true });
}

function toggleFav() {
  const v = current();
  if (!v || locked()) return;
  if (state.favorites.includes(v.id)) state.favorites = state.favorites.filter((id) => id !== v.id);
  else state.favorites = [v.id, ...state.favorites];
  saveFavs();
  navigator.vibrate?.(10);
  refreshPreservingCurrent(v);
}

function refreshPreservingCurrent(v = current()) {
  const previousId = v?.id;
  if (v) {
    const idx = channelVideos().findIndex((x) => x.id === v.id);
    if (idx >= 0) state.index = idx;
  }
  normalizeChannel();
  if (!current() || current()?.id !== previousId) {
    renderAll();
    return;
  }
  renderDaily();
  renderChannels();
  renderPlaylist();
  renderMeta();
  extras?.render();
}

function afterHide(index) {
  const before = state.channel;
  normalizeChannel();
  const list = channelVideos();
  state.index = before !== state.channel || !list.length ? 0 : Math.min(index, list.length - 1);
  renderAll();
}

function bindSwipe() {
  let startY = 0;
  let startX = 0;
  let tracking = false;
  for (const zone of document.querySelectorAll("[data-swipe]")) {
    zone.addEventListener("pointerdown", (e) => {
      tracking = true;
      startY = e.clientY;
      startX = e.clientX;
      zone.setPointerCapture?.(e.pointerId);
    });
    zone.addEventListener("pointerup", (e) => {
      if (!tracking) return;
      tracking = false;
      const dy = e.clientY - startY;
      const dx = e.clientX - startX;
      if (Math.abs(dy) < 56 || Math.abs(dy) < Math.abs(dx)) return;
      step(dy < 0 ? 1 : -1);
    });
    zone.addEventListener("pointercancel", () => { tracking = false; });
  }
}

const viewHistory = [];

function snapshotView() {
  return { channel: state.channel, index: state.index, id: current()?.id || null };
}

function pushView() {
  const snap = snapshotView();
  const last = viewHistory[viewHistory.length - 1];
  if (last && last.channel === snap.channel && last.index === snap.index) return;
  viewHistory.push(snap);
  if (viewHistory.length > 30) viewHistory.shift();
}

function focusables() {
  const dialogs = [...document.querySelectorAll("dialog[open]")];
  const dlg = dialogs[dialogs.length - 1];
  const root = dlg || document;
  return [...root.querySelectorAll("button:not([disabled]), a[href], input:not([disabled])")].filter((el) => {
    if (el.closest("[hidden], [inert]")) return false;
    if (el.classList.contains("skip") && document.activeElement !== el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}

function moveFocus(dir) {
  document.body.classList.add("key-nav");
  const items = focusables();
  if (!items.length) return;
  const cur = document.activeElement;
  if (!items.includes(cur)) {
    items[0].focus({ preventScroll: true });
    items[0].scrollIntoView({ block: "nearest", inline: "nearest" });
    return;
  }
  // Keep horizontal remote navigation consistent within each control row.
  if ((dir === "left" || dir === "right") && cur.parentElement && ["controls", "extraActions"].includes(cur.parentElement.id)) {
    const row = [...cur.parentElement.children].filter((el) => items.includes(el));
    const next = row[row.indexOf(cur) + (dir === "right" ? 1 : -1)];
    if (next) {
      const from = cur.getBoundingClientRect();
      const to = next.getBoundingClientRect();
      if (Math.abs((from.top + from.height / 2) - (to.top + to.height / 2)) < 12) {
        next.focus({ preventScroll: true });
        next.scrollIntoView({ block: "nearest", inline: "nearest" });
        return;
      }
    }
  }
  const a = cur.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  let best = null;
  let bestScore = Infinity;
  for (const el of items) {
    if (el === cur) continue;
    const b = el.getBoundingClientRect();
    const dx = b.left + b.width / 2 - ax;
    const dy = b.top + b.height / 2 - ay;
    let primary;
    let secondary;
    if (dir === "left") { if (dx >= -6) continue; primary = -dx; secondary = Math.abs(dy); }
    else if (dir === "right") { if (dx <= 6) continue; primary = dx; secondary = Math.abs(dy); }
    else if (dir === "up") { if (dy >= -6) continue; primary = -dy; secondary = Math.abs(dx); }
    else { if (dy <= 6) continue; primary = dy; secondary = Math.abs(dx); }
    const score = primary + secondary * 2.4;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (!best) return;
  best.focus({ preventScroll: true });
  best.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function goBack() {
  if (extras?.goBack()) return;
  if (cinema?.isActive()) { cinema.exit(); return; }
  const dlg = $("aboutDlg");
  if (dlg.open) { dlg.close(); $("aboutBtn").focus({ preventScroll: true }); return; }
  if (fsElement()) { exitFs(); return; }
  if (Date.now() - fsExitedAt < 500) return;
  const prev = viewHistory.pop();
  if (!prev) return;
  const v = prev.id && byId(prev.id);
  if (v && available(v)) {
    openVideo(v, prev.channel);
    return;
  }
  if (prev.id) {
    goBack();
    return;
  }
  state.channel = prev.channel;
  state.index = prev.index;
  renderAll();
}

function bindKeys() {
  document.addEventListener("keydown", (e) => {
    const escape = e.key === "Escape" || e.key === "Esc" || e.key === "BrowserBack" || e.keyCode === 10009;
    if (escape && !locked()) {
      const sheets = [...document.querySelectorAll("dialog.sheet[open]")];
      if (sheets.length) {
        const focused = e.target instanceof Element ? e.target.closest("dialog.sheet[open]") : null;
        const top = focused || sheets[sheets.length - 1];
        e.preventDefault();
        top.close();
        return;
      }
    }
    if (locked() && (e.key === "Escape" || e.key === "BrowserBack" || e.keyCode === 10009)) {
      e.preventDefault();
      return;
    }
    const input = e.target instanceof Element && e.target.closest("input, textarea");
    if (input && (e.key === "Escape" || e.keyCode === 10009 || e.key === "BrowserBack")) {
      e.preventDefault();
      goBack();
      return;
    }
    if (input && document.body.classList.contains("key-nav") && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      moveFocus({ ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" }[e.key]);
      return;
    }
    if (input && ["ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      moveFocus(e.key === "ArrowUp" ? "up" : "down");
      return;
    }
    const back = e.key === "Escape" || e.key === "Backspace" || e.key === "BrowserBack" || e.keyCode === 10009;
    if (back) {
      if (e.target instanceof Element && e.target.closest("input, textarea")) return;
      e.preventDefault();
      goBack();
      return;
    }
    if (e.target instanceof Element && e.target.closest("input, textarea")) return;
    if (cinema?.key(e)) return;
    if (feedActive() && (e.key === "ArrowDown" || e.key === "ArrowUp") && !(e.target instanceof Element && e.target.closest("dialog"))) {
      e.preventDefault();
      step(e.key === "ArrowDown" ? 1 : -1);
      return;
    }
    const arrows = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
    if (arrows[e.key]) {
      e.preventDefault();
      moveFocus(arrows[e.key]);
      return;
    }
    if (e.key === " " || e.code === "Space") {
      if (e.target.closest("button, a")) return;
      e.preventDefault();
      toggleAuto();
    }
  });
  document.addEventListener("pointerdown", () => document.body.classList.remove("key-nav"), true);
}

function toggleAuto() {
  if (locked()) return;
  state.auto = !state.auto;
  if (state.auto) { autoSeen.clear(); autoFollowing = 0; }
  localStorage.setItem(AUTO_KEY, state.auto ? "1" : "0");
  $("autoBtn").setAttribute("aria-pressed", state.auto ? "true" : "false");
  $("autoBtn").setAttribute("aria-label", state.auto ? t("autoOn") : t("autoOff"));
  startAuto(current());
}

function fsElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

let fsTimer = 0;
let fsExitedAt = 0;
let fsSavedScroll = 0;

function isAppFullscreen() {
  return document.body.classList.contains("app-fullscreen");
}

async function exitFs() {
  try {
    if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen();
    else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
  } catch { /* already exited */ }
}

function showFsControls() {
  if (cinema?.isActive()) return;
  if (!isAppFullscreen()) return;
  document.body.classList.remove("fs-idle");
  clearTimeout(fsTimer);
  fsTimer = setTimeout(() => {
    if (!isAppFullscreen()) return;
    if ([...document.querySelectorAll("dialog[open]")].length) { showFsControls(); return; }
    document.body.classList.add("fs-idle");
  }, 3000);
}

function syncFullscreen() {
  if (cinema?.fullscreenChanged()) { scheduleFit(); return; }
  const el = fsElement();
  // X's own player can enter fullscreen from inside our fullscreen app.
  const nested = isAppFullscreen() && el && el !== document.documentElement && $("app").contains(el);
  if (nested) return;
  const active = el === document.documentElement;
  if (active) {
    if (!isAppFullscreen()) {
      fsSavedScroll = window.scrollY;
      document.body.classList.add("app-fullscreen");
      window.scrollTo(0, 0);
    }
    showFsControls();
  } else if (isAppFullscreen()) {
    document.body.classList.remove("app-fullscreen", "fs-idle");
    clearTimeout(fsTimer);
    fsExitedAt = Date.now();
    window.scrollTo(0, fsSavedScroll);
  }
  const label = active ? t("exitFullscreen") : t("fullscreen");
  $("fsBtn").setAttribute("aria-label", label);
  $("fsBtn").setAttribute("aria-pressed", active ? "true" : "false");
  const span = $("fsBtn").querySelector(".ctrl-label");
  if (span) span.textContent = active ? t("exitFullscreenShort") : label;
  syncControlNames();
  scheduleFit();
}

async function toggleFs() {
  try {
    if (fsElement()) { await exitFs(); return; }
    const root = document.documentElement;
    if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: "hide" });
    else if (root.webkitRequestFullscreen) root.webkitRequestFullscreen();
    else if (root.webkitRequestFullScreen) root.webkitRequestFullScreen();
  } catch { /* fullscreen may be blocked */ }
}

function bindFullscreen() {
  document.addEventListener("fullscreenchange", syncFullscreen);
  document.addEventListener("webkitfullscreenchange", syncFullscreen);
  for (const type of ["pointerdown", "pointermove", "touchstart", "keydown", "wheel", "focusin"]) {
    document.addEventListener(type, () => showFsControls(), { capture: true, passive: true });
  }
  // Interacting with the cross-origin X embed moves focus into the iframe.
  window.addEventListener("blur", () => {
    setTimeout(() => {
      if (document.activeElement?.tagName === "IFRAME") showFsControls();
    }, 0);
  });
}



// Accessible names start with the text that is actually visible.
function syncControlNames() {
  const fullscreen = $("fsBtn").getAttribute("aria-pressed") === "true";
  for (const [id, full, short] of [
    ["prevBtn", t("prev"), t("prevShort")],
    ["nextBtn", t("next"), t("nextShort")],
    ["fsBtn", fullscreen ? t("exitFullscreen") : t("fullscreen"), fullscreen ? t("exitFullscreenShort") : t("fullscreen")]
  ]) {
    const button = $(id);
    const phone = button.querySelector(".phone-ctrl-label");
    const visible = phone && getComputedStyle(phone).display !== "none" ? phone.textContent.trim() : short;
    const name = !visible || full.toLowerCase().startsWith(visible.toLowerCase()) ? full : visible + " — " + full;
    button.setAttribute("aria-label", name);
  }
}

function applyStatic() {
  document.title = t("appName") + " · " + t("tagline");
  $("appName").textContent = t("appName");
  $("tagline").textContent = t("tagline");
  $("aboutLabel").textContent = t("about");
  $("channelsTitle").textContent = t("channels");
  $("listTitle").textContent = t("listTitle");
  $("aboutTitle").textContent = t("about");
  $("aboutText").textContent = t("aboutText");
  $("kidsNote").textContent = t("kidsNote");
  $("aboutClose").textContent = t("close");
  $("cancelAuto").textContent = t("cancelAuto");
  $("hint").textContent = t("hintSwipe") + " " + t("hintKeys");
  for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
  $("prevBtn").setAttribute("aria-label", t("prev"));
  $("nextBtn").setAttribute("aria-label", t("next"));
  $("fsBtn").setAttribute("aria-label", t("fullscreen"));
  $("aboutBtn").setAttribute("aria-label", t("about"));
  $("autoBtn").setAttribute("aria-label", state.auto ? t("autoOn") : t("autoOff"));
  for (const [id, key] of [["prevBtn", "phonePrev"], ["nextBtn", "phoneNext"], ["autoBtn", "phoneAuto"], ["cinemaBtn", "phoneCinema"], ["fsBtn", "phoneFullscreen"]]) {
    const button = $(id);
    let label = button.querySelector(".phone-ctrl-label");
    if (!label) {
      label = document.createElement("span");
      label.className = "phone-ctrl-label";
      label.setAttribute("aria-hidden", "true");
      button.append(label);
    }
    label.textContent = t(key);
    button.classList.add("has-phone-label");
  }
  syncControlNames();
}

window.addEventListener("resize", () => {
  if ($("fsBtn")?.querySelector(".phone-ctrl-label")) syncControlNames();
});


const fitWide = matchMedia("(orientation: landscape) and (min-width: 900px) and (min-height: 501px)");
const fitTablet = matchMedia("(orientation: landscape) and (min-width: 900px) and (max-width: 1599px) and (min-height: 501px)");
const fitPhone = matchMedia("(max-width: 480px) and (orientation: portrait)");
const fitShort = matchMedia("(orientation: landscape) and (min-width: 600px) and (max-height: 500px)");
let fitFrame = 0;
let observedFrame = null;

function fitEmbed() {
  if (cinema?.isActive()) {
    cinema.layout();
    cinema.update();
    return;
  }
  fitNormalEmbed();
  cinema?.update();
}

function fitNormalEmbed() {
  const box = $("embed");
  const iframe = box.querySelector("iframe");
  const wrap = iframe ? iframe.parentElement : null;
  const wide = fitWide.matches;
  if (isAppFullscreen()) {
    if (!iframe || !iframe.offsetHeight) {
      box.style.height = "";
      return;
    }
    const h = iframe.offsetHeight;
    const w = iframe.offsetWidth;
    if (!("fsWidth" in wrap.dataset)) wrap.dataset.fsWidth = wrap.style.width;
    wrap.style.width = w + "px";
    const side = window.innerWidth <= 520 ? 44 : 48;
    const scale = Math.max(0.1, Math.min((window.innerHeight - 16) / h, (window.innerWidth - side * 2) / w));
    box.style.height = "";
    wrap.style.transformOrigin = "center center";
    wrap.style.transform = "translate(-50%, -50%) scale(" + scale + ")";
    return;
  }
  if (wrap && "fsWidth" in wrap.dataset) {
    wrap.style.width = wrap.dataset.fsWidth;
    delete wrap.dataset.fsWidth;
  }
  const phone = fitPhone.matches;
  const active = (wide || fitShort.matches || phone) && !document.fullscreenElement;
  if (!iframe || !active || !iframe.offsetHeight) {
    box.style.height = "";
    if (wrap) { wrap.style.transform = ""; wrap.style.transformOrigin = ""; }
    return;
  }
  const style = getComputedStyle(box);
  const padTop = parseFloat(style.paddingTop) || 0;
  const padBottom = parseFloat(style.paddingBottom) || 0;
  const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  const stageTop = $("stage").getBoundingClientRect().top + window.scrollY;
  const controls = $("controls");
  const cs = getComputedStyle(controls);
  let reserved = (wide || phone) ? controls.offsetHeight + (parseFloat(cs.marginTop) || 0) : 0;
  if (wide && !fitTablet.matches) {
    const extra = $("extraActions");
    const es = getComputedStyle(extra);
    reserved += extra.offsetHeight + (parseFloat(es.marginTop) || 0) + 8;
  }
  if (wide) {
    const auto = $("autonext");
    if (!auto.hidden) reserved += auto.offsetHeight + (parseFloat(getComputedStyle(auto).marginTop) || 0);
  }
  const big = $("cinemaBigBtn");
  const bigStyle = getComputedStyle(big);
  const cinemaRow = bigStyle.display === "none" ? 0
    : big.offsetHeight + (parseFloat(bigStyle.marginTop) || 0) + (parseFloat(bigStyle.marginBottom) || 0) + 2;
  const availableH = window.innerHeight - stageTop - reserved - cinemaRow - 10 - padTop - padBottom - 2;
  const availableW = box.clientWidth - padX;
  const h = iframe.offsetHeight;
  const w = iframe.offsetWidth;
  const scale = Math.max(0.1, Math.min(1, availableH / h, availableW / w));
  wrap.style.transformOrigin = "top center";
  wrap.style.transform = scale < 1 ? "scale(" + scale + ")" : "";
  box.style.height = Math.floor(h * scale + padTop + padBottom) + "px";
}

function scheduleFit() {
  if (fitFrame) return;
  fitFrame = requestAnimationFrame(() => { fitFrame = 0; fitEmbed(); });
}

function bindFit() {
  const box = $("embed");
  const resize = new ResizeObserver(scheduleFit);
  resize.observe($("controls"));
  resize.observe($("extraActions"));
  resize.observe($("autonext"));
  new MutationObserver(scheduleFit).observe($("autonext"), { attributes: true, attributeFilter: ["hidden"] });
  resize.observe($("stage"));
  new MutationObserver(() => {
    const iframe = box.querySelector("iframe");
    if (iframe !== observedFrame) {
      if (observedFrame) resize.unobserve(observedFrame);
      observedFrame = iframe;
      if (iframe) resize.observe(iframe);
    }
    scheduleFit();
  }).observe(box, { childList: true, subtree: true });
  window.addEventListener("resize", scheduleFit);
  document.addEventListener("fullscreenchange", scheduleFit);
}

async function main() {
  const [strings, data] = await Promise.all([
    fetch("strings/fr.json").then((r) => r.json()),
    fetch("data/videos.json", { cache: "no-cache" }).then((r) => r.json()),
    initParentalStore(),
  ]);
  state.strings = strings;
  state.data = data;
  state.favorites = loadFavs();
  loadVotes();
  const pinned = state.data.videos.find((v) => v.pinned === true && available(v) && v.kid_safe !== false);
  if (pinned) {
    state.channel = pinned.category;
    state.index = Math.max(0, channelVideos(state.channel).findIndex((v) => v.id === pinned.id));
  }
  extras = createExtras({
    t, state, current: () => current(),
    saveVotes, loadVotes,
    canSurprise: () => surprisePool().length > 0,
    refreshPreservingCurrent,
    afterHide, openVideo,
    stopPlayback() {
      extrasSaveCurrent();
      stopAuto();
      if (cinema?.isActive()) cinema.exit();
      renderEmbed(null);
    },
    resumePlayback() {
      const cur = currentIdBeforeLock;
      const v = cur && byId(cur);
      if (v && available(v) && channelVideos().some((x) => x.id === v.id)) {
        state.index = channelVideos().findIndex((x) => x.id === v.id);
      }
      renderAll();
    }
  });
  cinema = createCinema({
    t, current: () => current(), locked,
    step, scheduleFit,
    isFullscreen: isAppFullscreen,
    savedScroll: () => fsSavedScroll,
    fsElement,
    async requestFullscreen() {
      const root = document.documentElement;
      if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: "hide" });
      else if (root.webkitRequestFullscreen) root.webkitRequestFullscreen();
      else if (root.webkitRequestFullScreen) root.webkitRequestFullScreen();
    },
    exitFullscreen: exitFs,
    markExited() {
      fsExitedAt = Date.now();
      clearTimeout(fsTimer);
      fsSavedScroll = cinema.savedScroll();
    }
  });
  state.auto = localStorage.getItem(AUTO_KEY) === "1";
  applyStatic();
  $("autoBtn").setAttribute("aria-pressed", state.auto ? "true" : "false");
  $("prevBtn").addEventListener("click", () => step(-1));
  $("nextBtn").addEventListener("click", () => step(1));
  $("favBtn").addEventListener("click", toggleFav);
  $("autoBtn").addEventListener("click", toggleAuto);
  $("fsBtn").addEventListener("click", toggleFs);
  $("cancelAuto").addEventListener("click", () => { state.auto = false; localStorage.setItem(AUTO_KEY, "0"); $("autoBtn").setAttribute("aria-pressed", "false"); stopAuto(); });
  $("aboutBtn").addEventListener("click", () => $("aboutDlg").showModal());
  $("surpriseBtn").addEventListener("click", surprise);
  window.addEventListener("online", () => { setOfflineBanner(); renderEmbed(current()); });
  window.addEventListener("offline", () => { setOfflineBanner(); renderEmbed(current()); });
  bindSwipe();
  bindKeys();
  bindFit();
  bindFullscreen();
  extras.start();
  cinema.start();
  plus = createPlus({ t, state, current, openVideo, byId });
  bindFeedInput();
  if (feedWanted()) {
    document.body.classList.add("feed-mode");
    buildFeed();
  }
  startFeedUpdates();
  window.matchMedia("(max-width: 480px) and (orientation: portrait)").addEventListener?.("change", () => {
    if (readStore(FEED_VIEW_KEY, null)) return;
    setFeedMode(phonePortrait(), false);
  });
  if (orderMode() === "random") {
    const list = channelVideos();
    const start = list.findIndex((v) => v.pinned === true || (state.data.daily && v.id === state.data.daily.id));
    state.index = start >= 0 ? start : 0;
  }
  renderAll();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}

main();

if ("serviceWorker" in navigator) {
  const sw = navigator.serviceWorker;
  let hadController = !!sw.controller;
  let reloadingForUpdate = false;
  sw.addEventListener("message", (e) => {
    if (e.data?.type === "tv-ia-sw-ping") e.ports[0]?.postMessage({ autoReload: true });
  });
  sw.addEventListener("controllerchange", () => {
    if (!hadController) {
      // First installation on this browser: the current page already has fresh data.
      hadController = true;
      return;
    }
    if (reloadingForUpdate) return;
    const now = Date.now();
    try {
      const last = Number(sessionStorage.getItem("tv-ia-sw-reload") || 0);
      if (now - last >= 0 && now - last < 10000) return;
      sessionStorage.setItem("tv-ia-sw-reload", String(now));
    } catch { /* storage unavailable: the in-page guard still applies */ }
    reloadingForUpdate = true;
    extras?.beforeUpdateReload();
    location.reload();
  });
}
