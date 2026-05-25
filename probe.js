// YouTube Stats Probe v3 - mely forrasban van a friss viewCount/likeCount SPA nav utan?
// Felfedezesek a v2-bol:
//   - Endpoint /youtubei/v1/get_watch (nem /player)
//   - window.ytInitialPlayerResponse NEM frissul
//   - yt-navigate-finish event.detail-ben van 'response' field
// Most: kibanyaszuk a viewCount+likeCount path-jat mindket forrasban

(function probeV3() {
  const tag = '[YT-Stats Probe v3]';

  if (window.__ytStatsProbeFetch) {
    window.fetch = window.__ytStatsProbeFetch;
    delete window.__ytStatsProbeFetch;
    console.log(`${tag} Cleaned previous fetch hook.`);
  }

  // Mely path-okon talalhato meg a viewCount es likeCount? Recursive search.
  function findPaths(obj, target, path = '$', depth = 0, results = [], maxDepth = 8) {
    if (depth > maxDepth || obj === null || typeof obj !== 'object') return results;
    for (const key of Object.keys(obj)) {
      const newPath = `${path}.${key}`;
      const val = obj[key];
      // Match by key name
      if (key.toLowerCase().includes(target.toLowerCase())) {
        results.push({ path: newPath, value: typeof val === 'object' ? `[${Array.isArray(val) ? 'array' : 'object'}]` : val });
      }
      if (typeof val === 'object' && val !== null) {
        findPaths(val, target, newPath, depth + 1, results, maxDepth);
      }
    }
    return results;
  }

  function dumpFindings(data, source) {
    console.group(`${tag} 🔍 Findings in ${source}`);
    console.log('Top-level keys:', Object.keys(data || {}));

    const viewPaths = findPaths(data, 'viewCount').slice(0, 15);
    const likePaths = findPaths(data, 'likeCount').slice(0, 15);
    const videoIdPaths = findPaths(data, 'videoId').slice(0, 5);

    console.log('viewCount paths:', viewPaths);
    console.log('likeCount paths:', likePaths);
    console.log('videoId paths:', videoIdPaths);

    // Try the EXPECTED paths
    const vd = data?.videoDetails || data?.playerResponse?.videoDetails;
    const mf = data?.microformat?.playerMicroformatRenderer || data?.playerResponse?.microformat?.playerMicroformatRenderer;
    console.log('EXPECTED videoDetails.viewCount:', vd?.viewCount);
    console.log('EXPECTED microformat...likeCount:', mf?.likeCount);
    console.groupEnd();
  }

  // ===== 1. yt-navigate-finish event - dig into detail.response =====
  window.addEventListener('yt-navigate-finish', (ev) => {
    console.group(`${tag} 🚀 yt-navigate-finish`);
    console.log('URL:', location.href);
    console.log('detail keys:', Object.keys(ev?.detail || {}));
    console.log('detail.pageType:', ev?.detail?.pageType);
    console.log('detail.response top keys:', Object.keys(ev?.detail?.response || {}));
    if (ev?.detail?.response) {
      dumpFindings(ev.detail.response, 'event.detail.response');
    }
    console.groupEnd();
  });

  // ===== 2. Fetch hook =====
  const origFetch = window.fetch;
  window.__ytStatsProbeFetch = origFetch;
  window.fetch = async function(...args) {
    const url = typeof args[0] === 'string' ? args[0] : args[0]?.url;
    const isInnertube = url && url.includes('/youtubei/v1/');
    const response = await origFetch.apply(this, args);
    if (isInnertube && (url.includes('/player') || url.includes('/get_watch') || url.includes('/next'))) {
      response.clone().json().then(data => {
        console.group(`${tag} 🌐 FETCH ${url.split('?')[0].split('/').pop()}`);
        dumpFindings(data, 'fetch response');
        console.groupEnd();
      }).catch(e => console.error(`${tag} parse error:`, e));
    }
    return response;
  };

  // ===== 3. Initial =====
  console.group(`${tag} INITIAL`);
  console.log('URL:', location.href);
  dumpFindings(window.ytInitialPlayerResponse, 'window.ytInitialPlayerResponse');
  console.groupEnd();

  console.log(`${tag} ✅ Hooks installed. Click another video.`);
})();
