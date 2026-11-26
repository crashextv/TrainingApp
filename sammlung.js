'use strict';
// Sammlung: Liste je Kategorie (mit Filtern), Übungsansicht, Suche, Favoriten,
// eigene Kategorien umbenennen/löschen.
// Markierung für die Offline-Prüfung in sw.js: build-6

// "Kategorien", die es nicht wirklich gibt, sondern nur als Ansicht
const VIRTUAL = {
  _alle: { id: '_alle', name: 'Alle Übungen', sym: '📚' },
  _fav: { id: '_fav', name: 'Favoriten', sym: '⭐' },
};

// ---------- Filter (bleiben gemerkt, solange die App offen ist) ----------

function getFilter() {
  try { return { effort: 3, season: 'alle', ...JSON.parse(sessionStorage.getItem('filter') || '{}') }; }
  catch (e) { return { effort: 3, season: 'alle' }; }
}
function setFilter(f) { sessionStorage.setItem('filter', JSON.stringify(f)); }

// Passt die Übung zur gewählten Jahreszeit? Ganzjährig passt immer.
function fitsSeason(ex, season) {
  if (season === 'alle') return true;
  return (ex.season || 'ganzjaehrig') === 'ganzjaehrig' || ex.season === season;
}

function applyFilter(list, f) {
  return list.filter(e => (e.effort || 1) <= f.effort && fitsSeason(e, f.season));
}

function sortExercises(list) {
  return list.sort((a, b) => a.title.localeCompare(b.title, 'de'));
}

function exercisesIn(all, catId) {
  if (catId === '_alle') return all;
  if (catId === '_fav') return all.filter(e => e.favorite);
  return all.filter(e => (e.categories || []).includes(catId));
}

// ---------- Liste je Kategorie ----------

pages.kategorie = {
  title: 'Kategorie',
  async render(catId) {
    const [stored, all] = await Promise.all([DB.get('categories', catId), DB.all('exercises')]);
    const cat = VIRTUAL[catId] || stored;
    if (!cat) return `<div class="placeholder"><div class="sym">🤷</div><p>Diese Kategorie gibt es nicht mehr.</p></div>`;
    titleEl.textContent = cat.name;
    const inCat = exercisesIn(all, catId);
    const f = getFilter();
    const list = sortExercises(applyFilter(inCat, f));
    const hidden = inCat.length - list.length;

    return `
      <div class="filters">
        <div class="flt-row"><span class="flt-label">Aufwand</span>
          <div class="seg small" id="flt-effort">
            ${[[3, 'Alle'], [1, 'nur 1'], [2, '1 – 2']].map(([v, l]) =>
              `<button class="seg-btn ${f.effort === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}
          </div></div>
        <div class="flt-row"><span class="flt-label">Jahreszeit</span>
          <div class="seg small" id="flt-season">
            ${[['alle', 'Alle'], ['sommer', '☀️ Sommer'], ['winter', '❄️ Winter']].map(([v, l]) =>
              `<button class="seg-btn ${f.season === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}
          </div></div>
      </div>

      ${list.length ? `<ul class="list">${list.map(exerciseRow).join('')}</ul>`
        : `<div class="placeholder"><div class="sym">${esc(cat.sym || '📁')}</div>
            <p>${inCat.length ? 'Keine Übung passt zum Filter.'
              : catId === '_fav' ? 'Noch keine Favoriten. In einer Übung oben auf ☆ tippen.'
              : 'Noch keine Übungen in dieser Kategorie.'}</p></div>`}
      ${hidden && list.length ? `<p class="hint center">${hidden} ${hidden === 1 ? 'weitere Übung' : 'weitere Übungen'} durch Filter ausgeblendet</p>` : ''}

      ${stored && !stored.fixed ? `<button class="btn wide ghost" id="cat-manage">✏️ Kategorie umbenennen oder löschen</button>` : ''}
      <div class="fab-space"></div>
      <button class="fab" id="fab-new">+ Neue Übung</button>`;
  },
  after(catId) {
    const f = getFilter();
    const seg = (id, key, parse) => {
      const box = document.getElementById(id);
      if (box) box.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        f[key] = parse(b.dataset.v);
        setFilter(f);
        show();
      });
    };
    seg('flt-effort', 'effort', Number);
    seg('flt-season', 'season', String);

    view.querySelectorAll('[data-ex]').forEach(b =>
      b.addEventListener('click', () => go('uebung/' + b.dataset.ex)));
    const fab = document.getElementById('fab-new');
    if (fab) fab.addEventListener('click', () => {
      if (!VIRTUAL[catId]) sessionStorage.setItem('preCategory', catId);
      go('neu');
    });
    const manage = document.getElementById('cat-manage');
    if (manage) manage.addEventListener('click', () => manageCategory(catId));
  }
};

