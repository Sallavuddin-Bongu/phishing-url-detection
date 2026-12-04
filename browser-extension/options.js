const $ = (id) => document.getElementById(id)
const DEFAULTS = { apiBase: 'https://phishguard-qy68.onrender.com', apiKey: '', autoCheck: true }

async function load() {
  const s = await chrome.storage.sync.get(DEFAULTS)
  $('apiBase').value = s.apiBase; $('apiKey').value = s.apiKey; $('autoCheck').checked = s.autoCheck
}

$('save').onclick = async () => {
  const settings = { apiBase: $('apiBase').value.trim().replace(/\/+$/, '') || DEFAULTS.apiBase, apiKey: $('apiKey').value.trim(), autoCheck: $('autoCheck').checked }
  const st = $('status')
  if (!/^https?:\/\//.test(settings.apiBase)) { st.className = 'err'; st.textContent = 'Server URL must start with http:// or https://'; return }
  await chrome.storage.sync.set(settings)
  await chrome.runtime.sendMessage({ type: 'PG_CLEAR_CACHE' })
  st.className = 'muted'; st.textContent = 'Testing…'
  const r = await chrome.runtime.sendMessage({ type: 'PG_TEST', settings })
  if (r.ok) { st.className = 'ok'; st.textContent = `✓ Connected as ${r.user.full_name} (${r.user.email}). You're protected.` }
  else { st.className = 'err'; st.textContent = '✕ ' + r.error }
}
$('clear').onclick = async () => { await chrome.runtime.sendMessage({ type: 'PG_CLEAR_CACHE' }); $('status').className = 'ok'; $('status').textContent = 'Cache cleared.' }
load()
