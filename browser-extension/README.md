# PhishGuard AI – Chrome extension

Checks the pages you open (and any link you right-click) with **your own PhishGuard AI server**,
shows a coloured badge on the toolbar icon (✓ safe, ! suspicious, ✕ phishing) and a full-width warning
banner on phishing pages, including look-alike brand alerts ("imitates paypal – real site paypal.com").

## Install (developer mode)
1. Start the PhishGuard backend (`uvicorn app.main:app --reload`).
2. Chrome → `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → select this
   `browser-extension` folder (or the unzipped `phishguard-extension.zip` downloaded from Settings).
3. In the PhishGuard website: **Settings → Browser extension & API keys → Create API key**, copy it.
4. The extension settings page opens automatically (or click the icon → Settings): paste the key,
   server URL `http://127.0.0.1:8000` (or your deployed backend URL) → **Save & test connection**.

Works in Chrome, Edge and Brave (all Chromium).

## Privacy & security
* Only the **URL** is sent – never page content, cookies or form data. Auto-check can be turned off.
* Local/private addresses (localhost, 192.168.x.x, …) are never sent.
* Authentication uses a personal API key (`X-API-Key`), stored hashed on the server and revocable.
* The warning banner is built with `textContent` inside a closed Shadow DOM (no HTML injection).
* Results are cached for 10 minutes per URL to avoid repeated requests.
