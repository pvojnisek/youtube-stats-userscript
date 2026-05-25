# YouTube Like/View Stats

Parent: [../README.md](../README.md)

A Tampermonkey userscript that adds a floating overlay to YouTube watch pages, showing the like/view ratio as a percentage with a sentiment badge (Poor / Average / Good / Excellent).

## Why this exists

YouTube hides the dislike count and does not display the like/view ratio. This ratio is a strong sentiment signal — a video with 1M views and 100 likes (0.01%) is probably bad; 2-3%+ is generally considered good. Browser extensions exist for this (YouTube Likes Ratio, View-Like Ratio for YouTube) but a userscript is auditable, has zero permissions beyond YouTube, and is easy to modify.

## Install

### Prerequisites

A userscript manager extension:

- Firefox: [Greasemonkey](https://addons.mozilla.org/en-US/firefox/addon/greasemonkey/) or [Tampermonkey](https://addons.mozilla.org/en-US/firefox/addon/tampermonkey/)
- Chrome / Brave / Edge: [Tampermonkey](https://chrome.google.com/webstore/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo)

### One-click install

1. Click: **[Install YouTube Like/View Stats](../../raw/main/youtube-stats.user.js)**
2. When Tampermonkey prompts, click "Install"
3. Open any YouTube video — a colored percentage appears just left of the Like button. Hover for raw counts.

### Manual install

If the one-click link doesn't work: open Tampermonkey dashboard → Create new script → paste the contents of `youtube-stats.user.js` → Save.

## What you see

- Inline next to the Like button: a colored percentage, e.g. `4.68%`
- Color = sentiment: red (Poor `<0.5%`), yellow (Average `<1.5%`), green (Good `<3.0%`), bright green (Excellent `>=3.0%`)
- Hover tooltip: `2.3K / 49.7K (likes / views) · Excellent`
- If the like-button container can't be found within 4 seconds, falls back to a floating box in the top-LEFT corner
- On non-watch pages (homepage, channel) the display shows `—`

## How it works

Two data sources, both reading the same YouTube `playerResponse` JSON shape:

| When | Source | Path |
|------|--------|------|
| Initial page load | `window.ytInitialPlayerResponse` | global var set by YouTube on page render |
| SPA navigation (clicking another video) | `event.detail.response.playerResponse` | from the `yt-navigate-finish` window event |

Extracted fields (same path in both sources):

```
playerResponse.videoDetails.videoId                              // string, 11 chars
playerResponse.videoDetails.viewCount                            // string, parsed to int
playerResponse.microformat.playerMicroformatRenderer.likeCount   // string, parsed to int
```

Sentiment thresholds:

| Ratio | Label | Color |
|-------|-------|-------|
| `< 0.5%` | Poor | red `#e74c3c` |
| `< 1.5%` | Average | yellow `#f1c40f` |
| `< 3.0%` | Good | green `#27ae60` |
| `>= 3.0%` | Excellent | bright green `#2ecc71` |

## What was rejected and why

These options were investigated and dropped in favor of the simpler design above:

- **`window.fetch` monkey-patch for `/youtubei/v1/player`**: YouTube no longer hits `/player` on SPA navigation (likely because of their own bot-detection on that endpoint, see [LuanRT/YouTube.js #1119](https://github.com/LuanRT/YouTube.js/issues/1119)). The new endpoint is `/get_watch` which returns a `[0, 1]` array wrapper, not a flat object. The `yt-navigate-finish` event gives us the already-parsed `playerResponse` for free.
- **`@run-at document-start` + fetch hook**: not needed. The script only needs to read `window.ytInitialPlayerResponse` (set before document-end) and attach an event listener. No race condition.
- **`unsafeWindow` / Greasemonkey compat**: not needed on Brave/Chromium with `@grant none` — direct `window.fetch` reassignment works (but we're not even using a fetch hook).
- **`ytInitialPlayerResponse` polling**: the variable does NOT update on SPA navigation. It stays stuck on the first video loaded. Confirmed empirically with `probe.js`.

## Troubleshooting (for humans and future LLM agents)

**Step 1: Re-verify the YouTube API shape with `probe.js`**

The companion `probe.js` file in this directory is a DevTools-pasteable probe that dumps the current YouTube structure. It uses a recursive `findPaths()` to locate `viewCount` / `likeCount` / `videoId` anywhere in the response — even if YouTube renames or re-nests them.

```bash
scripts/clip.sh personal/hobby/youtube-stats-userscript/probe.js
```

Then in Brave: open a YouTube video → F12 → Console → paste → Enter → click another video. The output tells you exactly which JSON paths still exist.

**Step 2: Diagnose based on probe output**

| Symptom in probe output | What it means | Fix |
|-------------------------|---------------|-----|
| `EXPECTED videoDetails.viewCount: undefined` on initial load | YouTube renamed `videoDetails` or `viewCount` | Look at the `viewCount paths` array — pick the new canonical path |
| `EXPECTED microformat...likeCount: undefined` everywhere | YouTube moved likeCount out of microformat | Same — check `likeCount paths` |
| `yt-navigate-finish` event no longer fires | YouTube changed their SPA event name | Try `yt-page-data-updated`, `yt-page-data-fetched`, or check [YouTube SPF events](http://youtube.github.io/spfjs/documentation/events/) |
| `event.detail.response.playerResponse` is undefined | YouTube changed the event payload shape | Run probe → `dumpFindings(ev.detail, 'event.detail')` to find the new location |
| Bot detection ("Sign in to confirm you're not a bot") in `/player` fetch | YouTube tightened bot detection | Irrelevant for us — we don't use `/player` fetch |

**Step 3: Update the script**

Only `extract()` (line ~28 in `youtube-stats.user.js`) holds the JSON paths. Change them based on probe findings, save, reload YouTube. If the navigation event name changed, update the `addEventListener` call at the bottom.

**Step 4: Update this README**

Document the new paths so the next agent knows what changed.

## Verified scenarios (2026-05-25)

Tested on Brave/Chromium with Tampermonkey on:

| Video type | viewCount | likeCount | Notes |
|------------|-----------|-----------|-------|
| Normal recent video | ✅ | ✅ | Standard case |
| Live stream (active) | ✅ | ✅ | `isLiveContent: true`, both counts present |
| Magyar tartalom | ✅ | ✅ | No locale issues — raw integer string from API |
| SPA navigation to another video | ✅ | ✅ | Via `yt-navigate-finish` event |
| Homepage navigation | n/a | n/a | `pageType !== 'watch'` → "—" display |
| Inline placement next to like button | ✅ | — | Selector `segmented-like-dislike-button-view-model` worked first try |

Edge cases handled defensively (overlay shows `—` with explanatory tooltip):

- Like count hidden by uploader → `likeCount` field missing → tooltip says "likes hidden"
- 0 views (impossible in practice but defensively handled)
- Missing `playerResponse` on non-watch pages
- Like button container not found within 4 seconds → top-LEFT floating fallback

## Future LLM agent notes

If you're an LLM asked to fix or extend this script:

1. **Do not reinvent verification.** Run `probe.js` first. It uses recursive path-finding so it tells you the truth about the current YouTube shape, not what the docs claim.
2. **Do not add a `/player` fetch hook back.** YouTube doesn't use that endpoint on SPA navigation anymore (confirmed 2026-05-25).
3. **Do not add `@run-at document-start`.** It's not needed and creates race condition concerns.
4. **Do not use `element.innerHTML = ...` or `document.write`.** YouTube enforces a Trusted Types CSP that silently rejects HTML string assignment. The script crashes without a console error if you do. Always build DOM with `createElement` + `textContent` + `appendChild` (see the `el()` helper at the top of the script). Inline `style.background = color` etc. is fine — only HTML strings are blocked.
5. **Less code is better.** This is intentionally a single ~220-line file. Resist the urge to split into modules, add build steps, or add npm dependencies. If you're tempted to add tests, the probe IS the test — it verifies live behavior, which is what matters.
6. **JSON paths are the only fragile part.** Document any changes prominently in this README's "Verified scenarios" table with the date.

## Files

- `youtube-stats.user.js` — the userscript (the deliverable)
- `probe.js` — DevTools console probe for re-verifying YouTube's JSON structure
- `README.md` — this file

## Debug mode (self-healing sliding window)

DEBUG defaults to `false` and is computed from a **sliding window of the last 10 render outcomes** packed into a single 10-bit integer stored in `localStorage` under `yt-stats-state`.

- `1` = success (inline placement next to like button + valid data extracted)
- `0` = failure (boot exception, navigation exception, or like-button selector failed for 4 seconds)
- Each new outcome is shifted into the LSB; oldest bit shifts off the MSB (mask `0x3FF`)
- Clean state = `bits === MASK === 1023` (all 1s) → DEBUG OFF
- **DEBUG is ON if `bits !== MASK`** (i.e. ANY 0 is still in the window)
- After 10 consecutive successes the failure slides out → DEBUG auto-disables

This means transient hiccups (network glitch, momentary DOM lag) **self-heal** after a few normal videos. A persistent bug (e.g. YouTube renamed a selector) keeps producing zeros so DEBUG stays ON, preserving diagnostic data for the next session.

You'll see the history in console messages (rendered as bit-array, oldest left → newest right):
```
[YT-Stats] ⚠️ failure: like button not found within 4s — YouTube DOM may have changed
[YT-Stats] history: [1,1,1,1,1,1,1,1,1,0] — auto-debug ON until 10 consecutive successes
...
[YT-Stats] ✅ auto-debug DISABLED — last 10 renders all OK
```

Inspect state any time:
```javascript
JSON.parse(localStorage.getItem('yt-stats-state'))
// → { bits: 1022 }   // 0b1111111110 → "[1,1,1,1,1,1,1,1,1,0]" (one recent failure)
// → { bits: 1023 }   // 0b1111111111 → "[1,1,1,1,1,1,1,1,1,1]" (clean)
```

Pretty-print from console:
```javascript
JSON.parse(localStorage.getItem('yt-stats-state')).bits.toString(2).padStart(10, '0')
```

Manual reset (forces clean state):
```javascript
localStorage.removeItem('yt-stats-state')
```
then reload.

Force-trigger debug for testing (one recent failure):
```javascript
localStorage.setItem('yt-stats-state', JSON.stringify({bits: 1022}))
```
then reload.

Last Updated: 2026-05-25
