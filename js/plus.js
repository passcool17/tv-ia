// TV IA 1.3: cat host, weekly top, Devine, suggest to dad, parent review.
import { readStore, writeStore } from "./extras.js";

const $ = (id) => document.getElementById(id);
const WEEK_MS = 7 * 24 * 3600 * 1000;
const ACTIVITY_KEY = "tv-ia-activity";
const SOUND_KEY = "tv-ia-host-sound";
const REVIEW_KEY = "tv-ia-review-choices";
const CLIPS = ["bonjour", "video-du-jour", "regarde", "trop-drole", "encore", "devine", "bravo", "presque", "top-semaine", "bye"];

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "text") e.textContent = v;
    else if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) e.setAttribute(k, v);
  }
  e.append(...children.filter(Boolean));
  return e;
}

export function parseXStatus(value) {
  const text = String(value || "").trim();
  const found = text.match(/https?:\/\/[^\s]+/i);
  const raw = found ? found[0] : text;
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (!["https:", "http:"].includes(u.protocol)) return null;
  const host = u.hostname.toLowerCase();
  if (!["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"].includes(host)) return null;
  const m = u.pathname.match(/^\/(?:([A-Za-z0-9_]{1,15})|i\/web)\/status\/(\d{5,25})(?:\/(?:video|photo)\/\d+)?\/?$/);
  if (!m) return null;
  return { id: m[2], url: "https://x.com/" + (m[1] || "i") + "/status/" + m[2] };
}

export function encodeChoices(approved, rejected) {
  const enc = (ids) => [...ids].map((id) => BigInt(id).toString(36)).join(",");
  return "TVIA1:a:" + enc(approved) + ";r:" + enc(rejected);
}

