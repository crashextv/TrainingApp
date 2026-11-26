'use strict';

// Versionsnummer der App – wird bei jeder Etappe erhöht.
// Markierung für die Offline-Prüfung in sw.js: build-7
const APP_VERSION = '6 (Datensicherung)';

const view = document.getElementById('view');
const titleEl = document.getElementById('title');
const backBtn = document.getElementById('btn-back');

// Alle Seiten der App. Spätere Etappen tragen weitere Seiten in eigenen Dateien ein.
const pages = {};

// Die 7 festen Kategorien. Eigene Kategorien kommen später dazu (fixed: false).
const BASE_CATEGORIES = [
  { id: 'aufwaermen', name: 'Aufwärmen', sym: '🔥' },
  { id: 'passen', name: 'Passen', sym: '🎯' },
  { id: 'schiessen', name: 'Schießen', sym: '⚽' },
  { id: 'schnelligkeit', name: 'Schnelligkeit/Agilität', sym: '⚡' },
  { id: 'teambuilding', name: 'Teambuilding', sym: '🤝' },
  { id: 'motivation', name: 'Motivation', sym: '💪' },
];
// Früher feste Kategorien, die es nicht mehr gibt (werden beim Start entfernt)
const REMOVED_CATEGORIES = ['abschlussspiel'];

// ---------- Hilfsfunktionen ----------

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function newId() {
  return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
}

async function getMeta(key) {
  const row = await DB.get('meta', key);
  return row ? row.value : undefined;
}
function setMeta(key, value) { return DB.put('meta', { id: key, value }); }
function delMeta(key) { return DB.del('meta', key); }

// Beim ersten Start die festen Kategorien anlegen
async function ensureCategories() {
  const have = await DB.all('categories');
  for (const c of have) {
    if (c.fixed && REMOVED_CATEGORIES.includes(c.id)) await DB.del('categories', c.id);
  }
  const ids = new Set(have.map(c => c.id));
  const missing = BASE_CATEGORIES
    .map((c, i) => ({ ...c, fixed: true, order: i }))
    .filter(c => !ids.has(c.id));
  if (missing.length) await DB.putAll('categories', missing);
}

async function allCategories() {
  const list = await DB.all('categories');
  return list.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name, 'de'));
}

// Dialog mit Knöpfen; liefert den Wert des gedrückten Knopfs.
function dialog({ title, text, html, init, buttons, stacked }) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'dlg-wrap';
    wrap.innerHTML = `<div class="dlg" role="dialog">
      ${title ? `<h2>${esc(title)}</h2>` : ''}
      ${text ? `<p>${esc(text)}</p>` : ''}
      ${html ? `<div class="dlg-body">${html}</div>` : ''}
      <div class="dlg-btns ${stacked ? 'stacked' : ''}">
        ${buttons.map((b, i) => `<button data-i="${i}" class="btn ${b.cls || ''}">${esc(b.label)}</button>`).join('')}
      </div></div>`;
    wrap.addEventListener('click', e => {
      const b = e.target.closest('[data-i]');
      if (!b && e.target !== wrap) return;
      wrap.remove();
      resolve(b ? buttons[b.dataset.i].value : undefined);
    });
    document.body.appendChild(wrap);
    if (init) init(wrap.querySelector('.dlg'));
  });
}

// Kurze Meldung unten, optional mit Knopf (z. B. "Rückgängig")
let toastTimer;
function toast(msg, ms = 2500, action) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.innerHTML = `<span>${esc(msg)}</span>` +
    (action ? `<button class="toast-btn">${esc(action.label)}</button>` : '');
  el.classList.toggle('has-btn', !!action);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  if (action) {
    el.querySelector('.toast-btn').onclick = () => {
      el.hidden = true;
      clearTimeout(toastTimer);
      action.run();
    };
  }
}

// ---------- Startseite ----------

