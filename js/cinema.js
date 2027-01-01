
import { readStore, writeStore } from "./extras.js";

const HINT_KEY = "tv-ia-x-fullscreen-hint";
const $ = (id) => document.getElementById(id);

// Outer iframe geometry measured with Playwright. The footer is stable;
// the header varies with the length of the original post.
export const CALIBRATION = [
  { width: 250, side: 16.5, footer: 121.5 },
  { width: 300, side: 16.3, footer: 121.5 },
  { width: 350, side: 16.2, footer: 121.5 },
  { width: 400, side: 17.1, footer: 127.9 },
  { width: 450, side: 17.0, footer: 127.9 },
  { width: 500, side: 16.8, footer: 127.9 },
  { width: 550, side: 16.71, footer: 127.9 }
];

// Width / height of the media area for non-square videos.
// Newly collected videos default to X's most common square layout.
const NON_SQUARE = {
  "2138157184743784492": 1.7778,
  "2137704943415095696": 1.7751,
  "2128366182528880931": 1.7778,
  "2137030184339726691": 1.7805,
  "2137414567517180044": 1.78,
  "2137708742263398739": 1.3333,
  "2137404793278845260": 1.78,
  "2138649846324379867": 1.7792,
  "2138476012157518325": 1.7778,
  "2129912318934814833": 1.7778,
  "2133198765670776977": 1.7778,
  "2133938251937484965": 1.7778,
  "2125969618477199605": 1.5208,
  "2131797140519170517": 1.7778,
  "2138788783646777544": 1.7778,
  "2136273610251645244": 1.7778
};

// X chooses a compact or spacious tweet layout when the embed is created.
// At 550 px, the two layouts can be distinguished by the reported iframe height.
// [compact height, spacious height]
const HEIGHTS_550 = {"2137938660053991446":[742,753],
"2138157184743784492":[585,600],
"2137704943415095696":[563,577],
"2138772538918404332":[742,753],
"2138771874700050480":[742,753],
"2138943102027010456":[742,753],
"2128366182528880931":[632,673],
"2137030184339726691":[585,600],
"2134817833984893211":[811,825],
"2139007962462994561":[788,801],
"2136630042654339573":[834,849],
"2135924531977986293":[834,849],
"2136046198436122918":[788,825],
"2138606363144339643":[811,849],
"1988354947432452230":[719,729],
"2137414567517180044":[562,576],
"2138995216858091964":[742,753],
"2130354304833769894":[834,849],
"2137708742263398739":[659,673],
"2137404793278845260":[562,600],
"2136265826617729295":[834,849],
"2135550509620805950":[834,849],
"2134138525587247354":[811,825],
"2132645961100869665":[788,801],
"2135019964771791066":[765,777],
"2108712163917652136":[926,945],
"2138649846324379867":[562,576],
"2138476012157518325":[608,624],
"2114278663768441218":[834,849],
"2138642327979593799":[834,849],
"2134455439324586217":[811,825],
"2129912318934814833":[655,673],
"2136320517976293450":[742,753],
"2133198765670776977":[608,648],
"2133938251937484965":[746,768],
"2125969618477199605":[680,721],
"2135359717190799594":[765,777],
"2138806010798100967":[903,945],
"2135137764110713106":[788,801],
"2136988690249384169":[788,801],
"2133720347950379386":[788,801],
"2134038618381447627":[834,873],
"2135450003468615729":[788,801],
"2135808803564367934":[811,825],
"2136571021721563602":[857,873],
"2136195911357276337":[788,801],
"2132282623078850632":[811,825],
"2137356376087097855":[834,849],
"2137957998198984737":[788,801],
"2137958588861829236":[765,777],
"2137958433588740537":[765,801],
"2131797140519170517":[746,768],
"2137737939845267964":[926,969],
"2138788783646777544":[539,552],
"2136273610251645244":[539,552],
"2136266444870459532":[765,777],
"2136542153216319628":[742,753],
"2135580652795732292":[742,753],
"2130576976733667533":[903,921],
"2137717186412388803":[811,825],
"2133758769415000343":[788,801],
"2138081237415948432":[903,921],
"2135178872975241371":[811,825],
"2135073122567246136":[995,1017],
"2136996798061257114":[811,825],
"2134257694693282145":[857,897],
"2137958315212824846":[788,801]};

