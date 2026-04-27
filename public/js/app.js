// ====================== STATE ======================
const SESSION = (() => {
  let id = localStorage.getItem('ksp_session');
  if (!id) {
    id = 'kerm-' + Math.random().toString(36).slice(2, 10);
    localStorage.setItem('ksp_session', id);
  }
  return id;
})();

const settings = JSON.parse(localStorage.getItem('ksp_settings') || '{}');
const defaults = { controller: 'PC', version: 'KSP 1', difficulty: 'Normal', theme: 'green' };
const SETTINGS = { ...defaults, ...settings };
applyTheme(SETTINGS.theme);

function applyTheme(t) { document.documentElement.dataset.theme = t; }
function saveSettings() { localStorage.setItem('ksp_settings', JSON.stringify(SETTINGS)); }

const $ = sel => document.querySelector(sel);
const $$ = sel => Array.from(document.querySelectorAll(sel));

function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

// ====================== NAV ======================
$$('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});
$$('[data-jump]').forEach(b => b.addEventListener('click', () => switchView(b.dataset.jump)));

function switchView(view) {
  $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  if (view === 'bodies') renderBodies();
  if (view === 'parts') renderParts();
  if (view === 'controls') renderControls();
  if (view === 'missions') loadMissions();
}

// ====================== HEALTH ======================
async function checkHealth() {
  try {
    const r = await fetch('/api/health');
    const j = await r.json();
    $('#ind-ai').querySelector('.dot').classList.toggle('ok', !!j.ai);
    $('#ind-db').querySelector('.dot').classList.toggle('ok', !!j.db);
  } catch {}
}
checkHealth();

// ====================== CLOCK + NAVBALL ======================
const startTime = Date.now();
setInterval(() => {
  const elapsed = Math.floor((Date.now() - startTime) / 1000);
  const h = String(Math.floor(elapsed / 3600)).padStart(2, '0');
  const m = String(Math.floor((elapsed % 3600) / 60)).padStart(2, '0');
  const s = String(elapsed % 60).padStart(2, '0');
  $('#clock').textContent = `T+ ${h}:${m}:${s}`;
}, 1000);

setInterval(() => {
  const hdg = (Date.now() / 50) % 360;
  $('#nb-hdg').textContent = String(Math.floor(hdg)).padStart(3, '0') + '°';
  $('#nb-pit').textContent = ((Math.sin(Date.now() / 4000) * 30).toFixed(0)).padStart(2, '0') + '°';
}, 200);

// ====================== STATS ======================
async function loadStats() {
  try {
    const r = await fetch('/api/stats/' + SESSION);
    const stats = await r.json();
    Object.entries(stats).forEach(([k, v]) => {
      const input = $(`[data-stat="${k}"]`);
      if (input) input.value = v;
    });
    updateDashStats(stats);
  } catch {}
}
async function saveStat(key, value) {
  await fetch('/api/stats/' + SESSION, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ [key]: value })
  });
}
$$('[data-stat]').forEach(input => {
  input.addEventListener('change', () => {
    const v = input.type === 'number' ? Number(input.value) : input.value;
    saveStat(input.dataset.stat, v);
    loadStats();
  });
});
function updateDashStats(s) {
  $('#stat-funds').textContent = '√ ' + (s.funds || 0).toLocaleString();
  $('#stat-science').textContent = (s.science || 0).toLocaleString();
  $('#stat-rep').textContent = (s.reputation || 0).toLocaleString();
  $('#stat-crew').textContent = (s.crew || 0);
}

// ====================== CHAT ======================
const chatHistory = [];
const chatLog = $('#chat-log');
const chatForm = $('#chat-form');
const chatText = $('#chat-text');

chatText.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    chatForm.requestSubmit();
  }
});

$('#chat-clear').addEventListener('click', () => {
  chatHistory.length = 0;
  chatLog.innerHTML = '';
  // restore the empty-state
  chatLog.innerHTML = `<div class="chat-empty"><div class="big">◉</div><div>Chat cleared.</div></div>`;
});

