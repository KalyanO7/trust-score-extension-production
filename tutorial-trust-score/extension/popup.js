const DEFAULT_WORKER_URL = 'https://trust-score-worker.tutorial-trust-score.workers.dev/analyze';
const GUARD_TOKEN = 'trust-score-guard-v1';
const GUARD_HEADER = 'x-trust-score-token';
const POSTHOG_PROJECT_TOKEN = 'phc_Byk4KS7RvDL8NV4QBWG6NvC2n3cT2ms2PDDV5QFmL3Wh';
const STORAGE_KEYS = {
  workerUrl: 'trustScoreWorkerUrl',
  cache: 'trustScoreCache'
};

document.addEventListener('DOMContentLoaded', init);

async function init() {
  const statusEl = document.getElementById('status');
  const scoreValueEl = document.getElementById('score-value');
  const scoreLabelEl = document.getElementById('score-label');
  const scoreTagEl = document.getElementById('score-tag');
  const messageEl = document.getElementById('message');

  await trackPopupOpened();

  const stored = await chrome.storage.local.get([STORAGE_KEYS.workerUrl, STORAGE_KEYS.cache]);
  const workerUrl = stored[STORAGE_KEYS.workerUrl] || DEFAULT_WORKER_URL;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabUrl = tab?.url || '';

  if (!tabUrl || !tabUrl.includes('youtube.com')) {
    statusEl.textContent = 'Open a YouTube video and try again.';
    renderFallback('Open a YouTube video to see its trust score.', scoreValueEl, scoreLabelEl, scoreTagEl, messageEl);
    return;
  }

  const videoId = extractVideoId(tabUrl);
  if (!videoId) {
    statusEl.textContent = 'Could not read the video ID from this page.';
    renderFallback('Unable to read this video from the page URL.', scoreValueEl, scoreLabelEl, scoreTagEl, messageEl);
    return;
  }

  const cache = stored[STORAGE_KEYS.cache] || {};
  const cached = cache[videoId];
  if (cached) {
    renderResult(cached, scoreValueEl, scoreLabelEl, scoreTagEl, messageEl);
    statusEl.textContent = 'Showing the latest score for this video.';
    return;
  }

  statusEl.textContent = 'Analyzing this video…';
  try {
    const response = await fetch(workerUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [GUARD_HEADER]: GUARD_TOKEN
      },
      body: JSON.stringify({ videoId, url: tabUrl, bypassCache: true })
    });

    if (!response.ok) {
      throw new Error(`Worker returned ${response.status}`);
    }

    const result = await response.json();
    cache[videoId] = result;
    await chrome.storage.local.set({ [STORAGE_KEYS.cache]: cache });
    renderResult(result, scoreValueEl, scoreLabelEl, scoreTagEl, messageEl);
    statusEl.textContent = 'Score ready.';
  } catch (error) {
    statusEl.textContent = 'Unable to reach the worker.';
    renderFallback('The score could not be loaded right now.', scoreValueEl, scoreLabelEl, scoreTagEl, messageEl);
  }
}

async function trackPopupOpened() {
  if (!POSTHOG_PROJECT_TOKEN || POSTHOG_PROJECT_TOKEN.includes('replace')) {
    return;
  }

  try {
    const payload = {
      api_key: POSTHOG_PROJECT_TOKEN,
      event: 'popup_opened',
      properties: {},
      timestamp: new Date().toISOString(),
      distinct_id: 'anonymous'
    };

    await fetch('https://us.i.posthog.com/capture/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  } catch (error) {
    // Fail silently so the extension stays usable even if analytics is unavailable.
  }
}

function extractVideoId(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('youtube.com')) {
      if (parsed.pathname === '/watch') {
        return parsed.searchParams.get('v');
      }
      if (parsed.pathname.startsWith('/shorts/')) {
        return parsed.pathname.split('/')[2];
      }
    }

    if (parsed.hostname === 'youtu.be') {
      return parsed.pathname.replace('/', '');
    }
  } catch (error) {
    return null;
  }

  return null;
}

function renderResult(result, scoreValueEl, scoreLabelEl, scoreTagEl, messageEl) {
  const score = Math.max(0, Math.min(100, Math.round((result.trustScore || 0) + 50)));
  const labelText = result.label === 'redirect_to_promo' ? 'Promo-heavy' : result.label === 'value_delivered' ? 'Value-driven' : 'Mixed';
  const tagText = result.label === 'redirect_to_promo' ? 'Needs caution' : result.label === 'value_delivered' ? 'Looks useful' : 'Mixed signal';
  const card = document.querySelector('.card');
  const scoreBox = document.querySelector('.score-box');

  scoreValueEl.textContent = score;
  scoreLabelEl.textContent = '/ 100 trust score';
  scoreTagEl.textContent = tagText;
  scoreTagEl.classList.remove('hidden');
  messageEl.textContent = result.reason || 'This score is based on the current comment signal for this video.';

  if (score >= 70) {
    card.className = 'card safe';
    scoreBox.className = 'score-box safe';
  } else if (score >= 45) {
    card.className = 'card warning';
    scoreBox.className = 'score-box warning';
  } else {
    card.className = 'card danger';
    scoreBox.className = 'score-box danger';
  }
}

function renderFallback(message, scoreValueEl, scoreLabelEl, scoreTagEl, messageEl) {
  const card = document.querySelector('.card');
  const scoreBox = document.querySelector('.score-box');
  scoreValueEl.textContent = '--';
  scoreLabelEl.textContent = '/ 100 trust score';
  scoreTagEl.textContent = '';
  scoreTagEl.classList.add('hidden');
  messageEl.textContent = message;
  card.className = 'card warning';
  scoreBox.className = 'score-box warning';
}