let lastCompact = null;

export function mediaBox(w, h, video) {
  const row = CALIBRATION.reduce((a, b) => Math.abs(b.width - w) < Math.abs(a.width - w) ? b : a);
  let side = row.side;
  let footer = row.footer;
  if (w >= 400) {
    const layout = video?.embedLayout;
    const known = HEIGHTS_550[video?.id] || (layout ? [layout.compact[0], layout.spacious[0]] : null);
    let compact = lastCompact ?? (window.innerWidth <= 420);
    if (known && w >= 549 && Math.min(Math.abs(h - known[0]), Math.abs(h - known[1])) <= 4) {
      compact = Math.abs(h - known[0]) < Math.abs(h - known[1]);
      lastCompact = compact;
    }
    side = compact ? 15.71 : 16.71;
    footer = compact ? 120.9 : 127.9;
    if (layout) footer = (compact ? layout.compact : layout.spacious)[1];
  }
  const ratio = Number(video?.mediaRatio) || NON_SQUARE[video?.id] || 1;
  // Insert slightly inside the media border to hide the tweet around it.
  const inset = 1.5;
  const rawW = Math.max(1, w - side * 2);
  const rawH = rawW / ratio;
  const rawY = h - footer - rawH;
  if (rawY < 0 || rawH > h) return null;
  return { x: side + inset, y: rawY + inset, w: rawW - inset * 2, h: rawH - inset * 2 };
}

