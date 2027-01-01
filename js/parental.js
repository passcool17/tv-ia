// Redundant local copies of parental controls. No server is involved.
export const PIN_KEY = "tv-ia-parent-pin";
export const LIMIT_KEY = "tv-ia-screen-limit";
export const TIME_KEY = "tv-ia-screen-time";
export const ATTEMPTS_KEY = "tv-ia-pin-attempts";
const LOCAL_KEY = "tv-ia-parental";
const scope = new URL("./", location.href);
const scopePath = scope.pathname.endsWith("/") ? scope.pathname : scope.pathname.replace(/[^/]*$/, "");
export const PARENTAL_CACHE = "parental-controls-tv-ia-" + scopePath;
const CACHE_URL = new URL("parental-controls-data", location.origin + scopePath).href;
const DB_NAME = "tv-ia-parental-" + scopePath;
const STORE = "controls";
const fields = {
  [PIN_KEY]: "pin",
  [LIMIT_KEY]: "limit",
  [TIME_KEY]: "usage",
  [ATTEMPTS_KEY]: "attempts"
};

let currentState = null;
let ready = false;
let dbPromise = null;
let pending = false;
let writing = null;

function day(ms = Date.now()) {
  const d = new Date(ms);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function bounded(promise, ms = 1500) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Storage timeout")), ms);
    Promise.resolve(promise).then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}
function parse(raw) {
  try { return raw === null ? null : JSON.parse(raw); }
  catch { return null; }
}
function validPin(p) {
  return !!p && typeof p === "object" && typeof p.salt === "string" && typeof p.hash === "string";
}
function valid(s) {
  return !!s && typeof s === "object" && s.version === 1 && Number.isFinite(s.rev);
}
function normalize(s) {
  const pin = validPin(s.pin) ? s.pin : null;
  let limit = [0, 15, 30, 45, 60].includes(s.limit) ? s.limit : 30;
  if (!pin) limit = 30;
  const today = day();
  const u = s.usage;
  const usage = u && typeof u === "object" && u.day === today
    ? { day: today, usedMs: Math.max(0, Number(u.usedMs) || 0), bonusMs: pin ? Math.max(0, Number(u.bonusMs) || 0) : 0 }
    : { day: today, usedMs: 0, bonusMs: 0 };
  return {
    version: 1,
    rev: Number(s.rev) || 0,
    pin,
    limit,
    usage,
    attempts: s.attempts && typeof s.attempts === "object" ? s.attempts : { count: 0, until: 0 },
    resetNotice: !!s.resetNotice
  };
}
function database() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => { db.close(); dbPromise = null; };
          db.onclose = () => { dbPromise = null; };
          resolve(db);
        };
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error("Storage blocked"));
      } catch (e) { reject(e); }
    }).catch((e) => { dbPromise = null; throw e; });
  }
  return dbPromise;
}
async function idb(mode, value) {
  const db = await database();
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      const req = mode === "readonly" ? store.get("current") : store.put(value, "current");
      tx.oncomplete = () => resolve(req.result ?? null);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Storage aborted"));
    } catch (e) { reject(e); }
  });
}
function readLocal() {
  const meta = parse(localStorage.getItem(LOCAL_KEY));
  const legacy = {};
  let found = false;
  for (const [key, field] of Object.entries(fields)) {
    const value = parse(localStorage.getItem(key));
    if (value !== null) { legacy[field] = value; found = true; }
  }
  if (valid(meta)) {
    const consistent = Object.entries(fields).every(([key, field]) => {
      const raw = localStorage.getItem(key);
      const expected = meta[field];
      if (field === "pin" && !expected) return raw === null || raw === "null";
      return raw !== null && JSON.stringify(parse(raw)) === JSON.stringify(expected);
    });
    return { ...meta, incomplete: !consistent };
  }
  if (found) return { version: 1, rev: 0, ...legacy, legacy: true };
  return null;
}
async function readCache() {
  // Avoid creating an empty cache before checking it.
  if (!(await caches.keys()).includes(PARENTAL_CACHE)) return null;
  const c = await caches.open(PARENTAL_CACHE);
  const r = await c.match(CACHE_URL);
  return r ? r.json() : null;
}
function writeLocal(s) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(s));
  for (const [key, field] of Object.entries(fields)) {
    if (field === "pin" && !s.pin) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(s[field]));
  }
}
async function writeCache(s) {
  const c = await caches.open(PARENTAL_CACHE);
  await c.put(CACHE_URL, new Response(JSON.stringify(s), { headers: { "Content-Type": "application/json" } }));
}
async function safe(fn) {
  try { return { ok: true, value: await bounded(fn()) }; }
  catch { return { ok: false, value: null }; }
}
function persistLocal() {
  try { writeLocal(currentState); return true; }
  catch { return false; }
}
function scheduleBackups() {
  pending = true;
  if (!writing) {
    writing = (async () => {
      while (pending) {
        pending = false;
        const copy = structuredClone(currentState);
        await Promise.all([
          safe(() => idb("readwrite", copy)),
          safe(() => writeCache(copy))
        ]);
      }
    })().finally(() => {
      writing = null;
      if (pending) scheduleBackups();
    });
  }
  return writing;
}
async function hadPreviousVisit() {
  try {
    if (Object.keys(localStorage).some((k) => k.startsWith("tv-ia-"))) return true;
  } catch {}
  try {
    if (navigator.serviceWorker?.controller) return true;
  } catch {}
  try {
    const keys = await bounded(caches.keys(), 500);
    if (keys.some((k) => k.startsWith("tv-ia-"))) return true;
  } catch {}
  return false;
}

