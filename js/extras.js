import { isParentalKey, readParental, writeParental, saveParentalPin, parentalResetPending, acknowledgeParentalReset, refreshParentalCopies, flushParental } from "./parental.js";

const $ = (id) => document.getElementById(id);
const PIN_KEY = "tv-ia-parent-pin";
const LIMIT_KEY = "tv-ia-screen-limit";
const TIME_KEY = "tv-ia-screen-time";
const VISIT_KEY = "tv-ia-last-visit";
const ATTEMPTS_KEY = "tv-ia-pin-attempts";

export function readStore(key, fallback) {
  if (isParentalKey(key)) return readParental(key, fallback);
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch { return fallback; }
}
export function writeStore(key, value) {
  if (isParentalKey(key)) return writeParental(key, value);
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { return false; }
}

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "text") e.textContent = v;
    else if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  e.append(...children.filter(Boolean));
  return e;
}
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function hashPin(pin, salt) {
  if (!window.crypto?.subtle) throw new Error("crypto unavailable");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ":" + pin));
  return hex(digest);
}
function localDay(ms) {
  const d = new Date(ms);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

export function createExtras(api) {
  const { t, state } = api;
  let locked = false;
  let toastTimer = 0;
  let toastUndo = null;
  let visitBaseline = null;
  let lastTime = Date.now();
  let counting = false;
  let memoryUsage = { day: localDay(Date.now()), usedMs: 0, bonusMs: 0 };

  // Visits
  {
    const previous = Number(readStore(VISIT_KEY, 0));
    let savedBaseline = null;
    try {
      savedBaseline = sessionStorage.getItem("tv-ia-update-baseline");
      sessionStorage.removeItem("tv-ia-update-baseline");
    } catch {}
    if (savedBaseline !== null) visitBaseline = Number(savedBaseline);
    else if (previous > 0) visitBaseline = previous;
    else {
      // Existing users updating from an earlier version have no visit timestamp.
      let returning = false;
      try {
        returning = Object.keys(localStorage).some((k) => k === "tv-ia-favorites" || k === "tv-ia-autonext");
      } catch {}
      if (navigator.serviceWorker?.controller) returning = true;
      visitBaseline = returning ? Date.parse("2027-01-01T10:15:15-05:00") : 0;
    }
    writeStore(VISIT_KEY, Date.now());
  }
  function rememberVisit() { writeStore(VISIT_KEY, Date.now()); }
  function isNew(v) {
    return !!v && visitBaseline > 0 && !!v.addedAt && Date.parse(v.addedAt) > visitBaseline;
  }
  function badge(v) {
    return isNew(v) ? el("span", { class: "new-badge", text: t("newBadge") }) : null;
  }

  // Toast
  function hideToast() {
    clearTimeout(toastTimer);
    const toast = $("toast");
    const hadFocus = toast.contains(document.activeElement);
    toast.hidden = true;
    toastUndo = null;
    if (hadFocus && !locked) ($("surpriseBtn").disabled ? $("settingsBtn") : $("surpriseBtn")).focus({ preventScroll: true });
  }
  function showToast(message, { undo = null, link = null } = {}) {
    clearTimeout(toastTimer);
    const toast = $("toast");
    $("toastText").textContent = "";
    $("toastText").textContent = message;
    toastUndo = undo;
    $("toastUndo").hidden = !undo;
    $("toastUndo").textContent = t("undo");
    const a = $("toastLink");
    a.hidden = !link;
    if (link) { a.href = link; a.textContent = t("openOnX"); }
    toast.hidden = false;
    const expire = () => {
      if (toast.contains(document.activeElement) || toast.matches(":hover")) {
        toastTimer = setTimeout(expire, 2000);
        return;
      }
      hideToast();
    };
    toastTimer = setTimeout(expire, undo || link ? 9000 : 4000);
  }
  $("toastUndo").addEventListener("click", () => {
    const undo = toastUndo;
    hideToast();
    if (undo && !locked) undo();
  });

  // Votes
  function hiddenList() {
    return state.data.videos.filter((v) => state.votes[v.id] === "down");
  }
  function renderHidden() {
    const list = hiddenList();
    $("hiddenBtn").querySelector(".ctrl-label").textContent = t("hiddenVideos") + " · " + list.length;
    const ul = $("hiddenList");
    ul.replaceChildren();
    if (!list.length) {
      ul.append(el("li", { class: "credit", text: t("hiddenEmpty") }));
      return;
    }
    for (const v of list) {
      const restore = el("button", {
        type: "button", class: "text-btn", "data-restore": v.id,
        "aria-label": t("restoreVideo") + " : " + (v.text || "@" + v.author_handle),
        text: t("restore"),
        onclick: () => {
          delete state.votes[v.id];
          api.saveVotes();
          api.refreshPreservingCurrent();
          renderHidden();
          const next = $("hiddenList").querySelector("button") || $("hiddenClose");
          next.focus({ preventScroll: true });
        }
      });
      ul.append(el("li", {}, el("div", {}, el("strong", { text: v.text || t("videoOf") }), el("p", { class: "credit", text: "@" + v.author_handle })), restore));
    }
  }

  function render() {
    const v = api.current();
    for (const id of ["likeBtn", "dislikeBtn", "shareBtn"]) $(id).disabled = !v;
    $("likeBtn").setAttribute("aria-pressed", v && state.votes[v.id] === "up" ? "true" : "false");
    $("surpriseBtn").disabled = !api.canSurprise();
    renderHidden();
  }

  $("likeBtn").addEventListener("click", () => {
    const v = api.current();
    if (!v || locked) return;
    if (state.votes[v.id] === "up") delete state.votes[v.id];
    else state.votes[v.id] = "up";
    api.saveVotes();
    navigator.vibrate?.(10);
    api.refreshPreservingCurrent();
    $("likeBtn").focus({ preventScroll: true });
  });

  $("dislikeBtn").addEventListener("click", () => {
    const v = api.current();
    if (!v || locked) return;
    const before = { channel: state.channel, index: state.index };
    const previous = state.votes[v.id];
    state.votes[v.id] = "down";
    api.saveVotes();
    navigator.vibrate?.(10);
    api.afterHide(before.index);
    if (!document.querySelector(":focus") || document.activeElement === document.body || $(document.activeElement.id)?.disabled) {
      $("dislikeBtn").disabled ? $("hiddenBtn").focus({ preventScroll: true }) : $("dislikeBtn").focus({ preventScroll: true });
    } else {
      ($("dislikeBtn").disabled ? $("hiddenBtn") : $("dislikeBtn")).focus({ preventScroll: true });
    }
    showToast(t("videoHidden"), {
      undo: () => {
        if (previous) state.votes[v.id] = previous;
        else delete state.votes[v.id];
        api.saveVotes();
        api.openVideo(v, before.channel);
        $("likeBtn").focus({ preventScroll: true });
      }
    });
  });

  $("hiddenBtn").addEventListener("click", () => {
    if (locked) return;
    renderHidden();
    $("hiddenDlg").showModal();
    $("hiddenClose").focus();
  });
  $("hiddenClose").addEventListener("click", () => closeDialog($("hiddenDlg")));

  // Sharing only happens after the user activates this button.
  async function copyLink(v) {
    try {
      await navigator.clipboard.writeText(v.url);
      showToast(t("linkCopied"));
      return;
    } catch {}
    let copied = false;
    const previousFocus = document.activeElement;
    const area = el("textarea", { readonly: "", "aria-hidden": "true", class: "copy-buffer" });
    area.value = v.url;
    document.body.append(area);
    try {
      area.select();
      copied = document.execCommand("copy");
    } catch {}
    area.remove();
    previousFocus?.focus?.({ preventScroll: true });
    if (copied) showToast(t("linkCopied"));
    else showToast(t("copyFailed"), { link: v.url });
  }
  $("shareBtn").addEventListener("click", async () => {
    const v = api.current();
    if (!v || locked) return;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "TV IA", text: (v.text || t("videoOf")) + " — @" + v.author_handle, url: v.url });
        return;
      } catch (e) {
        if (e?.name === "AbortError") return;
      }
    }
    await copyLink(v);
  });

  // Screen time
  function limit() {
    if (!readStore(PIN_KEY, null)) return 30;
    const n = Number(readStore(LIMIT_KEY, 30));
    return [0, 15, 30, 45, 60].includes(n) ? n : 30;
  }
  function usage() {
    const u = readStore(TIME_KEY, memoryUsage);
    if (!u || typeof u !== "object" || typeof u.day !== "string") return memoryUsage;
    return { day: u.day, usedMs: Math.max(0, Number(u.usedMs) || 0), bonusMs: Math.max(0, Number(u.bonusMs) || 0) };
  }
  function canCount() {
    return !locked && document.visibilityState === "visible" && !!api.current() && !$("settingsDlg").open;
  }

  function syncTime(force = false) {
    const now = Date.now();
    const u = usage();
    const today = localDay(now);
    let changed = false;
    if (u.day !== today) {
      const start = new Date(now);
      start.setHours(0, 0, 0, 0);
      u.day = today;
      u.bonusMs = 0;
      u.usedMs = counting ? Math.max(0, now - Math.max(lastTime, start.getTime())) : 0;
      changed = true;
    } else if (counting && now > lastTime) {
      u.usedMs += now - lastTime;
      changed = true;
    }
    lastTime = now;
    const lim = limit();
    const expired = lim > 0 && u.usedMs >= lim * 60000 + u.bonusMs;
    if (changed || force) {
      memoryUsage = u;
      writeStore(TIME_KEY, u);
    }
    if (expired && !locked) lock();
    else if (!expired && locked) unlock();
    counting = canCount();
  }

  function closeDialog(dlg) {
    if (!dlg?.open) return;
    if (dlg.id === "breakDlg") return;
    dlg.close();
    if (dlg.id === "settingsDlg") {
      if (resetNoticeVisible) acknowledgeParentalReset();
      resetNoticeVisible = false;
      $("settingsBody").replaceChildren();
      $("settingsBtn").focus({ preventScroll: true });
    } else if (dlg.id === "hiddenDlg") {
      ($("hiddenBtn").offsetParent ? $("hiddenBtn") : $("settingsBtn")).focus({ preventScroll: true });
    }
    counting = canCount();
    lastTime = Date.now();
  }

  function attemptsBlocked() {
    const a = readStore(ATTEMPTS_KEY, { count: 0, until: 0 });
    return a && Number(a.until) > Date.now();
  }

  function pinForm(mode, onSuccess, onCancel) {
    const creating = mode === "create";
    let active;
    const input = el("input", {
      id: "pinInput", type: "password", inputmode: "numeric", pattern: "[0-9]*",
      maxlength: "6", autocomplete: creating ? "new-password" : "off", required: "",
      "aria-describedby": "pinError"
    });
    active = input;
    const confirm = creating ? el("input", {
      id: "pinConfirm", type: "password", inputmode: "numeric", pattern: "[0-9]*",
      maxlength: "6", autocomplete: "new-password", required: "", "aria-describedby": "pinError"
    }) : null;
    input.addEventListener("focus", () => { active = input; });
    confirm?.addEventListener("focus", () => { active = confirm; });
    const error = el("p", { id: "pinError", class: "form-error", role: "alert" });
    const showError = (key) => {
      error.textContent = t(key);
      input.setAttribute("aria-invalid", "true");
    };
    const pad = el("div", { class: "keypad", role: "group", "aria-label": t("keypad") });
    for (const d of ["1", "2", "3", "4", "5", "6", "7", "8", "9"]) {
      pad.append(el("button", { type: "button", class: "text-btn", "data-digit": d, text: d, onclick: () => {
        if (active.value.length < 6) active.value += d;
        error.textContent = "";
        input.removeAttribute("aria-invalid");
      } }));
    }
    pad.append(
      el("button", { type: "button", class: "text-btn keypad-small", text: t("clear"), onclick: () => { active.value = ""; } }),
      el("button", { type: "button", class: "text-btn", "data-digit": "0", text: "0", onclick: () => { if (active.value.length < 6) active.value += "0"; } }),
      el("button", { type: "button", class: "text-btn keypad-small", text: t("erase"), "aria-label": t("eraseDigit"), onclick: () => { active.value = active.value.slice(0, -1); } })
    );

    const submit = el("button", { type: "submit", id: "pinSubmit", class: "ctrl primary", text: creating ? t("savePin") : t("unlock") });
    let busy = false;
    const form = el("form", { class: "pin-form", novalidate: "" },
      el("p", { text: creating ? t("createPinHelp") : t("enterPinHelp") }),
      el("div", { class: creating ? "pin-fields two" : "pin-fields" },
        el("label", {}, el("span", { text: creating ? t("newPin") : t("parentPin") }), input),
        confirm ? el("label", {}, el("span", { text: t("confirmPin") }), confirm) : null
      ),
      error,
      pad
    );

    async function verify() {
      if (busy) return false;
      const value = input.value;
      if (!/^[0-9]{4,6}$/.test(value)) { showError("pinInvalid"); return false; }
      const saved = readStore(PIN_KEY, null);
      if (creating && !saved) {
        if (value !== confirm.value) { showError("pinMismatch"); return false; }
        busy = true;
        try {
          const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
          const hash = await hashPin(value, salt);
          if (!await saveParentalPin({ salt, hash, algorithm: "SHA-256" })) throw new Error("storage");
          return true;
        } catch {
          showError("pinStorageError");
          return false;
        } finally { busy = false; }
      }
      if (attemptsBlocked()) { showError("pinWait"); return false; }
      busy = true;
      try {
        const hash = await hashPin(value, saved?.salt || "");
        if (saved && hash === saved.hash) {
          writeStore(ATTEMPTS_KEY, { count: 0, until: 0 });
          return true;
        }
        const a = readStore(ATTEMPTS_KEY, { count: 0, until: 0 }) || { count: 0, until: 0 };
        const count = (Number(a.count) || 0) + 1;
        writeStore(ATTEMPTS_KEY, count >= 5 ? { count: 0, until: Date.now() + 30000 } : { count, until: 0 });
        input.value = "";
        showError(count >= 5 ? "pinWait" : "pinWrong");
        return false;
      } catch {
        showError("pinStorageError");
        return false;
      } finally { busy = false; }
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (await verify()) onSuccess("resume");
    });
    const actions = el("div", { class: "dialog-actions" }, submit);
    if (locked) {
      actions.append(el("button", { type: "button", class: "ctrl", id: "breakSettings", text: t("parentSettings"), onclick: async () => {
        if (await verify()) onSuccess("settings");
      } }));
    }
    if (onCancel) actions.append(el("button", { type: "button", class: "ctrl", id: "settingsClose", text: t("close"), onclick: onCancel }));
    form.append(actions);
    if (creating) {
        const switcher = el("button", { type: "button", class: "text-btn", text: t("confirmPin"), onclick: () => {
        active = confirm;
        showConfirmationHint.textContent = t("confirmationActive");
      } });
      const showConfirmationHint = el("p", { class: "credit", "aria-live": "polite" });
      // The remote can move between the two fields; this button selects the confirmation field
      // for the on-screen keypad without requiring a system keyboard.
      form.insertBefore(el("div", { class: "confirm-switch" }, switcher, showConfirmationHint), pad);
    }
    return form;
  }

  let resetNoticeVisible = false;
  function resetNotice() {
    if (!resetNoticeVisible) return null;
    return el("div", { id: "settingsResetNotice", class: "reset-notice", role: "status" },
      el("strong", { text: t("settingsReset") }),
      el("p", { text: t("settingsResetHelp") }));
  }

  function orderToggle() {
    const mode = readStore("tv-ia-order", "random") === "ranked" ? "ranked" : "random";
    const group = el("div", { class: "limit-options", id: "orderOptions", role: "group", "aria-labelledby": "orderTitle" });
    for (const value of ["random", "ranked"]) {
      group.append(el("button", {
        type: "button", class: "ctrl", "data-order": value,
        "aria-pressed": mode === value ? "true" : "false",
        text: value === "random" ? t("orderRandom") : t("orderRanked"),
        onclick: () => {
          writeStore("tv-ia-order", value);
          location.reload();
        }
      }));
    }
    return el("div", { class: "order-setting" }, el("h3", { id: "orderTitle", text: t("orderLabel") }), group);
  }

  function showSettings() {
    if (!readStore(PIN_KEY, null)) { openSettings(); return; }
    const body = $("settingsBody");
    const u = usage();
    const options = el("div", { class: "limit-options", role: "group", "aria-labelledby": "limitTitle" });
    for (const n of [0, 15, 30, 45, 60]) {
      options.append(el("button", {
        type: "button", class: "ctrl", "data-limit": String(n),
        "aria-pressed": limit() === n ? "true" : "false",
        text: n === 0 ? t("timerOff") : t("minutes", { n }),
        onclick: () => {
          if (!readStore(PIN_KEY, null)) return;
          syncTime();
          writeStore(LIMIT_KEY, n);
          for (const b of options.children) b.setAttribute("aria-pressed", b.dataset.limit === String(n) ? "true" : "false");
        }
      }));
    }
    body.replaceChildren(...[
      el("h2", { id: "settingsTitle", text: t("parentSettings") }),
      resetNotice(),
      el("h3", { id: "limitTitle", text: t("dailyLimit") }),
      el("p", { class: "credit", text: t("timerHelp") }),
      options,
      el("p", { text: t("usedToday", { n: Math.floor(u.usedMs / 60000) }) }),
      el("p", { class: "credit", text: t("localOnly") }),
      orderToggle(),
      el("div", { class: "dialog-actions" },
        el("button", { type: "button", class: "ctrl", text: t("changePin"), onclick: changePinForm }),
        el("button", { type: "button", class: "ctrl primary", id: "settingsClose", text: t("close"), onclick: () => closeDialog($("settingsDlg")) })
      )
    ].filter(Boolean));
    (options.querySelector('[aria-pressed="true"]') || options.firstElementChild).focus({ preventScroll: true });
  }

  function changePinForm() {
    // Parent is already authenticated in this open dialog.
    const old = readStore(PIN_KEY, null);
    // Build independent inputs below.
    const first = el("input", { id: "pinInput", type: "password", inputmode: "numeric", maxlength: "6", autocomplete: "new-password" });
    const second = el("input", { id: "pinConfirm", type: "password", inputmode: "numeric", maxlength: "6", autocomplete: "new-password" });
    const error = el("p", { class: "form-error", role: "alert" });
    let active = first;
    first.addEventListener("focus", () => active = first);
    second.addEventListener("focus", () => active = second);
    const pad = el("div", { class: "keypad" });
    for (const d of "1234567890") pad.append(el("button", { type: "button", class: "text-btn", "data-digit": d, text: d, onclick: () => { if (active.value.length < 6) active.value += d; } }));
    pad.append(
      el("button", { type: "button", class: "text-btn keypad-small", text: t("erase"), onclick: () => { active.value = active.value.slice(0, -1); } }),
      el("button", { type: "button", class: "text-btn keypad-small", text: t("confirmPin"), onclick: () => { active = second; } })
    );
    const f = el("form", { class: "pin-form", novalidate: "" },
      el("label", {}, el("span", { text: t("newPin") }), first),
      el("label", {}, el("span", { text: t("confirmPin") }), second),
      error, pad,
      el("div", { class: "dialog-actions" },
        el("button", { type: "submit", class: "ctrl primary", text: t("savePin") }),
        el("button", { type: "button", class: "ctrl", text: t("cancel"), onclick: showSettings })
      )
    );
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!/^[0-9]{4,6}$/.test(first.value)) { error.textContent = t("pinInvalid"); return; }
      if (first.value !== second.value) { error.textContent = t("pinMismatch"); return; }
      try {
        const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
        const hash = await hashPin(first.value, salt);
        if (!await saveParentalPin({ salt, hash, algorithm: "SHA-256" })) throw new Error("storage");
        showSettings();
      } catch {
        if (old && JSON.stringify(readStore(PIN_KEY, null)) !== JSON.stringify(old)) await saveParentalPin(old);
        error.textContent = t("pinStorageError");
      }
    });
    $("settingsBody").replaceChildren(el("h2", { id: "settingsTitle", text: t("changePin") }), f);
    pad.firstElementChild.focus({ preventScroll: true });
  }

  function openSettings() {
    if (locked) return;
    syncTime();
    const dlg = $("settingsDlg");
    const saved = readStore(PIN_KEY, null);
    if (parentalResetPending()) resetNoticeVisible = true;
    dlg.querySelector("#settingsBody").replaceChildren(...[
      el("h2", { id: "settingsTitle", text: t("parentSettings") }),
      resetNotice(),
      pinForm(saved ? "verify" : "create", showSettings, () => closeDialog(dlg))
    ].filter(Boolean));
    if (!dlg.open) dlg.showModal();
    counting = false;
    lastTime = Date.now();
    dlg.querySelector("[data-digit]")?.focus({ preventScroll: true });
  }
  $("settingsBtn").addEventListener("click", openSettings);

  function lock() {
    if (locked) return;
    locked = true;
    counting = false;
    hideToast();
    for (const dlg of document.querySelectorAll("dialog[open]")) if (dlg.id !== "breakDlg") dlg.close();
    $("settingsBody").replaceChildren();
    api.stopPlayback();
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    if (fs && fs !== document.documentElement) {
      try {
        if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
        else document.webkitExitFullscreen?.();
      } catch {}
    }
    const saved = readStore(PIN_KEY, null);
    const moon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    moon.setAttribute("viewBox", "0 0 24 24");
    moon.setAttribute("class", "break-icon");
    moon.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z");
    path.setAttribute("fill", "currentColor");
    moon.append(path);
    $("breakBody").replaceChildren(
      el("div", { class: "break-layout" },
        el("div", { class: "break-intro" },
          moon,
          el("h2", { id: "breakTitle", tabindex: "-1", text: t("breakTitle") }),
          el("p", { text: t("breakText") }),
          el("p", { class: "credit", text: t("breakParent") })
        ),
        pinForm(saved ? "verify" : "create", (action) => {
          if (!readStore(PIN_KEY, null)) return;
          const u = usage();
          u.bonusMs += 15 * 60000;
          memoryUsage = u;
          writeStore(TIME_KEY, u);
          unlock();
          if (action === "settings") {
            $("settingsDlg").showModal();
            showSettings();
            counting = false;
            lastTime = Date.now();
          }
        }, null)
      )
    );
    const dlg = $("breakDlg");
    if (!dlg.open) dlg.showModal();
    $("breakTitle").focus({ preventScroll: true });
  }

  function unlock() {
    if (!locked) return;
    locked = false;
    if ($("breakDlg").open) $("breakDlg").close();
    $("breakBody").replaceChildren();
    lastTime = Date.now();
    counting = canCount();
    api.resumePlayback();
    $("nextBtn").focus({ preventScroll: true });
  }

  const breakDlg = $("breakDlg");
  breakDlg.addEventListener("cancel", (e) => e.preventDefault());
  breakDlg.addEventListener("close", () => {
    if (locked && !breakDlg.open) breakDlg.showModal();
  });
  for (const id of ["settingsDlg", "hiddenDlg"]) {
    const dlg = $(id);
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); closeDialog(dlg); });
    dlg.addEventListener("click", (e) => {
      if (e.target !== dlg) return;
      const r = dlg.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDialog(dlg);
    });
    let y0 = null;
    dlg.addEventListener("touchstart", (e) => {
      y0 = dlg.scrollTop <= 0 && e.target.closest?.("h2, .sheet-handle") ? e.touches[0].clientY : null;
    }, { passive: true });
    dlg.addEventListener("touchend", (e) => {
      if (y0 !== null && e.changedTouches[0].clientY - y0 > 70) closeDialog(dlg);
      y0 = null;
    }, { passive: true });
  }

  document.addEventListener("visibilitychange", () => {
    syncTime(true);
    rememberVisit();
  });
  window.addEventListener("pagehide", () => { syncTime(true); rememberVisit(); });
  window.addEventListener("storage", (e) => {
    if ([TIME_KEY, LIMIT_KEY].includes(e.key)) {
      // Another tab's stored total includes its own viewing time.
      syncTime();
    }
    if (e.key === "tv-ia-votes") {
      api.loadVotes();
      api.refreshPreservingCurrent();
    }
  });
  let ticks = 0;
  setInterval(() => {
    syncTime();
    if (++ticks % 15 === 0) refreshParentalCopies();
  }, 1000);

  function beforeUpdateReload() {
    syncTime(true);
    flushParental();
    try { sessionStorage.setItem("tv-ia-update-baseline", String(visitBaseline || 0)); } catch {}
  }

  function goBack() {
    if (locked) return true;
    for (const id of ["settingsDlg", "hiddenDlg"]) {
      if ($(id).open) { closeDialog($(id)); return true; }
    }
    return false;
  }

  return {
    isLocked: () => locked,
    badge, render, syncTime, goBack, beforeUpdateReload, showToast,
    start() {
      $("settingsBtn").setAttribute("aria-label", t("settings"));
      $("settingsBtn").title = t("settings");
      $("extraActions").setAttribute("aria-label", t("videoActions"));
      lastTime = Date.now();
      counting = false;
      syncTime(true);
    }
  };
}
