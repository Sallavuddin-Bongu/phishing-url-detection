const $ = (id) => document.getElementById(id)
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e }

function render(state) {
  const box = $('result'); box.replaceChildren()
  if (state.url) $('url').textContent = state.url
  if (state.skipped) { box.append(h('p', 'muted', 'This page (browser, local or PhishGuard page) is not checked.')); return }
  if (state.error) {
    const msg = state.error === 'NO_KEY' ? 'Add your API key in Settings to start.'
      : state.error === 'BAD_KEY' ? 'Your API key is invalid or revoked. Create a new one in PhishGuard → Settings.' : state.error
    const a = h('div', 'alert', msg); box.append(a)
    if (state.error === 'NO_KEY' || state.error === 'BAD_KEY') { const b = h('a', 'btn', 'Open settings'); b.href = 'options.html'; b.target = '_blank'; b.style.marginTop = '8px'; box.append(b) }
    return
  }
  const r = state.r || (state.prediction ? state : null)
  if (!r) { box.append(h('p', 'muted', 'Not checked yet. Click “Check this page”.')); return }
  const card = h('div', 'card')
  card.append(h('div', 'verdict ' + r.prediction, r.prediction), h('div', 'muted', `Risk ${Math.round(r.risk_score)}/100 · ${r.risk_level} · confidence ${r.confidence}%`))
  const bar = h('div', 'bar'); const pin = h('i'); pin.style.left = Math.min(99, Math.max(1, r.risk_score)) + '%'; bar.append(pin); card.append(bar)
  if (r.lookalike && r.lookalike.is_lookalike && r.lookalike.target_brand)
    card.append(h('div', 'alert', `Imitates ${r.lookalike.target_brand}. Real site: ${r.lookalike.official_domain}`))
  const list = (r.prediction === 'SAFE' ? r.positives : r.top_reasons) || []
  if (list.length) { const ul = h('ul'); list.slice(0, 4).forEach((t) => ul.append(h('li', '', t))); card.append(ul) }
  card.append(h('p', 'muted', 'Automated estimate - never a guarantee of safety.'))
  box.append(card)
}

async function init() {
  const s = await chrome.storage.sync.get({ autoCheck: true })
  $('auto').checked = s.autoCheck
  $('auto').onchange = (e) => chrome.storage.sync.set({ autoCheck: e.target.checked })
  render(await chrome.runtime.sendMessage({ type: 'PG_TAB_STATE' }))
  $('scan').onclick = async () => {
    $('scan').disabled = true; $('scan').textContent = 'Checking…'
    render(await chrome.runtime.sendMessage({ type: 'PG_SCAN_TAB' }))
    $('scan').disabled = false; $('scan').textContent = 'Check again'
  }
}
init()