export async function initParentalStore() {
  const previous = await hadPreviousVisit();
  const results = await Promise.all([
    safe(async () => readLocal()),
    safe(() => idb("readonly")),
    safe(readCache)
  ]);
  const copies = results.map((r) => r.ok && valid(r.value) ? r.value : null).filter(Boolean);
  if (copies.length) {
    // Prefer the latest complete snapshot. Legacy data migrate automatically.
    copies.sort((a, b) => {
      if (!!a.legacy !== !!b.legacy) return a.legacy ? 1 : -1;
      if (a.rev !== b.rev) return b.rev - a.rev;
      return Number(!!a.incomplete) - Number(!!b.incomplete);
    });
    currentState = normalize(copies[0]);
  } else {
    currentState = normalize({
      rev: Date.now(),
      pin: null,
      limit: 30,
      resetNotice: previous
    });
  }
  ready = true;
  persistLocal();
  // Start synchronizing backups without delaying the first screen.
  scheduleBackups();

  window.addEventListener("storage", (e) => {
    if (e.key === LOCAL_KEY && e.newValue) {
      const other = parse(e.newValue);
      if (valid(other) && other.rev > currentState.rev) currentState = normalize(other);
    }
  });
}
export function isParentalKey(key) {
  return ready && Object.prototype.hasOwnProperty.call(fields, key);
}
export function readParental(key, fallback) {
  const value = currentState?.[fields[key]];
  return value === null || value === undefined ? fallback : structuredClone(value);
}
function commit() {
  currentState.rev = Math.max(Date.now(), (currentState.rev || 0) + 1);
  const local = persistLocal();
  scheduleBackups();
  return local;
}
export function writeParental(key, value) {
  const field = fields[key];
  if (field === "limit" && !currentState.pin && value !== 30) return false;
  if (field === "usage" && !currentState.pin && value?.bonusMs > 0) {
    value = { ...value, bonusMs: 0 };
  }
  currentState[field] = structuredClone(value);
  return commit();
}
export async function flushParental() {
  while (writing) await writing;
  return hasParentalPin();
}
function hasParentalPin() { return validPin(currentState?.pin); }
export function parentalResetPending() { return !!currentState?.resetNotice; }
export function acknowledgeParentalReset() {
  if (currentState?.resetNotice) {
    currentState.resetNotice = false;
    commit();
  }
}
export async function saveParentalPin(pin) {
  const previous = currentState.pin;
  currentState.pin = pin;
  const local = commit();
  if (local) return true;
  // Another storage can still keep the PIN if localStorage is unavailable.
  await flushParental();
  const copies = await Promise.all([
    safe(() => idb("readonly")),
    safe(readCache)
  ]);
  if (copies.some((r) => r.ok && r.value?.pin?.hash === pin.hash)) return true;
  currentState.pin = previous;
  commit();
  return false;
}
export function refreshParentalCopies() {
  if (!ready) return;
  let missing = false;
  try {
    const local = readLocal();
    missing = !local || !!local.incomplete || !!local.legacy;
  } catch {}
  if (missing) persistLocal();
  scheduleBackups();
}
