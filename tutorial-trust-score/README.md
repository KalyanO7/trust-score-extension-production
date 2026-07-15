# Tutorial Trust Score

This folder contains a minimal MVP for a Chrome extension plus a Cloudflare Worker.

## What it does
- The popup reads the active YouTube video URL.
- It extracts the video ID and sends it to a worker endpoint.
- The worker returns a simple trust score based on comment evidence.

## Setup
1. Deploy the worker from the worker folder with Wrangler.
2. From the worker folder, copy `./worker/.env.example` to `./worker/.env` and set your worker secrets.
3. Update the worker URL in extension/popup.js or enter it in the popup.
4. Load the extension in Chrome via chrome://extensions -> Load unpacked.

## Worker deployment
```bash
cd worker
wrangler login
wrangler deploy
```

## Notes
- The worker uses a simple heuristic by default and can optionally call Anthropic if you provide an API key.
- A KV namespace binding named TRUST_SCORE_CACHE is expected in wrangler.toml.
