// ==UserScript==
// @name         YouTube Like/View Stats
// @namespace    https://github.com/pvojnisek
// @version      1.4.3
// @description  Inline like/view ratio + colored sentiment next to YouTube like button (top-left fallback)
// @author       Peter Vojnisek
// @match        *://www.youtube.com/*
// @grant        none
// @run-at       document-end
// @noframes
// ==/UserScript==

// IMPORTANT for future LLM agents: YouTube enforces a Trusted Types CSP that
// blocks `element.innerHTML = '<html string>'`. ALWAYS use DOM methods
// (createElement, textContent, appendChild). Do not reintroduce innerHTML.

(function () {
  'use strict';

  const OVERLAY_ID    = 'yt-stats-overlay';
  const STATE_KEY     = 'yt-stats-state';
  const WINDOW_SIZE   = 10;
  const MASK          = (1 << WINDOW_SIZE) - 1; // 0x3FF = 1023, 10 bits set

  // First hit wins. Add new selectors here if YouTube changes its DOM.
  const LIKE_SELECTORS = [
    'segmented-like-dislike-button-view-model',
    'ytd-segmented-like-dislike-button-renderer',
    'like-button-view-model',
  ];

  // Red / yellow / green sentiment buckets (Peter's request).
  const SENTIMENTS = [
    { max: 0.5,      label: 'Poor',      color: '#e74c3c' },
    { max: 1.5,      label: 'Average',   color: '#f1c40f' },
    { max: 3.0,      label: 'Good',      color: '#27ae60' },
    { max: Infinity, label: 'Excellent', color: '#2ecc71' },
  ];

  // ===== Self-healing debug state =====
  // Sliding window of last N render outcomes packed into a single integer.
  // Each bit = one outcome (1 = ok, 0 = fail). LSB = newest, MSB = oldest in window.
  // DEBUG is ON if any bit is 0 (i.e. bits !== MASK). Clean state = MASK (all 1s).
  // Manual reset: localStorage.removeItem('yt-stats-state').
  let state = { bits: MASK };
  try {
    const raw = JSON.parse(localStorage.getItem(STATE_KEY));
    if (raw && typeof raw.bits === 'number') state = raw;
  } catch (_) {}

  const isDebug = () => state.bits !== MASK;
  // Render bits as the familiar "[1,1,0,...,1]" format (oldest left, newest right).
  const histStr = () => '[' + state.bits.toString(2).padStart(WINDOW_SIZE, '0').split('').join(',') + ']';

  function record(outcome, reason) {
    const wasDebug = isDebug();
    state.bits = ((state.bits << 1) | outcome) & MASK;
    try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch (_) {}

    if (outcome === 0) {
      console.warn(`[YT-Stats] ⚠️ failure: ${reason}`);
      console.warn(`[YT-Stats] history: ${histStr()} — auto-debug ON until ${WINDOW_SIZE} consecutive successes`);
    } else if (wasDebug) {
      // Show recovery progress while debug is on.
      console.log(`[YT-Stats] ✓ ok — history: ${histStr()}`);
      if (!isDebug()) console.info(`[YT-Stats] ✅ auto-debug DISABLED — last ${WINDOW_SIZE} renders all OK`);
    }
  }
  const recordOk   = () => record(1);
  const recordFail = (reason) => record(0, reason);

  // ===== Pure helpers =====
  const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
  const fmt = (n) => compact.format(n);
  const sentimentFor = (ratio) => SENTIMENTS.find(s => ratio < s.max);

  function extract(pr) {
    const videoId = pr?.videoDetails?.videoId;
    const views   = parseInt(pr?.videoDetails?.viewCount, 10);
    const likes   = parseInt(pr?.microformat?.playerMicroformatRenderer?.likeCount, 10);
    if (!videoId || isNaN(views) || views === 0) return null;
    return { videoId, views, likes: isNaN(likes) ? null : likes };
  }

  // ===== Overlay (lazy single-init: styles + element together) =====
  let overlayEl = null;

  function ensureOverlay() {
    if (overlayEl) return overlayEl;
    const style = document.createElement('style');
    style.textContent = `
      #${OVERLAY_ID} {
        font-family: Roboto, Arial, sans-serif; font-size: 14px; font-weight: 700;
        cursor: help; user-select: none; white-space: nowrap;
      }
      #${OVERLAY_ID}.mode-fallback {
        position: fixed !important; top: 80px !important; left: 16px !important;
        z-index: 2147483647 !important;
        padding: 6px 12px;
        background: rgba(15,15,15,0.9); color: #fff;
        border: 1px solid rgba(255,255,255,0.2); border-radius: 8px;
        backdrop-filter: blur(6px);
      }
      #${OVERLAY_ID}.mode-inline {
        display: inline-flex; align-items: center;
        margin: 0 8px; padding: 0 14px; height: 36px;
        background: rgba(255,255,255,0.1); border-radius: 18px;
      }
    `;
    document.head.appendChild(style);
    overlayEl = document.createElement('div');
    overlayEl.id = OVERLAY_ID;
    overlayEl.classList.add('mode-fallback');
    overlayEl.textContent = '—';
    document.body.appendChild(overlayEl);
    return overlayEl;
  }

  // ===== Positioning =====
  function findLikeElement() {
    for (const sel of LIKE_SELECTORS) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null && el.parentElement) return el;
    }
    return null;
  }

  function setInlineMode(likeEl) {
    const o = ensureOverlay();
    const parent = likeEl.parentElement;
    if (o.parentElement !== parent || o.nextElementSibling !== likeEl) {
      parent.insertBefore(o, likeEl);
      o.classList.remove('mode-fallback');
      o.classList.add('mode-inline');
      if (isDebug()) console.log('[YT-Stats] positioned inline LEFT of like button');
    }
    recordOk();
  }

  function setFallbackMode() {
    const o = ensureOverlay();
    if (!o.classList.contains('mode-fallback') || !o.isConnected) {
      document.body.appendChild(o);
      o.classList.remove('mode-inline');
      o.classList.add('mode-fallback');
      if (isDebug()) console.log('[YT-Stats] positioned top-left (fallback)');
    }
  }

  function positionWithRetry(attempts = 0, max = 20, delay = 200) {
    const likeEl = findLikeElement();
    if (likeEl) return setInlineMode(likeEl);
    if (attempts < max) {
      setTimeout(() => positionWithRetry(attempts + 1, max, delay), delay);
    } else {
      recordFail('like button not found within 4s — YouTube DOM may have changed');
      setFallbackMode();
    }
  }

  // ===== Rendering =====
  function renderEmpty(title) {
    const o = ensureOverlay();
    o.textContent = '—';
    o.style.color = '#aaa';
    o.title = title;
  }

  function render(data) {
    if (!data) return renderEmpty('no data');
    if (data.likes === null) return renderEmpty(`– / ${fmt(data.views)} (likes hidden / views)`);
    const o = ensureOverlay();
    const ratio = (data.likes / data.views) * 100;
    const s = sentimentFor(ratio);
    o.textContent = `${ratio.toFixed(2)}%`;
    o.style.color = s.color;
    o.title = `${fmt(data.likes)} / ${fmt(data.views)} (likes / views) · ${s.label}`;
    if (isDebug()) console.log('[YT-Stats]', data.videoId, ratio.toFixed(2) + '%', s.label);
  }

  // ===== Main flow =====
  // Unified handler used by both boot and SPA navigation.
  // Only triggers positionWithRetry when data is present — avoids false-positive
  // recordFail on homepage / channel / other non-watch pages.
  function handle(pr) {
    const data = extract(pr);
    render(data);
    if (data) positionWithRetry();
    else setFallbackMode();
  }

  // Boot
  if (isDebug()) console.log(`[YT-Stats] booting v1.4.3 (debug ON, history: ${histStr()})`);
  try { handle(window.ytInitialPlayerResponse); }
  catch (e) { recordFail('boot: ' + (e?.message || e)); console.error('[YT-Stats] boot error:', e); }

  // SPA navigation: yt-navigate-finish event.
  // YouTube destroys/recreates the like-button container, so re-position every time.
  window.addEventListener('yt-navigate-finish', (ev) => {
    try {
      const pr = ev?.detail?.pageType === 'watch' ? ev?.detail?.response?.playerResponse : null;
      handle(pr);
    } catch (e) {
      recordFail('nav: ' + (e?.message || e));
      console.error('[YT-Stats] nav error:', e);
    }
  });

  // Watchdog: YouTube hydrates components AFTER yt-navigate-finish and may re-render
  // the like-button area multiple times, destroying our injected element. Listen for
  // any DOM mutation and re-attach if we got disconnected. Early-return is O(1).
  new MutationObserver(() => {
    if (!overlayEl || overlayEl.isConnected) return;
    if (location.pathname === '/watch') positionWithRetry();
    else setFallbackMode();
  }).observe(document.body, { childList: true, subtree: true });
})();