function exerciseRow(e) {
  const s = seasonOf(e.season);
  const r = RATINGS.find(x => x.v === e.rating);
  return `<li><button class="ex-row" data-ex="${esc(e.id)}">
      <span class="ex-main">
        <span class="ex-title">${e.favorite ? '<span class="star">★</span> ' : ''}${esc(e.title)}</span>
        <span class="ex-info">${effortDots(e.effort)}
          <span>${s.sym}</span>
          ${e.minutes ? `<span>${e.minutes} Min.</span>` : ''}
          ${r ? `<span>${r.sym}</span>` : ''}
          ${(e.images || []).length ? '<span>📷</span>' : ''}
          ${e.video ? '<span>▶️</span>' : ''}</span>
      </span>
      <span class="chev">›</span>
    </button></li>`;
}

// ---------- Eigene Kategorie umbenennen / löschen ----------

async function manageCategory(catId) {
  const cat = await DB.get('categories', catId);
  if (!cat || cat.fixed) return;
  let name = cat.name;
  const action = await dialog({
    title: 'Kategorie ändern',
    html: `<label class="field">Name<input id="cat-name" class="dlg-input" type="text" value="${esc(cat.name)}" autocomplete="off"></label>`,
    init: d => {
      const i = d.querySelector('#cat-name');
      i.addEventListener('input', () => { name = i.value; });
      i.addEventListener('keydown', e => { if (e.key === 'Enter') d.querySelector('.btn.primary').click(); });
    },
    stacked: true,
    buttons: [
      { label: 'Umbenennen', value: 'rename', cls: 'primary' },
      { label: 'Kategorie löschen', value: 'delete', cls: 'danger' },
      { label: 'Abbrechen', value: null },
    ],
  });

  if (action === 'rename') {
    name = name.trim();
    if (!name || name === cat.name) return;
    await DB.put('categories', { ...cat, name });
    toast('Umbenannt in „' + name + '“');
    show();
  } else if (action === 'delete') {
    const all = await DB.all('exercises');
    const affected = all.filter(e => (e.categories || []).includes(catId));
    const ok = await dialog({
      title: `„${cat.name}“ löschen?`,
      text: affected.length
        ? (affected.length === 1
          ? 'Die Übung darin bleibt erhalten und verliert nur diese Kategorie.'
          : `Die ${affected.length} Übungen darin bleiben erhalten und verlieren nur diese Kategorie.`) +
          ' Sie finden sie weiter unter „Alle Übungen“.'
        : 'Die Kategorie ist leer.',
      buttons: [{ label: 'Abbrechen', value: false }, { label: 'Löschen', value: true, cls: 'danger' }],
    });
    if (!ok) return;
    const changed = affected.map(e => ({ ...e, categories: e.categories.filter(c => c !== catId) }));
    if (changed.length) await DB.putAll('exercises', changed);
    await DB.del('categories', catId);
    toast('Kategorie gelöscht');
    goBack('');
  }
}

// ---------- Übungsansicht ----------

let viewPics = []; // Bild-Adressen der gerade gezeigten Übung (für die Vollbild-Ansicht)

// Text mit Absätzen; Links darin antippbar
function richText(s) {
  return esc(s).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
}

function videoLabel(url) {
  if (/youtu\.?be/i.test(url)) return 'Video auf YouTube ansehen';
  if (/instagram\.com/i.test(url)) return 'Video auf Instagram ansehen';
  return 'Video ansehen';
}

