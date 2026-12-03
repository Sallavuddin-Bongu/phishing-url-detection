// PhishGuard AI - shows a warning banner on pages the server classified as PHISHING.
// Built with DOM APIs + textContent (no innerHTML) inside a Shadow DOM, so page CSS/scripts can't break it.
(() => {
  if (window.__phishguardLoaded) return
  window.__phishguardLoaded = true

  function el(tag, style, text) {
    const e = document.createElement(tag)
    if (style) e.setAttribute('style', style)
    if (text) e.textContent = text
    return e
  }

  function showWarning(r, isLink) {
    document.getElementById('phishguard-warning-host')?.remove()
    const host = el('div', 'all:initial;position:fixed;top:0;left:0;right:0;z-index:2147483647')
    host.id = 'phishguard-warning-host'
    const root = host.attachShadow({ mode: 'closed' })
    const red = r.prediction === 'PHISHING'
    const bar = el('div', `font-family:Segoe UI,Arial,sans-serif;background:${red ? '#7f1d1d' : '#713f12'};color:#fff;padding:14px 18px;` +
      'box-shadow:0 4px 18px rgba(0,0,0,.45);display:flex;gap:14px;align-items:flex-start;border-bottom:3px solid ' + (red ? '#ef4444' : '#eab308'))
    bar.setAttribute('role', 'alert')
    bar.appendChild(el('div', 'font-size:28px;line-height:1', red ? '⛔' : '⚠️'))
    const body = el('div', 'flex:1;min-width:0')
    body.appendChild(el('div', 'font-size:16px;font-weight:700',
      `PhishGuard AI: ${isLink ? 'this link' : 'this page'} looks like ${red ? 'PHISHING' : 'it may be suspicious'} (risk ${Math.round(r.risk_score)}/100)`))
    const lk = r.lookalike
    if (lk && lk.is_lookalike && lk.target_brand) {
      body.appendChild(el('div', 'font-size:14px;margin-top:4px',
        `It imitates ${lk.target_brand}. The real website is ${lk.official_domain}.`))
    }
    const reasons = (r.top_reasons || []).slice(0, 3)
    if (reasons.length) {
      const ul = el('ul', 'margin:6px 0 0 18px;padding:0;font-size:13px;opacity:.9')
      reasons.forEach((t) => ul.appendChild(el('li', '', t)))
      body.appendChild(ul)
    }
    body.appendChild(el('div', 'font-size:12px;margin-top:6px;opacity:.75', 'Do not enter passwords, OTPs or card details here. This is an automated estimate.'))
    const btns = el('div', 'display:flex;flex-direction:column;gap:6px')
    const back = el('button', 'background:#fff;color:#7f1d1d;border:0;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer', 'Get me out of here')
    back.onclick = () => { if (history.length > 1) history.back(); else location.href = 'about:blank' }
    const ignore = el('button', 'background:transparent;color:#fff;border:1px solid rgba(255,255,255,.5);border-radius:8px;padding:6px 14px;cursor:pointer', 'Ignore warning')
    ignore.onclick = () => host.remove()
    btns.append(back, ignore)
    bar.append(body, btns)
    root.appendChild(bar)
    document.documentElement.appendChild(host)
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'PG_WARNING' && msg.result) showWarning(msg.result, !!msg.link)
  })
})()