document.addEventListener('click', e => {
  if (e.target.matches('[data-prompt], .qa, .suggestion-chips button')) {
    const p = e.target.dataset.prompt || e.target.textContent;
    if (p) {
      switchView('assistant');
      chatText.value = p;
      chatForm.requestSubmit();
    }
  }
});

chatForm.addEventListener('submit', async e => {
  e.preventDefault();
  const text = chatText.value.trim();
  if (!text) return;
  chatText.value = '';
  appendMessage('user', text);
  chatHistory.push({ role: 'user', content: text });

  const thinking = appendMessage('assistant', '');
  thinking.querySelector('.msg-bubble').innerHTML = '<span class="typing">Mission Control thinking</span>';

  try {
    const r = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: chatHistory,
        mode: $('#chat-mode').value
      })
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'failed');
    chatHistory.push({ role: 'assistant', content: j.text });
    thinking.querySelector('.msg-bubble').innerHTML = renderMarkdown(j.text);
    if (j.cache_hit) {
      const meta = document.createElement('div');
      meta.className = 'small muted';
      meta.style.marginTop = '6px';
      meta.textContent = '◉ cached context';
      thinking.querySelector('.msg-bubble').appendChild(meta);
    }
  } catch (err) {
    thinking.querySelector('.msg-bubble').innerHTML = `<span style="color:#FF5C5C">${err.message}</span>`;
  }
  chatLog.scrollTop = chatLog.scrollHeight;
});

function appendMessage(role, text) {
  // remove empty state
  const empty = chatLog.querySelector('.chat-empty');
  if (empty) empty.remove();
  const wrap = document.createElement('div');
  wrap.className = 'msg ' + role;
  wrap.innerHTML = `
    <div class="msg-avatar">${role === 'user' ? '🧑‍🚀' : '◉'}</div>
    <div class="msg-bubble">${renderMarkdown(text)}</div>`;
  chatLog.appendChild(wrap);
  chatLog.scrollTop = chatLog.scrollHeight;
  return wrap;
}

function renderMarkdown(text) {
  if (!text) return '';
  let html = text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/```([\s\S]*?)```/g, (_, c) => `<pre>${c}</pre>`)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/^\d+\.\s+(.+)$/gm, '<li>$1</li>')
    .replace(/^[-*]\s+(.+)$/gm, '<li>$1</li>');
  // wrap consecutive <li>
  html = html.replace(/(<li>.*?<\/li>(?:\s*<li>.*?<\/li>)*)/gs, m => `<ul>${m}</ul>`);
  html = html.split(/\n\n+/).map(p => p.startsWith('<') ? p : `<p>${p}</p>`).join('');
  return html;
}

// ====================== TUTORIALS ======================
$('#tut-go').addEventListener('click', async () => {
  const topic = $('#tut-topic').value;
  const level = $('#tut-level').value;
  const controller = $('#tut-controller').value;
  const out = $('#tut-output');
  out.innerHTML = `<div class="tut-card"><span class="typing">Generating tutorial</span></div>`;
  try {
    const r = await fetch('/api/tutorial', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, level, controller })
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'failed');
    out.innerHTML = renderTutorial(j);
  } catch (err) {
    out.innerHTML = `<div class="tut-card" style="color:#FF5C5C">${err.message}</div>`;
  }
});