export function createCinema(api) {
  const { t } = api;
  let active = false;
  let native = false;
  let requesting = false;
  let timer = 0;
  let savedScroll = 0;
  let returnFocus = null;
  let hintSeen = !!readStore(HINT_KEY, false);
  let hintTimer = 0;
  let hintFrame = 0;
  const hidden = [];

  const stage = $("stage");
  const box = $("embed");
  const ui = $("cinemaUi");
  const hint = $("xFullscreenHint");

  function resetBox() {
    for (const k of ["left", "top", "width", "height"]) {
      box.style[k] = "";
      box.style.removeProperty("--cinema-" + k);
    }
  }

  function clearCrop() {
    resetBox();
    const iframe = box.querySelector("iframe");
    const wrap = iframe?.parentElement;
    if (wrap && "cinemaWidth" in wrap.dataset) {
      wrap.style.width = wrap.dataset.cinemaWidth;
      wrap.style.maxWidth = wrap.dataset.cinemaMaxWidth || "";
      delete wrap.dataset.cinemaWidth;
      delete wrap.dataset.cinemaMaxWidth;
      wrap.style.transform = "";
      wrap.style.transformOrigin = "";
    }
  }

  function layout() {
    if (!active) return;
    const iframe = box.querySelector("iframe");
    const video = api.current();
    if (!iframe || !video) {
      resetBox();
      box.style.visibility = "";
      return;
    }
    const wrap = iframe.parentElement;
    if ("fsWidth" in wrap.dataset) {
      wrap.style.width = wrap.dataset.fsWidth;
      delete wrap.dataset.fsWidth;
    }
    if (!("cinemaWidth" in wrap.dataset)) {
      wrap.dataset.cinemaWidth = wrap.style.width;
      wrap.dataset.cinemaMaxWidth = wrap.style.maxWidth;
    }
    // Use the widest official embed: its footer stays on one line.
    if (wrap.style.width !== "550px") wrap.style.width = "550px";
    wrap.style.maxWidth = "none";

    const w = iframe.offsetWidth;
    const h = iframe.offsetHeight;
    const m = w && h ? mediaBox(w, h, video) : null;
    if (!m) {
      box.style.visibility = "hidden";
      return;
    }
    box.style.visibility = "";
    const W = stage.clientWidth || window.innerWidth;
    const H = stage.clientHeight || window.innerHeight;
    // Show the entire media area, preserving its proportions.
    const scale = Math.min(W / m.w, H / m.h);
    const dw = m.w * scale;
    const dh = m.h * scale;
    const ix = iframe.offsetParent === wrap ? iframe.offsetLeft : 0;
    const iy = iframe.offsetParent === wrap ? iframe.offsetTop : 0;
    box.style.setProperty("--cinema-left", ((W - dw) / 2) + "px");
    box.style.setProperty("--cinema-top", ((H - dh) / 2) + "px");
    box.style.setProperty("--cinema-width", dw + "px");
    box.style.setProperty("--cinema-height", dh + "px");
    wrap.style.transformOrigin = "0 0";
    wrap.style.transform = "translate(" + (-(m.x + ix) * scale) + "px," + (-(m.y + iy) * scale) + "px) scale(" + scale + ")";
    box.scrollTop = 0;
    box.scrollLeft = 0;
    stage.scrollTop = 0;
    stage.scrollLeft = 0;
  }

  function setChromeHidden(on) {
    if (on && !hidden.length) {
      let node = stage;
      while (node && node !== document.body) {
        const parent = node.parentElement;
        for (const sib of parent.children) {
          if (sib === node || ["DIALOG", "SCRIPT"].includes(sib.tagName) || sib.id === "toast") continue;
          hidden.push({ el: sib, inert: sib.inert });
          sib.classList.add("cinema-chrome-hidden");
          sib.inert = true;
        }
        node = parent;
      }
    } else if (!on) {
      for (const item of hidden) {
        item.el.classList.remove("cinema-chrome-hidden");
        item.el.inert = item.inert;
      }
      hidden.length = 0;
    }
  }

  function hideUi() {
    clearTimeout(timer);
    if (ui.contains(document.activeElement)) stage.focus({ preventScroll: true });
    ui.hidden = true;
  }

  function reveal() {
    if (!active || api.locked()) return;
    const v = api.current();
    $("cinemaCredit").textContent = v ? t("credit") + " @" + v.author_handle : "";
    ui.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(hideUi, 3000);
  }

  async function enter(trigger) {
    if (active || api.locked() || !api.current()) return;
    savedScroll = api.isFullscreen() ? api.savedScroll() : window.scrollY;
    returnFocus = trigger || $("cinemaBigBtn");
    active = true;
    native = !!api.fsElement();
    document.body.classList.add("cinema-mode", "app-fullscreen");
    document.body.classList.remove("fs-idle");
    setChromeHidden(true);
    for (const id of ["cinemaBigBtn", "cinemaBtn"]) $(id).setAttribute("aria-pressed", "true");
    window.scrollTo(0, 0);
    // Do not refocus later in a way that reloads or moves the X iframe.
    stage.focus({ preventScroll: true });
    layout();
    reveal();
    try { navigator.vibrate?.(10); } catch {}

    if (!api.fsElement()) {
      requesting = true;
      try {
        await api.requestFullscreen();
        if (!active && api.fsElement()) await api.exitFullscreen();
      } catch { /* Keep the immersive view if native fullscreen is unavailable (e.g. iPhone). */ }
      requesting = false;
    }
    if (active) {
      if (api.fsElement()) native = true;
      api.scheduleFit();
    }
  }

  async function exit(system = false) {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    ui.hidden = true;
    clearCrop();
    box.style.visibility = "";
    setChromeHidden(false);
    document.body.classList.remove("cinema-mode", "app-fullscreen", "fs-idle");
    for (const id of ["cinemaBigBtn", "cinemaBtn"]) $(id).setAttribute("aria-pressed", "false");
    api.markExited();
    if (!system && api.fsElement()) await api.exitFullscreen();
    window.scrollTo(0, savedScroll);
    api.scheduleFit();
    const target = returnFocus?.isConnected ? returnFocus : $("cinemaBigBtn");
    if (!api.locked()) target.focus({ preventScroll: true });
  }

  function fullscreenChanged() {
    if (!active) return false;
    const el = api.fsElement();
    if (el) {
      native = true;
      if (el === document.documentElement) api.scheduleFit();
      return true;
    }
    if (native && !requesting) {
      exit(true);
      return false;
    }
    return true;
  }

  function dismissHint() {
    clearTimeout(hintTimer);
    if (hint.contains(document.activeElement)) stage.focus({ preventScroll: true });
    hint.hidden = true;
  }

  function positionHint() {
    hintFrame = 0;
    if (hint.hidden) return;
    const iframe = box.querySelector("iframe");
    const v = api.current();
    if (!iframe || !v || api.locked()) { dismissHint(); return; }
    const m = mediaBox(iframe.offsetWidth, iframe.offsetHeight, v);
    if (!m) { dismissHint(); return; }
    const r = iframe.getBoundingClientRect();
    const s = stage.getBoundingClientRect();
    const scale = r.width / iframe.offsetWidth;
    // X's fullscreen icon is near the bottom-right corner of the media.
    const tx = r.left - s.left - stage.clientLeft + (m.x + m.w - 22) * scale;
    const ty = r.top - s.top - stage.clientTop + (m.y + m.h - 22) * scale;
    const hw = hint.offsetWidth;
    const hh = hint.offsetHeight;
    const left = Math.max(8, Math.min(stage.clientWidth - hw - 8, tx - hw + 36));
    const top = Math.max(8, Math.min(stage.clientHeight - hh - 8, ty - hh - 12));
    hint.style.left = left + "px";
    hint.style.top = top + "px";
    const arrow = $("xHintArrow");
    arrow.style.left = Math.max(8, Math.min(hw - 44, tx - left - 18)) + "px";
  }

  function update() {
    const big = $("cinemaBigBtn");
    const disabled = !api.current() || api.locked();
    big.disabled = disabled;
    $("cinemaBtn").disabled = disabled;
    if (active) layout();

    // Place the entry button over the lower footer of the post,
    // away from X's central Play button and its fullscreen icon.
    const iframe = box.querySelector("iframe");
    if (!active && iframe && api.current()) {
      const m = mediaBox(iframe.offsetWidth, iframe.offsetHeight, api.current());
      if (m) {
        const r = iframe.getBoundingClientRect();
        const s = stage.getBoundingClientRect();
        const scale = r.width / iframe.offsetWidth;
        const below = r.top - s.top - stage.clientTop + (m.y + m.h) * scale;
        const bh = big.offsetHeight;
        const top = Math.max(8, Math.min(stage.clientHeight - bh - 8, below + 10));
        big.style.top = top + "px";
        const left = r.left - s.left - stage.clientLeft + 12;
        big.style.left = Math.max(8, Math.min(stage.clientWidth - big.offsetWidth - 8, left)) + "px";
      }
    }

    if (!hintSeen && iframe && api.current() && !api.locked() && $("stageMsg").hidden && iframe.offsetHeight > 100) {
      hintSeen = true;
      writeStore(HINT_KEY, true);
      hint.hidden = false;
      hintTimer = setTimeout(dismissHint, 12000);
    }
    if (!hint.hidden && !hintFrame) hintFrame = requestAnimationFrame(positionHint);
  }

  function beforeRender() {
    if (active) {
      // Hide the previous crop while the next official embed loads.
      box.style.visibility = "";
      resetBox();
    }
    if (!hint.hidden) dismissHint();
  }

  function key(e) {
    if (!active || api.locked() || document.querySelector("dialog[open]")) return false;
    const k = e.key;
    if (k === "ArrowLeft" || k === "MediaTrackPrevious" || k === "PageUp") {
      e.preventDefault();
      api.step(-1);
      reveal();
      return true;
    }
    if (k === "ArrowRight" || k === "MediaTrackNext" || k === "PageDown") {
      e.preventDefault();
      api.step(1);
      reveal();
      return true;
    }
    if (k === "ArrowUp" || k === "ArrowDown") {
      e.preventDefault();
      const wasHidden = ui.hidden;
      reveal();
      document.body.classList.add("key-nav");
      const buttons = [...ui.querySelectorAll("button")];
      if (wasHidden || !buttons.includes(document.activeElement)) $("cinemaExit").focus({ preventScroll: true });
      else {
        const i = buttons.indexOf(document.activeElement);
        buttons[(i + (k === "ArrowDown" ? 1 : buttons.length - 1)) % buttons.length].focus({ preventScroll: true });
      }
      return true;
    }
    if (k === "Enter" || k === " ") {
      if (k === "Enter" && ui.hidden) {
        e.preventDefault();
        reveal();
        $("cinemaExit").focus({ preventScroll: true });
        return true;
      }
    }
    return false;
  }

  function start() {
    for (const id of ["cinemaBigBtn", "cinemaBtn"]) {
      const b = $(id);
      b.setAttribute("aria-label", t("cinema"));
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", () => enter(b));
    }
    $("cinemaExit").setAttribute("aria-label", t("cinemaExitLabel"));
    $("cinemaExit").addEventListener("click", () => exit());
    $("cinemaPrev").setAttribute("aria-label", t("prev"));
    $("cinemaNext").setAttribute("aria-label", t("next"));
    $("cinemaPrev").addEventListener("click", () => { api.step(-1); reveal(); });
    $("cinemaNext").addEventListener("click", () => { api.step(1); reveal(); });
    $("xHintClose").setAttribute("aria-label", t("close"));
    $("xHintClose").addEventListener("click", dismissHint);

    document.addEventListener("pointerdown", (e) => {
      if (!active || api.locked()) return;
      reveal();
    }, { capture: true, passive: true });
    window.addEventListener("blur", () => {
      setTimeout(() => {
        if (document.activeElement?.tagName === "IFRAME") {
          if (active) {
            reveal();
            // Return focus to the outer page so subsequent taps inside X
            // also reveal the exit button. Leave X's own fullscreen alone.
            const fs = api.fsElement();
            if (!fs || fs === document.documentElement) {
              stage.focus({ preventScroll: true });
              window.focus();
            }
          }
          else if (!hint.hidden) {
            clearTimeout(hintTimer);
            hintTimer = setTimeout(dismissHint, 8000);
          }
        }
      }, 0);
    });
    window.addEventListener("message", (e) => {
      if (!/^https:\/\/(platform\.twitter\.com|platform\.x\.com|www\.twitter\.com|x\.com)$/.test(e.origin)) return;
      const iframe = box.querySelector("iframe");
      if (!iframe || e.source !== iframe.contentWindow) return;
      let d = e.data;
      try { if (typeof d === "string") d = JSON.parse(d); } catch { return; }
      const method = d?.["twttr.embed"]?.method;
      if (method === "twttr.private.resize" || method === "twttr.private.rendered") {
          api.scheduleFit();
      }
      if (active && (method === "twttr.video.play" || method === "twttr.video.pause")) reveal();
    });

    document.addEventListener("pointermove", (e) => {
      if (active && e.pointerType === "mouse") reveal();
    }, { capture: true, passive: true });

    // The dark margins around the video also accept vertical swipes.
    let startX = 0, startY = 0, tracking = false;
    stage.addEventListener("pointerdown", (e) => {
      if (!active || (e.target !== stage && e.target !== box)) return;
      tracking = true;
      startX = e.clientX;
      startY = e.clientY;
      try { stage.setPointerCapture?.(e.pointerId); } catch { /* pointer already released */ }
    });
    stage.addEventListener("pointerup", (e) => {
      if (!tracking) return;
      tracking = false;
      const dx = e.clientX - startX, dy = e.clientY - startY;
      if (active && Math.abs(dy) >= 56 && Math.abs(dy) > Math.abs(dx)) api.step(dy < 0 ? 1 : -1);
    });
    stage.addEventListener("pointercancel", () => { tracking = false; });
    window.addEventListener("scroll", () => {
      if (!active && !hint.hidden) positionHint();
    }, { passive: true });
  }

  return {
    start, enter, exit, layout, update, reveal, key, beforeRender, fullscreenChanged,
    isActive: () => active,
    savedScroll: () => savedScroll
  };
}