pages.start = {
  title: 'Trainingsplaner',
  async render() {
    const [cats, exercises, unit, lastBackup] = await Promise.all([allCategories(), DB.all('exercises'), getMeta('unit'), getMeta('lastBackup')]);
    // Erinnerung, wenn es Übungen gibt, aber seit über 30 Tagen nicht gesichert wurde
    const backupOld = exercises.length >= 3 && (!lastBackup || Date.now() - lastBackup > 30 * 86400000);
    const count = id => exercises.filter(e => (e.categories || []).includes(id)).length;
    const nFav = exercises.filter(e => e.favorite).length;
    const tile = (id, sym, name, n) => `<button class="cat-tile" data-go="kategorie/${esc(id)}">
        <span class="sym">${esc(sym || '📁')}</span>
        <span class="name">${esc(name).replace(/\//g, '/<wbr>')}</span>
        <small>${n} ${n === 1 ? 'Übung' : 'Übungen'}</small>
      </button>`;
    return `
      <div class="menu">
        <button class="menu-btn live" data-go="training">
          <span class="sym">🎲</span>
          <span>Training zusammenstellen<small>${unit
            ? 'Letzter Vorschlag vom ' + unit.date.split('-').reverse().join('.')
            : 'Sommer/Winter, Aufwand, Schwerpunkt'}</small></span>
        </button>
        <button class="menu-btn" data-go="neu">
          <span class="sym">➕</span>
          <span>Neue Übung<small>Text, Bilder, Video-Link</small></span>
        </button>
      </div>

      <div class="search">
        <span class="search-sym">🔍</span>
        <input id="search" type="search" placeholder="Übung suchen …" autocomplete="off" enterkeyhint="search">
        <button id="search-clear" class="search-clear" aria-label="Suche löschen">✕</button>
      </div>
      <div id="search-results" hidden></div>

      <div id="start-normal">
        <h2 class="section">Kategorien</h2>
        <div class="cat-grid">
          ${cats.map(c => tile(c.id, c.sym, c.name, count(c.id))).join('')}
          ${tile('_fav', '⭐', 'Favoriten', nFav)}
          ${tile('_alle', '📚', 'Alle Übungen', exercises.length)}
        </div>

        <div class="menu after-cats">
          <button class="menu-btn ${backupOld ? 'warn-card' : ''}" data-go="sicherung">
            <span class="sym">💾</span>
            <span>Sicherung<small>${esc(backupAgeText(lastBackup))}</small></span>
          </button>
        </div>
        <div class="status" id="status">Prüfe …</div>
      </div>`;
  },
  after() {
    view.querySelectorAll('[data-go]').forEach(b =>
      b.addEventListener('click', () => go(b.dataset.go)));
    initSearch();
    updateStatus();
  }
};

function menuBtn(page, sym, label, hint) {
  return `<button class="menu-btn" data-go="${page}">
    <span class="sym">${sym}</span>
    <span>${label}<small>${esc(hint)}</small></span>
  </button>`;
}

function placeholder(title, sym, etappe) {
  return {
    title,
    render: () => `<div class="placeholder">
        <div class="sym">${sym}</div>
        <p>Dieser Bereich kommt in <b>Etappe ${etappe}</b>.</p>
      </div>`
  };
}

// Neue Übung: uebung.js – Kategorie-Liste, Übungsansicht, Suche: sammlung.js – Training: training.js
// Sicherung: sicherung.js

// ---------- Navigation (Zurück-Taste von Android funktioniert) ----------

function depth() { return (history.state && history.state.d) || 0; }

function go(route) {
  history.pushState({ d: depth() + 1 }, '', '#' + route);
  show();
}

// Zurück zur vorigen Seite; wurde die App direkt hier geöffnet, zur Ersatzseite
function goBack(fallback) {
  if (depth() > 0) history.back();
  else { history.replaceState({ d: 0 }, '', fallback ? '#' + fallback : location.pathname); show(); }
}

let renderToken = 0;
let activePage = null;
async function show() {
  const [name, ...rest] = location.hash.slice(1).split('/');
  const param = rest.length ? decodeURIComponent(rest.join('/')) : undefined;
  const page = pages[name] || pages.start;
  const token = ++renderToken;
  if (activePage && activePage.leave) activePage.leave();
  activePage = page;
  titleEl.textContent = page.title;
  backBtn.hidden = page === pages.start;
  view.classList.add('busy'); // keine Doppel-Tipps auf die alte Seite
  const oldUrls = takeUrls(); // Bildvorschauen der alten Seite
  const html = await page.render(param);
  if (token !== renderToken) return; // inzwischen woanders hin navigiert
  view.classList.remove('busy');
  view.innerHTML = html;
  oldUrls.forEach(u => URL.revokeObjectURL(u));
  view.scrollTop = 0;
  if (page.after) page.after(param);
}

