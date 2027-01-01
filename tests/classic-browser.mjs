// Regression tests for the classic layout open that layout explicitly.
// The default phone feed is covered by feed130.mjs and fixes130.mjs.
import { chromium as base } from '/workspace/pilier-work/node_modules/playwright-core/index.mjs';

function preset() {
  // Supply a default without creating a localStorage entry: an entry would
  // make a first visit look like a returning visitor to the parental controls.
  if (window !== window.top) return;
  const get = Storage.prototype.getItem;
  const set = Storage.prototype.setItem;
  const remove = Storage.prototype.removeItem;
  const clear = Storage.prototype.clear;
  let value = JSON.stringify('classic');
  Storage.prototype.getItem = function (key) {
    if (this === window.localStorage && String(key) === 'tv-ia-view') {
      const stored = get.call(this, key);
      return stored === null ? value : stored;
    }
    return get.call(this, key);
  };
  Storage.prototype.setItem = function (key, v) {
    if (this === window.localStorage && String(key) === 'tv-ia-view') {
      value = String(v);
      return;
    }
    return set.call(this, key, v);
  };
  Storage.prototype.removeItem = function (key) {
    if (this === window.localStorage && String(key) === 'tv-ia-view') {
      value = null;
      return remove.call(this, key);
    }
    return remove.call(this, key);
  };
  Storage.prototype.clear = function () {
    if (this === window.localStorage) value = null;
    return clear.call(this);
  };
}

export const chromium = new Proxy(base, {
  get(target, key) {
    if (key !== 'launch') {
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    }
    return async (...args) => {
      const browser = await target.launch(...args);
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (...opts) => {
        const ctx = await newContext(...opts);
        await ctx.addInitScript(preset);
        return ctx;
      };
      browser.newPage = async (...opts) => {
        const ctx = await browser.newContext(...opts);
        return ctx.newPage();
      };
      return browser;
    };
  }
});