pages.uebung = {
  title: 'Übung',
  async render(id) {
    const [ex, cats] = await Promise.all([DB.get('exercises', id), allCategories()]);
    if (!ex) return `<div class="placeholder"><div class="sym">🤷</div><p>Diese Übung gibt es nicht mehr.</p></div>`;
    const catNames = (ex.categories || []).map(c => cats.find(x => x.id === c)).filter(Boolean);
    const pics = await loadImages(ex.images);
    viewPics = pics.map(p => p.url);
    const s = seasonOf(ex.season);
    const eff = EFFORTS.find(x => x.v === ex.effort) || EFFORTS[0];
    return `
      <div class="ex-head">
        <h2 class="ex-h">${esc(ex.title)}</h2>
        <button class="fav-btn ${ex.favorite ? 'on' : ''}" id="fav" aria-label="Favorit">${ex.favorite ? '★' : '☆'}</button>
      </div>
      <div class="tags">${catNames.map(c => `<span class="tag">${esc(c.sym || '📁')} ${esc(c.name)}</span>`).join('')}</div>

      <div class="facts">
        <div><span class="k">Aufbau</span><span class="v">${effortDots(ex.effort)} ${eff.label}</span></div>
        <div><span class="k">Jahreszeit</span><span class="v">${s.sym} ${s.label}</span></div>
        ${ex.minutes ? `<div><span class="k">Dauer</span><span class="v">${ex.minutes} Minuten</span></div>` : ''}
        ${ex.material ? `<div><span class="k">Material</span><span class="v">${esc(ex.material)}</span></div>` : ''}
      </div>

      ${pics.length ? `<div class="ex-pics ${pics.length === 1 ? 'single' : ''}">
          ${pics.map((p, i) => `<img src="${p.url}" alt="Bild ${i + 1}" data-i="${i}">`).join('')}
        </div>` : ''}

      ${ex.video ? `<a class="btn primary wide video-btn" href="${esc(ex.video)}" target="_blank" rel="noopener">▶ ${videoLabel(ex.video)}</a>
        <p class="hint center" id="video-offline" hidden>Ohne Internet kann das Video nicht laden.</p>` : ''}

      ${ex.text ? `<div class="ex-text">${richText(ex.text)}</div>` : ''}

      <div class="field rate-field">Wie hat es den Kindern gefallen?
        <div class="rating" id="rate">
          ${RATINGS.map(r => `<button type="button" class="rate-btn ${ex.rating === r.v ? 'on' : ''}" data-v="${r.v}" aria-label="${r.label}">
              <span>${r.sym}</span><small>${r.label}</small></button>`).join('')}
        </div>
      </div>

      <button class="btn wide" id="edit">✏️ Übung ändern</button>`;
  },
  after(id) {
    const fav = document.getElementById('fav');
    if (!fav) return;
    fav.addEventListener('click', async () => {
      const ex = await DB.get('exercises', id);
      ex.favorite = !ex.favorite;
      await DB.put('exercises', ex);
      fav.classList.toggle('on', ex.favorite);
      fav.textContent = ex.favorite ? '★' : '☆';
      toast(ex.favorite ? 'Als Favorit markiert' : 'Kein Favorit mehr', 1500);
    });
    // Bewertung direkt hier ändern (nochmal tippen = Angabe weg)
    const rate = document.getElementById('rate');
    rate.addEventListener('click', async e => {
      const b = e.target.closest('button');
      if (!b) return;
      const ex = await DB.get('exercises', id);
      const v = Number(b.dataset.v);
      ex.rating = ex.rating === v ? 0 : v;
      await DB.put('exercises', ex);
      rate.querySelectorAll('button').forEach(x => x.classList.toggle('on', Number(x.dataset.v) === ex.rating));
    });
    view.querySelectorAll('.ex-pics img').forEach(img =>
      img.addEventListener('click', () => showImageViewer(viewPics, Number(img.dataset.i))));
    const vb = view.querySelector('.video-btn');
    if (vb) vb.addEventListener('click', () => {
      if (!navigator.onLine) document.getElementById('video-offline').hidden = false;
    });
    document.getElementById('edit').addEventListener('click', () => go('aendern/' + id));
  }
};

// ---------- Suche auf der Startseite ----------

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');
}

function initSearch() {
  const input = document.getElementById('search');
  const results = document.getElementById('search-results');
  const normal = document.getElementById('start-normal');
  if (!input) return;
  let all = null;
  const run = async () => {
    const q = norm(input.value.trim());
    sessionStorage.setItem('search', input.value);
    if (!q) { results.hidden = true; normal.hidden = false; return; }
    if (!all) all = await DB.all('exercises');
    const words = q.split(/\s+/);
    const hits = sortExercises(all.filter(e => {
      const hay = norm([e.title, e.text, e.material].join(' '));
      return words.every(w => hay.includes(w));
    }));
    normal.hidden = true;
    results.hidden = false;
    results.innerHTML = hits.length
      ? `<p class="hint">${hits.length} ${hits.length === 1 ? 'Treffer' : 'Treffer'}</p><ul class="list">${hits.map(exerciseRow).join('')}</ul>`
      : `<div class="placeholder"><div class="sym">🔍</div><p>Nichts gefunden.</p></div>`;
    results.querySelectorAll('[data-ex]').forEach(b =>
      b.addEventListener('click', () => go('uebung/' + b.dataset.ex)));
  };
  input.addEventListener('input', run);
  document.getElementById('search-clear').addEventListener('click', () => { input.value = ''; run(); input.focus(); });
  // Suche bleibt stehen, wenn man aus einer Übung zurückkommt
  const saved = sessionStorage.getItem('search');
  if (saved) { input.value = saved; run(); }
}