backBtn.addEventListener('click', () => goBack(''));
// Ist ein Vollbild offen, schließt die Zurück-Taste nur dieses
let overlayClose = null;
window.addEventListener('popstate', () => {
  if (overlayClose) {
    const f = overlayClose;
    overlayClose = null;
    f();
    return;
  }
  show();
});
if (!history.state) history.replaceState({ d: 0 }, '', location.href);

// ---------- Vorbereitung: Link aus YouTube/Instagram teilen ----------
// Später schickt das Teilen-Menü die App mit "?link=..." (oder "?text=...") auf.
// Dann öffnet sich direkt "Neue Übung" mit dem Link.
function takeSharedLink() {
  const q = new URLSearchParams(location.search);
  const raw = q.get('link') || q.get('url') || q.get('text') || '';
  const m = raw.match(/https?:\/\/\S+/);
  if (!m) return;
  history.replaceState({ d: 0 }, '', location.pathname); // Parameter aus der Adresse entfernen
  sessionStorage.setItem('sharedLink', m[0]);
  history.pushState({ d: 1 }, '', '#neu');
}

// ---------- Statusanzeige ----------

async function updateStatus() {
  const el = document.getElementById('status');
  if (!el) return;

  const offlineReady = 'serviceWorker' in navigator && !!navigator.serviceWorker.controller;
  const installed = window.matchMedia('(display-mode: standalone)').matches;
  let persistent = false;
  if (navigator.storage && navigator.storage.persisted) {
    try { persistent = await navigator.storage.persisted(); } catch (e) {}
  }

  el.innerHTML = `
    <div>Offline nutzbar: ${offlineReady ? '<span class="ok">ja ✓</span>' : '<span class="warn">noch nicht – Seite einmal neu laden</span>'}</div>
    <div>Als App gestartet: ${installed ? '<span class="ok">ja ✓</span>' : '<span class="warn">nein (im Browser)</span>'}</div>
    <div>Daten dauerhaft geschützt: ${persistent ? '<span class="ok">ja ✓</span>' : '<span class="warn">noch nicht</span>'}</div>
    <div>Internet: ${navigator.onLine ? 'verbunden' : '<b>offline</b>'}</div>
    <div>Version: ${APP_VERSION}</div>
  `;
}
window.addEventListener('online', updateStatus);
window.addEventListener('offline', updateStatus);

// Browser bitten, unsere Daten nicht automatisch zu löschen
function askPersist() {
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().then(updateStatus).catch(() => {});
  }
}

// ---------- Offline-Funktion (Service Worker) ----------

if ('serviceWorker' in navigator) {
  // Lief beim Öffnen schon eine Version? Nur dann ist eine neue ein "Update".
  const hadVersion = !!navigator.serviceWorker.controller;

  navigator.serviceWorker.register('sw.js').then(reg => {
    reg.addEventListener('updatefound', () => {
      const neu = reg.installing;
      neu.addEventListener('statechange', () => {
        if (neu.state === 'installed' && hadVersion && reg.waiting === neu) showUpdateBanner(neu);
      });
    });
    if (reg.waiting && hadVersion) showUpdateBanner(reg.waiting);
    // Beim Zurückkehren in die App nach einer neuen Version schauen (nur mit Internet)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) reg.update().catch(() => {});
    });
  });

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    updateStatus();
    if (!hadVersion || window.__reloading) return;
    window.__reloading = true;
    location.reload();
  });
  navigator.serviceWorker.ready.then(updateStatus);
}

function showUpdateBanner(worker) {
  const banner = document.getElementById('update-banner');
  banner.hidden = false;
  worker.addEventListener('statechange', () => {
    if (worker.state !== 'installed') banner.hidden = true;
  });
  document.getElementById('btn-update').onclick = () => worker.postMessage('skipWaiting');
}

askPersist();
takeSharedLink();
// Erst starten, wenn alle Seiten-Dateien geladen sind
document.addEventListener('DOMContentLoaded', async () => {
  await ensureCategories();
  show();
});