export function createPlus(api) {
  const { t, state, current, openVideo, byId } = api;
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- activity (local only) ----------
  function activity() {
    const raw = readStore(ACTIVITY_KEY, []);
    const cutoff = Date.now() - WEEK_MS;
    return Array.isArray(raw) ? raw.filter((e) => e && typeof e.id === "string" && Number(e.at) >= cutoff) : [];
  }
  function record(id, kind, weight) {
    if (!id) return;
    const list = activity();
    list.push({ id: String(id), kind, w: weight, at: Date.now() });
    writeStore(ACTIVITY_KEY, list.slice(-600));
  }
  let lastWatch = null;
  function noteWatch(v) {
    if (!v || v.id === lastWatch) return;
    lastWatch = v.id;
    record(v.id, "watch", 1);
  }
  $("likeBtn").addEventListener("click", () => {
    const v = current();
    if (v && state.votes[v.id] === "up") record(v.id, "like", 3);
  });
  $("favBtn").addEventListener("click", () => {
    const v = current();
    if (v && state.favorites.includes(v.id)) record(v.id, "fav", 2);
  });

  // ---------- voice ----------
  let soundOn = readStore(SOUND_KEY, false) === true;
  let gesture = false;
  let audio = null;
  let talkTimer = 0;
  const markGesture = () => { gesture = true; };
  window.addEventListener("pointerdown", markGesture, { capture: true });
  window.addEventListener("keydown", markGesture, { capture: true });

  function mascot(pose) {
    const wrap = el("span", { class: "mascot", "aria-hidden": "true" });
    for (const p of ["idle", "talking", "excited"]) {
      wrap.append(el("img", { src: "img/mascotte/mascotte-" + p + ".svg", alt: "", width: "112", height: "112", "data-pose": p, decoding: "async" }));
    }
    wrap.dataset.pose = pose || "idle";
    return wrap;
  }
  function setPose(node, pose) { if (node) node.dataset.pose = pose; }

  function stopTalk() {
    clearInterval(talkTimer);
    talkTimer = 0;
    document.querySelectorAll(".mascot.is-talking").forEach((m) => m.classList.remove("is-talking"));
  }
  function speak(name, mascotNode) {
    if (!CLIPS.includes(name)) return;
    stopTalk();
    if (mascotNode && !reduced()) {
      mascotNode.classList.add("is-talking");
      let flip = false;
      talkTimer = setInterval(() => {
        flip = !flip;
        mascotNode.dataset.mouth = flip ? "talking" : "idle";
      }, 180);
    }
    if (!soundOn || !gesture) { setTimeout(stopTalk, 1600); return; }
    try {
      audio?.pause();
      audio = new Audio("audio/chat-" + name + ".mp3");
      audio.addEventListener("ended", stopTalk);
      audio.addEventListener("error", stopTalk);
      audio.play().catch(stopTalk);
    } catch { stopTalk(); }
  }

  function soundButton() {
    const b = el("button", { type: "button", class: "ctrl host-sound", id: "hostSoundBtn", "aria-pressed": soundOn ? "true" : "false" });
    const label = () => {
      b.replaceChildren(
        el("span", { class: "sound-icon", "aria-hidden": "true" }),
        el("span", { class: "ctrl-label", text: soundOn ? t("soundOn") : t("soundOff") })
      );
      b.setAttribute("aria-pressed", soundOn ? "true" : "false");
      b.setAttribute("aria-label", soundOn ? t("soundOn") : t("soundOff"));
    };
    b.addEventListener("click", () => {
      soundOn = !soundOn;
      gesture = true;
      writeStore(SOUND_KEY, soundOn);
      label();
      if (soundOn) speak("bonjour", hostMascot);
      else { audio?.pause(); stopTalk(); }
    });
    label();
    return b;
  }

  // ---------- host ----------
  let hostMascot = null;
  let hostBubble = null;
  let greeted = false;
  function buildHost() {
    const daily = $("daily");
    const host = el("section", { class: "host", id: "host", "aria-label": t("hostName") });
    hostMascot = mascot("idle");
    hostBubble = el("p", { class: "bubble", id: "hostBubble", role: "status" });
    const actions = el("div", { class: "host-actions" },
      soundButton(),
      el("button", { type: "button", class: "ctrl", id: "topWeekBtn", text: t("topWeek"), onclick: openTop }),
      el("button", { type: "button", class: "ctrl", id: "devineBtn", text: t("devine"), onclick: openDevine }),
      el("button", { type: "button", class: "ctrl", id: "suggestBtn", text: t("suggestDad"), onclick: openSuggest })
    );
    host.append(hostMascot, el("div", { class: "host-text" }, hostBubble, actions));
    daily.after(host);
    const hostDlg = sheet("hostDlg", t("hostName"));
    const button = el("button", {
      type: "button", class: "ctrl feed-host-btn", id: "feedHostBtn",
      "aria-label": t("feedHost"), "aria-haspopup": "dialog", title: t("feedHost"),
      onclick: () => {
        hostDlg.append(host);
        openSheet(hostDlg);
      }
    }, el("img", { src: "img/mascotte/mascotte-idle.svg", alt: "", width: "36", height: "36" }));
    $('feedToolbar')?.prepend(button);
    host.addEventListener("click", (e) => {
      if (hostDlg.open && e.target instanceof Element && e.target.closest("#topWeekBtn, #devineBtn, #suggestBtn")) {
        hostDlg.close();
        daily.after(host);
      }
    }, true);
    hostDlg.addEventListener("close", () => {
      if (!hostDlg.open) daily.after(host);
      if (!document.querySelector("dialog[open]") && document.body.classList.contains("feed-mode")) button.focus({ preventScroll: true });
    });
  }
  function presentDaily() {
    if (!hostBubble) return;
    const daily = state.data?.daily && byId(state.data.daily.id);
    hostBubble.textContent = daily ? t("hostDaily") : t("hostHello");
    if (!greeted) {
      greeted = true;
      setPose(hostMascot, "idle");
    }
  }

  // ---------- dialogs ----------
  function sheet(id, title) {
    let dlg = $(id);
    if (!dlg) {
      dlg = el("dialog", { id, class: "sheet", "aria-labelledby": id + "Title" });
      document.body.append(dlg);
    }
    dlg.replaceChildren(
      el("div", { class: "sheet-head" },
        el("h2", { id: id + "Title", text: title }),
        el("button", { type: "button", class: "ctrl", text: t("close"), onclick: () => dlg.close() })
      )
    );
    return dlg;
  }
  function openSheet(dlg) { if (!dlg.open) dlg.showModal(); }

  // ---------- weekly top ----------
  function weeklyTop() {
    const scores = new Map();
    for (const e of activity()) {
      if (!byId(e.id) || state.votes[e.id] === "down") continue;
      scores.set(e.id, (scores.get(e.id) || 0) + (Number(e.w) || 1));
    }
    return [...scores.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, score]) => ({ v: byId(id), score }));
  }
  function openTop() {
    const dlg = sheet("topDlg", t("topWeek"));
    const list = weeklyTop();
    const m = mascot("excited");
    dlg.append(el("div", { class: "host-inline" }, m, el("p", { class: "bubble", text: list.length ? t("hostTop") : t("topEmpty") })));
    if (list.length) {
      const ol = el("ol", { class: "top-list", id: "topList" });
      list.forEach(({ v }, i) => {
        const b = el("button", { type: "button", class: "top-item", "data-id": v.id, onclick: () => { dlg.close(); openVideo(v); } },
          el("span", { class: "rank", text: String(i + 1) }),
          el("span", { class: "top-title", text: v.title_fr || v.text || ("@" + v.author_handle) })
        );
        if (i === 0) b.prepend(trophy());
        ol.append(el("li", {}, b));
      });
      dlg.append(ol);
    }
    dlg.append(el("p", { class: "credit", text: t("localOnly") }));
    openSheet(dlg);
    speak("top-semaine", m);
  }
  function trophy() {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("class", "trophy");
    s.setAttribute("aria-hidden", "true");
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", "M8 4h8v5a4 4 0 0 1-8 0V4zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M9 17h6");
    p.setAttribute("fill", "none");
    p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "2");
    p.setAttribute("stroke-linecap", "round");
    s.append(p);
    return s;
  }

  // ---------- suggest to dad ----------
  function openSuggest() {
    const dlg = sheet("suggestDlg", t("suggestDad"));
    const input = el("input", { id: "suggestInput", type: "url", inputmode: "url", autocomplete: "off", placeholder: "https://x.com/…/status/…" });
    const error = el("p", { id: "suggestError", class: "form-error", role: "alert" });
    const preview = el("p", { id: "suggestPreview", class: "suggest-preview" });
    const send = el("button", { type: "submit", class: "ctrl primary", id: "suggestSend", text: t("suggestSend") });
    const form = el("form", { class: "suggest-form", novalidate: "" },
      el("label", { for: "suggestInput" }, el("span", { text: t("suggestLabel") })),
      input, error,
      el("p", { class: "credit", text: t("suggestHelp") }),
      preview,
      el("div", { class: "dialog-actions" }, send)
    );
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const parsed = parseXStatus(input.value);
      if (!parsed) {
        error.textContent = t("suggestInvalid");
        input.setAttribute("aria-invalid", "true");
        preview.textContent = "";
        return;
      }
      error.textContent = "";
      input.removeAttribute("aria-invalid");
      const message = t("suggestMessage", { url: parsed.url });
      preview.textContent = message;
      if (navigator.share) {
        try { await navigator.share({ text: message }); return; } catch (err) { if (err?.name === "AbortError") return; }
      }
      try {
        await navigator.clipboard.writeText(message);
        preview.textContent = message + " — " + t("suggestCopied");
      } catch {
        preview.textContent = message;
      }
    });
    dlg.append(form);
    const params = new URLSearchParams(location.search);
    const shared = params.get("url") || params.get("text") || "";
    if (shared) input.value = shared;
    openSheet(dlg);
    input.focus({ preventScroll: true });
  }

  // ---------- Devine ----------
  let devine = null;
  async function loadDevine() {
    if (devine) return devine;
    try {
      const r = await fetch("data/devine.json");
      devine = r.ok ? await r.json() : { videos: [] };
    } catch { devine = { videos: [] }; }
    return devine;
  }
  async function openDevine() {
    const data = await loadDevine();
    const pool = (data.videos || []).filter((q) => byId(q.id));
    const dlg = sheet("devineDlg", t("devine"));
    if (!pool.length) {
      dlg.append(el("p", { text: t("devineEmpty") }));
      openSheet(dlg);
      return;
    }
    const cur = current();
    const pick = pool.find((q) => q.id === cur?.id) || pool[Math.floor(Math.random() * pool.length)];
    const v = byId(pick.id);
    const m = mascot("idle");
    const feedback = el("p", { id: "devineFeedback", class: "devine-feedback", role: "status" });
    dlg.append(
      el("div", { class: "host-inline" }, m, el("p", { class: "bubble", text: t("devineQuestion") })),
      el("img", { class: "devine-still", id: "devineStill", src: pick.poster, alt: t("devineStillAlt"), width: String(pick.width || 270), height: String(pick.height || 480) }),
      el("p", { class: "devine-prompt", text: pick.prompt })
    );
    const choices = el("div", { class: "devine-choices", id: "devineChoices" });
    let solved = false;
    pick.choices.forEach((choice, i) => {
      choices.append(el("button", { type: "button", class: "ctrl devine-choice", "data-choice": String(i), text: choice, onclick: (ev) => {
        if (solved) return;
        navigator.vibrate?.(10);
        if (i === pick.answer) {
          solved = true;
          ev.currentTarget.classList.add("is-correct");
          feedback.textContent = t("devineBravo");
          setPose(m, "excited");
          speak("bravo", m);
          const play = el("button", { type: "button", class: "ctrl primary", id: "devinePlay", text: t("devinePlay"), onclick: () => { dlg.close(); openVideo(v); } });
          dlg.append(play);
          play.focus({ preventScroll: true });
        } else {
          ev.currentTarget.classList.add("is-wrong");
          ev.currentTarget.disabled = true;
          feedback.textContent = t("devineAlmost");
          speak("presque", m);
        }
      } }));
    });
    dlg.append(choices, feedback,
      el("button", { type: "button", class: "text-btn", id: "devineSkip", text: t("devinePlay"), onclick: () => { dlg.close(); openVideo(v); } })
    );
    openSheet(dlg);
    speak("devine", m);
  }

  // ---------- parent review ----------
  let manifest = null;
  async function loadManifest() {
    if (manifest) return manifest;
    try {
      const r = await fetch("data/pending-manifest.json");
      manifest = r.ok ? await r.json() : { items: [] };
    } catch { manifest = { items: [] }; }
    return manifest;
  }
  function choices() {
    const c = readStore(REVIEW_KEY, { a: [], r: [] });
    return { a: Array.isArray(c?.a) ? c.a.map(String) : [], r: Array.isArray(c?.r) ? c.r.map(String) : [] };
  }
  function saveChoices(c) { writeStore(REVIEW_KEY, c); }

  async function openReview() {
    const data = await loadManifest();
    const blocked = new Set((state.data.blockedIds || []).map(String));
    const live = new Set(state.data.videos.map((v) => String(v.id)));
    const items = (data.items || []).map((x) => Array.isArray(x) ? { id: String(x[0]), h: x[1] } : { id: String(x.id), h: x.h || x.handle })
      .filter((x) => /^\d+$/.test(x.id) && !blocked.has(x.id) && !live.has(x.id));
    const dlg = sheet("reviewDlg", t("reviewTitle"));
    dlg.classList.add("review-sheet");
    const progress = el("p", { id: "reviewProgress", class: "credit", role: "status" });
    const card = el("div", { class: "review-card", id: "reviewCard" });
    const embed = el("div", { class: "review-embed", id: "reviewEmbed" });
    const who = el("p", { class: "credit", id: "reviewWho" });
    const stamp = el("div", { class: "review-stamp", id: "reviewStamp", "aria-hidden": "true" });
    card.append(stamp, who, embed);
    const actions = el("div", { class: "review-actions" },
      el("button", { type: "button", class: "ctrl reject", id: "reviewReject", text: t("reviewReject"), onclick: () => decide("r") }),
      el("button", { type: "button", class: "ctrl", id: "reviewUndo", text: t("undo"), onclick: undo }),
      el("button", { type: "button", class: "ctrl approve", id: "reviewApprove", text: t("reviewApprove"), onclick: () => decide("a") })
    );
    const send = el("button", { type: "button", class: "ctrl primary", id: "reviewSend", text: t("reviewSend"), onclick: sendChoices });
    const code = el("textarea", { id: "reviewCode", class: "review-code", readonly: "", rows: "3", "aria-label": t("reviewCode") });
    const status = el("p", { id: "reviewStatus", class: "credit", role: "status" });
    const content = el("div", { class: "review-content" },
      el("p", { class: "credit", text: t("reviewHelp") }), progress, card, code, status);
    const footer = el("div", { class: "review-footer", id: "reviewFooter" }, actions,
      el("div", { class: "dialog-actions" }, send));
    dlg.append(content, footer);
    code.hidden = true;

    const history = [];
    function pendingItems() {
      const c = choices();
      const done = new Set([...c.a, ...c.r]);
      return items.filter((x) => !done.has(x.id));
    }
    let shown = null;
    function render() {
      const left = pendingItems();
      const c = choices();
      progress.textContent = t("reviewProgress", { n: left.length, a: c.a.length, r: c.r.length });
      if (document.documentElement.lang.startsWith("fr")) {
        progress.textContent = progress.textContent.replace(/\b1 approuvées\b/, "1 approuvée").replace(/\b1 refusées\b/, "1 refusée");
      }
      shown = left[0] || null;
      embed.replaceChildren();
      stamp.textContent = "";
      card.style.transform = "";
      if (!shown) {
        who.textContent = t("reviewDone");
        $("reviewApprove").disabled = true;
        $("reviewReject").disabled = true;
        return;
      }
      $("reviewApprove").disabled = false;
      $("reviewReject").disabled = false;
      who.textContent = "@" + shown.h;
      if (!navigator.onLine) {
        embed.append(el("p", { text: t("offline") }));
        return;
      }
      const bq = document.createElement("blockquote");
      bq.className = "twitter-tweet";
      bq.setAttribute("data-theme", "dark");
      bq.setAttribute("data-dnt", "true");
      const a = document.createElement("a");
      a.href = "https://x.com/" + shown.h + "/status/" + shown.id;
      a.textContent = a.href;
      bq.append(a);
      embed.append(bq);
      window.twttr?.widgets?.load?.(embed);
      if (!window.twttr) {
        const s = document.createElement("script");
        s.src = "https://platform.twitter.com/widgets.js";
        s.async = true;
        s.onload = () => window.twttr?.widgets?.load?.(embed);
        document.head.append(s);
      }
    }
    function decide(kind) {
      if (!shown) return;
      const c = choices();
      c[kind].push(shown.id);
      history.push(shown.id);
      saveChoices(c);
      navigator.vibrate?.(10);
      render();
    }
    function undo() {
      const id = history.pop();
      if (!id) return;
      const c = choices();
      c.a = c.a.filter((x) => x !== id);
      c.r = c.r.filter((x) => x !== id);
      saveChoices(c);
      render();
    }
    async function sendChoices() {
      const c = choices();
      if (!c.a.length && !c.r.length) { status.textContent = t("reviewNothing"); status.scrollIntoView({ block: "nearest" }); return; }
      const text = encodeChoices(c.a, c.r);
      code.hidden = false;
      code.value = text;
      if (navigator.share) {
        try { await navigator.share({ text }); status.textContent = t("reviewShared"); return; } catch (err) { if (err?.name === "AbortError") return; }
      }
      try { await navigator.clipboard.writeText(text); status.textContent = t("reviewCopied"); }
      catch { code.focus(); code.select(); status.textContent = t("reviewCopyManual"); }
    }

    let sx = 0, sy = 0, drag = false;
    card.addEventListener("pointerdown", (e) => { drag = true; sx = e.clientX; sy = e.clientY; });
    card.addEventListener("pointermove", (e) => {
      if (!drag || reduced()) return;
      const dx = e.clientX - sx;
      if (Math.abs(dx) > Math.abs(e.clientY - sy)) card.style.transform = "translateX(" + Math.max(-120, Math.min(120, dx)) + "px)";
    });
    card.addEventListener("pointerup", (e) => {
      if (!drag) return;
      drag = false;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      card.style.transform = "";
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy)) return;
      decide(dx > 0 ? "a" : "r");
    });
    card.addEventListener("pointercancel", () => { drag = false; card.style.transform = ""; });

    render();
    openSheet(dlg);
  }

  function addReviewButton() {
    const body = $("settingsBody");
    if (!body || $("reviewOpenBtn")) return;
    if (!body.querySelector("#limitTitle")) return; // only after the parent PIN unlocked settings
    const b = el("button", { type: "button", class: "ctrl", id: "reviewOpenBtn", text: t("reviewTitle"), onclick: () => { $("settingsDlg").close(); openReview(); } });
    const actions = body.querySelector(".dialog-actions");
    if (actions) actions.before(b); else body.append(b);
  }
  const settingsObserver = new MutationObserver(addReviewButton);
  settingsObserver.observe($("settingsBody"), { childList: true, subtree: true });

  buildHost();
  const params = new URLSearchParams(location.search);
  if (params.has("url") || params.has("text")) setTimeout(openSuggest, 0);

  return {
    noteWatch,
    presentDaily,
    openReview,
    weeklyTop
  };
}
