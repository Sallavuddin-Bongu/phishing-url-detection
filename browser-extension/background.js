// PhishGuard AI - background service worker (Manifest V3)
// Sends ONLY the page/link URL to YOUR PhishGuard server. Page content is never read or sent.

const DEFAULTS = { apiBase: 'https://phishguard-qy68.onrender.com', apiKey: '', autoCheck: true }
const CACHE_MS = 10 * 60 * 1000
const BADGE = {
  SAFE: { text: '✓', color: '#059669' },
  SUSPICIOUS: { text: '!', color: '#ca8a04' },
  PHISHING: { text: '✕', color: '#dc2626' },
  ERROR: { text: '?', color: '#64748b' },
}

async function getSettings() {
  return { ...DEFAULTS, ...(await chrome.storage.sync.get(Object.keys(DEFAULTS))) }
}

function isCheckable(url, apiBase) {
  try {
    const u = new URL(url)
    if (!['http:', 'https:'].includes(u.protocol)) return false
    const h = u.hostname
    // never check local/private addresses or the PhishGuard server itself
    if (h === 'localhost' || h.endsWith('.local') || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return false
    if (apiBase && new URL(apiBase).hostname === h) return false
    return true
  } catch { return false }
}

async function apiScan(url) {
  const { apiBase, apiKey } = await getSettings()
  if (!apiKey) throw new Error('NO_KEY')
  const key = 'c:' + url
  const cached = (await chrome.storage.session.get(key))[key]
  if (cached && Date.now() - cached.t < CACHE_MS) return cached.r
  const res = await fetch(apiBase.replace(/\/+$/, '') + '/api/ext/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify({ url }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(res.status === 401 ? 'BAD_KEY' : (body.detail || `HTTP ${res.status}`))
  await chrome.storage.session.set({ [key]: { t: Date.now(), r: body } })
  return body
}

async function setBadge(tabId, kind) {
  const b = BADGE[kind] || BADGE.ERROR
  try {
    await chrome.action.setBadgeText({ tabId, text: b.text })
    await chrome.action.setBadgeBackgroundColor({ tabId, color: b.color })
  } catch { /* tab closed */ }
}

async function checkTab(tabId, url, { force = false } = {}) {
  const s = await getSettings()
  if (!isCheckable(url, s.apiBase)) { await chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {}); return null }
  if (!force && !s.autoCheck) return null
  try {
    const r = await apiScan(url)
    await chrome.storage.session.set({ ['tab:' + tabId]: { url, r } })
    await setBadge(tabId, r.prediction)
    if (r.prediction === 'PHISHING' || (r.prediction === 'SUSPICIOUS' && force)) {
      chrome.tabs.sendMessage(tabId, { type: 'PG_WARNING', result: r }).catch(() => {})
    }
    return r
  } catch (e) {
    await setBadge(tabId, 'ERROR')
    await chrome.storage.session.set({ ['tab:' + tabId]: { url, error: String(e.message || e) } })
    return { error: String(e.message || e) }
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  chrome.contextMenus.create({ id: 'pg-check-link', title: 'Check link with PhishGuard AI', contexts: ['link'] })
  chrome.contextMenus.create({ id: 'pg-check-page', title: 'Check this page with PhishGuard AI', contexts: ['page'] })
  if (details.reason === 'install') chrome.runtime.openOptionsPage()
})

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === 'complete' && tab.url) checkTab(tabId, tab.url)
})
chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove('tab:' + tabId))

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const url = info.menuItemId === 'pg-check-link' ? info.linkUrl : tab?.url
  if (!url) return
  let title, message
  try {
    const r = await apiScan(url)
    title = `${r.prediction} · risk ${Math.round(r.risk_score)}/100`
    message = (r.lookalike && r.lookalike.is_lookalike && r.lookalike.target_brand)
      ? `Imitates ${r.lookalike.target_brand} (real site: ${r.lookalike.official_domain}). ${url}`
      : `${(r.top_reasons && r.top_reasons[0]) || r.summary || ''} ${url}`.trim()
    if (r.prediction === 'PHISHING' && tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'PG_WARNING', result: r, link: true }).catch(() => {})
  } catch (e) {
    title = 'PhishGuard: could not check'
    message = e.message === 'NO_KEY' || e.message === 'BAD_KEY' ? 'Add a valid API key in the extension settings.' : String(e.message)
  }
  chrome.notifications.create({ type: 'basic', iconUrl: 'icons/icon128.png', title, message: message.slice(0, 250) })
})

// messages from popup / options / content script
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === 'PG_SCAN_TAB') {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      if (!tab) return sendResponse({ error: 'No active tab' })
      const s = await getSettings()
      if (!isCheckable(tab.url || '', s.apiBase)) return sendResponse({ skipped: true, url: tab.url })
      const r = await checkTab(tab.id, tab.url, { force: true })
      sendResponse({ url: tab.url, ...(r || {}) })
    } else if (msg.type === 'PG_TAB_STATE') {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      sendResponse(tab ? (await chrome.storage.session.get('tab:' + tab.id))['tab:' + tab.id] || { url: tab.url } : {})
    } else if (msg.type === 'PG_TEST') {
      const { apiBase, apiKey } = { ...(await getSettings()), ...msg.settings }
      try {
        const res = await fetch(apiBase.replace(/\/+$/, '') + '/api/ext/me', { headers: { 'X-API-Key': apiKey } })
        const body = await res.json().catch(() => ({}))
        sendResponse(res.ok ? { ok: true, user: body } : { ok: false, error: body.detail || `HTTP ${res.status}` })
      } catch (e) { sendResponse({ ok: false, error: 'Cannot reach the server: ' + e.message }) }
    } else if (msg.type === 'PG_CLEAR_CACHE') {
      await chrome.storage.session.clear(); sendResponse({ ok: true })
    }
  })()
  return true // async response
})

// exported for tests (no effect in Chrome)
if (typeof module !== 'undefined') module.exports = { isCheckable }
