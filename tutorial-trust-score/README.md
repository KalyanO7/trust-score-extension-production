# Tutorial Trust Score

A small MVP for a Chrome extension that gives a quick trust signal for YouTube tutorial videos.

## What it does
- Detects the current YouTube video from the active tab.
- Sends the video ID to a Cloudflare Worker.
- The worker checks YouTube comments and returns a simple trust score.

## Why it helps
- Saves time by giving a quick signal instead of reading many comments.
- Helps spot videos that are more likely to be promo-heavy or value-driven.
- Useful for people who want a fast check before watching or buying a course.

## What is included
- `extension/` — Chrome extension popup and UI.
- `worker/` — Cloudflare Worker logic for comment analysis.
- `worker/.env.example` — example env file for local worker secrets.

## Setup
1. Deploy the worker from the `worker` folder with Wrangler.
2. Copy `worker/.env.example` to `worker/.env` and set your secrets.
3. Update the worker URL in `extension/popup.js` if needed.
4. Load the extension in Chrome via `chrome://extensions` → Load unpacked.

## Deploy worker
```bash
cd tutorial-trust-score/worker
wrangler login
wrangler deploy
```

## Notes
- This is a simple MVP, not a finished product.
- The score is based on a basic comment heuristic.
- If you add a YouTube API key, the worker can fetch real comments.
- `TRUST_SCORE_CACHE` KV binding is expected in `worker/wrangler.toml`.