function renderTutorial(t) {
  const meta = `
    <div class="tut-meta">
      <span>DURATION <b>${t.duration_min || '?'} min</b></span>
      <span>Δv NEEDED <b>${(t.delta_v_required || 0).toLocaleString()} m/s</b></span>
      <span>STEPS <b>${(t.steps || []).length}</b></span>
    </div>`;
  const steps = (t.steps || []).map(s => `
    <div class="tut-step">
      <div class="tut-step-n">${s.n}</div>
      <div class="tut-step-body">
        <div class="tut-step-title">${escapeHtml(s.title || '')}</div>
        <div class="tut-step-text">${renderMarkdown(s.body || '')}</div>
        <div class="tut-step-detail">
          ${s.navball ? `<span class="navball-cue">⊕ ${escapeHtml(s.navball)}</span>` : ''}
          ${s.controls ? `<span class="ctrl">▣ ${escapeHtml(s.controls)}</span>` : ''}
          ${s.warning ? `<span class="warning">⚠ ${escapeHtml(s.warning)}</span>` : ''}
        </div>
      </div>
    </div>`).join('');
  const checklist = (t.checklist || []).length ? `
    <div class="checklist">
      <div class="checklist-title">RECAP CHECKLIST</div>
      <ul>${t.checklist.map(c => `<li>${escapeHtml(c)}</li>`).join('')}</ul>
    </div>` : '';
  return `<div class="tut-card">
    <h2 style="font-family:'Orbitron'; margin:0 0 4px; color:var(--accent)">${escapeHtml(t.title || '')}</h2>
    <p class="muted" style="margin:0">${escapeHtml(t.summary || '')}</p>
    ${meta}
    ${steps}
    ${checklist}
  </div>`;
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ====================== CALCULATORS ======================
$('#dv-calc').addEventListener('click', () => {
  const isp = +$('#dv-isp').value;
  const mw = +$('#dv-wet').value;
  const md = +$('#dv-dry').value;
  if (md >= mw || isp <= 0) return $('#dv-result').textContent = 'Invalid input';
  const dv = isp * 9.81 * Math.log(mw / md);
  $('#dv-result').textContent = `Δv = ${dv.toFixed(0)} m/s\nMass ratio: ${(mw / md).toFixed(2)}`;
});
$('#twr-calc').addEventListener('click', () => {
  const t = +$('#twr-thrust').value;
  const m = +$('#twr-mass').value;
  const g = +$('#twr-body').value;
  const w = m * g;
  const twr = t / w;
  const note = twr < 1 ? '✗ Will not lift off.' : twr < 1.3 ? '⚠ Marginal — will be slow.' : twr < 2.5 ? '✓ Healthy ascent.' : '⚠ Very high — risk of overheating.';
  $('#twr-result').textContent = `TWR = ${twr.toFixed(2)}\n${note}`;
});
$('#ho-calc').addEventListener('click', () => {
  const mu = +$('#ho-mu').value;
  const r1 = +$('#ho-r1').value * 1000; // km → m
  const r2 = +$('#ho-r2').value * 1000;
  const v1 = Math.sqrt(mu / r1);
  const v2 = Math.sqrt(mu / r2);
  const a = (r1 + r2) / 2;
  const vp = Math.sqrt(mu * (2 / r1 - 1 / a));
  const va = Math.sqrt(mu * (2 / r2 - 1 / a));
  const dv1 = vp - v1;
  const dv2 = v2 - va;
  $('#ho-result').textContent =
    `Burn 1 (raise): ${dv1.toFixed(0)} m/s\nBurn 2 (circularize): ${dv2.toFixed(0)} m/s\nTotal Δv: ${(dv1 + dv2).toFixed(0)} m/s`;
});
$('#op-calc').addEventListener('click', () => {
  const mu = +$('#op-mu').value;
  const a = +$('#op-a').value * 1000;
  const T = 2 * Math.PI * Math.sqrt(a ** 3 / mu);
  const min = T / 60;
  $('#op-result').textContent = `Period: ${T.toFixed(0)} s\n≈ ${min.toFixed(1)} minutes`;
});

// ====================== BODIES ======================
function renderBodies() {
  const grid = $('#body-grid');
  if (grid.children.length) return;
  grid.innerHTML = window.KSP_BODIES.map(b => `
    <div class="body-card" data-body="${b.name}">
      <div class="body-circle" style="background: radial-gradient(circle at 30% 30%, ${b.color}, ${b.glow} 60%, #000); box-shadow: inset -10px -10px 20px rgba(0,0,0,0.5), 0 0 22px ${b.glow}88;"></div>
      <div class="body-name">${b.name}</div>
      <div class="body-type">${b.type}</div>
    </div>`).join('');
  grid.addEventListener('click', e => {
    const card = e.target.closest('.body-card');
    if (!card) return;
    showBody(card.dataset.body);
  });
}
function showBody(name) {
  const b = window.KSP_BODIES.find(x => x.name === name);
  if (!b) return;
  $('#bd-name').textContent = b.name;
  $('#bd-content').innerHTML = `
    <div class="body-detail-grid">
      <div class="detail-cell"><div class="k">TYPE</div><div class="v">${b.type}</div></div>
      <div class="detail-cell"><div class="k">RADIUS</div><div class="v">${b.radius} km</div></div>
      <div class="detail-cell"><div class="k">μ (GM)</div><div class="v">${b.mu}</div></div>
      <div class="detail-cell"><div class="k">SOI</div><div class="v">${b.soi}</div></div>
      <div class="detail-cell"><div class="k">DAY LENGTH</div><div class="v">${b.day}</div></div>
      <div class="detail-cell"><div class="k">Δv FROM LKO</div><div class="v">${b.dvOrbit}</div></div>
    </div>
    <p style="margin-top:14px; line-height:1.6;">${b.notes}</p>
    <button class="btn primary" data-prompt="Plan a mission to ${b.name}.">Plan Mission with AI</button>`;
  $('#body-detail-panel').hidden = false;
  $('#body-detail-panel').scrollIntoView({ behavior: 'smooth' });
}
$('#bd-close').addEventListener('click', () => $('#body-detail-panel').hidden = true);

// ====================== PARTS ======================
let partFilter = { cat: 'all', dlcs: new Set(['stock', 'making-history', 'breaking-ground']), search: '' };

function renderPartCategories() {
  $('#parts-cat-tabs').innerHTML = window.KSP_PART_CATEGORIES
    .map(c => `<button class="tab ${c.id === partFilter.cat ? 'active' : ''}" data-cat="${c.id}">${c.label}</button>`)
    .join('');
}

function renderParts() {
  if (!$('#parts-cat-tabs').children.length) renderPartCategories();
  const grid = $('#parts-grid');
  const q = partFilter.search.toLowerCase();
  const list = window.KSP_PARTS.filter(p =>
    (partFilter.cat === 'all' || p.cat === partFilter.cat) &&
    partFilter.dlcs.has(p.dlc) &&
    (!q || (p.name + p.desc + p.use).toLowerCase().includes(q))
  );
  $('#parts-count').textContent = `${list.length} parts shown`;
  grid.innerHTML = list.map(p => {
    const dlc = window.KSP_DLC_LABELS[p.dlc] || window.KSP_DLC_LABELS.stock;
    return `
      <div class="part-card">
        <div class="part-card-head">
          <div class="part-cat">${p.cat.toUpperCase()}</div>
          <div class="part-dlc" style="color:${dlc.color}">${dlc.label}</div>
        </div>
        <div class="part-name">${escapeHtml(p.name)}</div>
        <div class="part-stats">${p.stats.map(s => `<span>${escapeHtml(s)}</span>`).join('')}</div>
        <div class="part-section">
          <div class="part-section-label">DEFINITION</div>
          <div class="part-desc">${escapeHtml(p.desc)}</div>
        </div>
        <div class="part-section">
          <div class="part-section-label">HOW TO USE</div>
          <div class="part-use">${escapeHtml(p.use)}</div>
        </div>
      </div>`;
  }).join('');
}

document.addEventListener('click', e => {
  if (e.target.matches('#parts-cat-tabs .tab')) {
    partFilter.cat = e.target.dataset.cat;
    renderPartCategories();
    renderParts();
  }
});
document.addEventListener('change', e => {
  if (e.target.matches('.parts-dlc-filter input')) {
    const dlc = e.target.dataset.dlc;
    if (e.target.checked) partFilter.dlcs.add(dlc); else partFilter.dlcs.delete(dlc);
    renderParts();
  }
});
$('#parts-search').addEventListener('input', e => {
  partFilter.search = e.target.value;
  renderParts();
});

// ====================== CONTROLS ======================
let currentPlatform = SETTINGS.controller || 'PC';
function renderControls() {
  $$('.ctrl-platforms .tab').forEach(t => t.classList.toggle('active', t.dataset.platform === currentPlatform));
  const set = window.KSP_CONTROLS[currentPlatform];
  $('#controls-display').innerHTML = Object.entries(set).map(([section, rows]) => `
    <div class="control-section">
      <h4>${section}</h4>
      ${rows.map(([action, key]) => `
        <div class="control-row">
          <span>${action}</span>
          <span class="control-key">${key}</span>
        </div>`).join('')}
    </div>`).join('');
}
$$('.ctrl-platforms .tab').forEach(t => {
  t.addEventListener('click', () => {
    currentPlatform = t.dataset.platform;
    renderControls();
  });
});

// ====================== MISSIONS ======================
$('#mission-form').addEventListener('submit', async e => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const body = Object.fromEntries(fd.entries());
  const r = await fetch('/api/missions/' + SESSION, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (r.ok) { e.target.reset(); loadMissions(); toast('Mission logged'); }
});

async function loadMissions() {
  const r = await fetch('/api/missions/' + SESSION);
  const list = await r.json();
  const dvSum = list.reduce((s, m) => s + (Number(m.delta_v) || 0), 0);
  const crewSum = list.reduce((s, m) => s + (Number(m.crew) || 0), 0);
  $('#stat-missions').textContent = list.length;
  $('#stat-dv').innerHTML = dvSum.toLocaleString() + '<small>m/s</small>';
  if (!list.length) {
    $('#mission-list').innerHTML = '<div class="muted small" style="padding:12px">No missions logged yet. Plan your first launch above.</div>';
    return;
  }
  $('#mission-list').innerHTML = list.map(m => `
    <div class="mission-row">
      <span class="mission-status ${m.status}">${m.status}</span>
      <div>
        <div class="mission-name">${escapeHtml(m.name)}</div>
        <div class="muted">${escapeHtml(m.notes || '')}</div>
      </div>
      <div>${escapeHtml(m.target || '—')}</div>
      <div>${m.delta_v ? m.delta_v + ' m/s' : '—'}</div>
      <div>${m.crew ? '👤 ' + m.crew : '—'}</div>
      <div class="muted small">${new Date(m.created_at).toLocaleDateString()}</div>
      <button class="mission-delete" data-id="${m.id}">DEL</button>
    </div>`).join('');
}
$('#mission-list').addEventListener('click', async e => {
  if (e.target.matches('.mission-delete')) {
    if (!confirm('Delete this mission log?')) return;
    await fetch(`/api/missions/${SESSION}/${e.target.dataset.id}`, { method: 'DELETE' });
    loadMissions();
  }
});

// ====================== SETTINGS ======================
$('#set-controller').value = SETTINGS.controller;
$('#set-version').value = SETTINGS.version;
$('#set-difficulty').value = SETTINGS.difficulty;
$('#set-theme').value = SETTINGS.theme;
$('#set-session').value = SESSION;

['controller', 'version', 'difficulty', 'theme'].forEach(k => {
  $('#set-' + k).addEventListener('change', e => {
    SETTINGS[k] = e.target.value;
    saveSettings();
    if (k === 'theme') applyTheme(SETTINGS.theme);
    if (k === 'controller') {
      currentPlatform = SETTINGS.controller;
      $('#tut-controller').value = SETTINGS.controller;
      renderControls();
    }
    toast('Settings saved');
  });
});

$('#set-reset').addEventListener('click', () => {
  if (!confirm('Reset local data? Server stats stay.')) return;
  localStorage.clear();
  location.reload();
});

// ====================== QUOTES ======================
const quoteEl = $('#quote');
let qi = 0;
setInterval(() => {
  qi = (qi + 1) % window.KERBAL_QUOTES.length;
  quoteEl.style.opacity = '0';
  setTimeout(() => {
    quoteEl.textContent = window.KERBAL_QUOTES[qi];
    quoteEl.style.opacity = '1';
  }, 250);
}, 8000);
quoteEl.style.transition = 'opacity .3s ease';

// ====================== INIT ======================
$('#tut-controller').value = SETTINGS.controller;
loadStats();
loadMissions();
