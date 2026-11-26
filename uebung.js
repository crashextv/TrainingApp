'use strict';
// Übung anlegen, ändern, löschen.
// Markierung für die Offline-Prüfung in sw.js: build-6
//
// Aufbau einer Übung:
// { id, title, text, categories: [ids], effort: 1|2|3,
//   season: 'sommer'|'winter'|'ganzjaehrig', minutes: Zahl|null, material,
//   video, rating: 0 (keine Angabe)|1 😕|2 🙂|3 😃, favorite, images: [], created, updated }

const SEASONS = [
  { id: 'ganzjaehrig', label: 'Ganzjährig', sym: '🔄' },
  { id: 'sommer', label: 'Nur Sommer', sym: '☀️' },
  { id: 'winter', label: 'Nur Winter', sym: '❄️' },
];
const EFFORTS = [
  { v: 1, label: 'Sofort startklar' },
  { v: 2, label: 'Etwas Aufbau' },
  { v: 3, label: 'Aufwendig' },
];
const RATINGS = [
  { v: 1, sym: '😕', label: 'Mäßig' },
  { v: 2, sym: '🙂', label: 'Gut' },
  { v: 3, sym: '😃', label: 'Super' },
];

function seasonOf(id) { return SEASONS.find(s => s.id === id) || SEASONS[0]; }

// Aufwand als Punkte: ●●○
function effortDots(v) {
  return `<span class="dots" aria-label="Aufwand ${v}">${'●'.repeat(v)}<span class="off">${'●'.repeat(3 - v)}</span></span>`;
}

// Den ersten Link aus eingefügtem Text holen (z. B. "Schau mal https://youtu.be/…")
function extractLink(s) {
  const m = String(s || '').match(/https?:\/\/\S+/);
  return m ? m[0] : '';
}

// ---------- Formular ----------

let form = null; // Zustand der gerade offenen Übung

function exerciseForm(isNew) {
  return {
    title: isNew ? 'Neue Übung' : 'Übung ändern',
    async render(id) {
      const cats = await allCategories();
      if (isNew) {
        // Vorschlag: Kommt man aus einer Kategorie, ist sie schon angehakt
        const pre = sessionStorage.getItem('preCategory');
        sessionStorage.removeItem('preCategory');
        const link = sessionStorage.getItem('sharedLink') || '';
        sessionStorage.removeItem('sharedLink');
        form = {
          id: newId(), isNew: true, title: '', text: '', categories: pre ? [pre] : [],
          effort: 0, season: 'ganzjaehrig', minutes: null, material: '', video: link,
          rating: 0, favorite: false, images: [], created: Date.now(),
          pics: [], removedImages: [],
        };
      } else {
        const ex = await DB.get('exercises', id);
        if (!ex) return `<div class="placeholder"><div class="sym">🤷</div><p>Diese Übung gibt es nicht mehr.</p></div>`;
        form = {
          ...ex, categories: [...(ex.categories || [])], isNew: false,
          // Bilder: erst beim Speichern wirklich hinzufügen/löschen
          pics: (await loadImages(ex.images)).map(p => ({ ...p, isNew: false })),
          removedImages: [],
        };
      }
      const f = form;
      return `
        <form id="ex-form" novalidate>
          <label class="field">Titel
            <input id="f-title" type="text" value="${esc(f.title)}" placeholder="z. B. Passen im Dreieck" autocomplete="off">
          </label>

          <label class="field">Beschreibung
            <textarea id="f-text" rows="6" placeholder="Hier den Text einfügen oder schreiben">${esc(f.text)}</textarea>
          </label>

          <div class="field">Bilder <span class="opt">(bis zu ${MAX_IMAGES}, optional)</span>
            <div class="pics" id="f-pics"></div>
            <label class="btn pic-add" id="f-pic-add">📷 Bild aus Galerie
              <input type="file" accept="image/*" multiple hidden id="f-pic-input">
            </label>
          </div>

          <div class="field">Kategorien <span class="opt">(eine oder mehrere)</span>
            <div class="chips" id="f-cats">${catChips(cats)}</div>
          </div>

          <div class="field">Aufbauaufwand
            <div class="seg seg3" id="f-effort">
              ${EFFORTS.map(e => `<button type="button" class="seg-btn ${f.effort === e.v ? 'on' : ''}" data-v="${e.v}">
                  <b>${e.v}</b><small>${e.label}</small></button>`).join('')}
            </div>
          </div>

          <div class="field">Jahreszeit
            <div class="seg seg3" id="f-season">
              ${SEASONS.map(s => `<button type="button" class="seg-btn ${f.season === s.id ? 'on' : ''}" data-v="${s.id}">
                  <b>${s.sym}</b><small>${s.label}</small></button>`).join('')}
            </div>
            <p class="hint">„Nur Winter“ = auch bei gefrorenem oder schlechtem Boden machbar.</p>
          </div>

          <label class="field">Dauer in Minuten
            <input id="f-minutes" type="number" inputmode="numeric" min="1" max="120" value="${f.minutes ?? ''}" placeholder="z. B. 15">
          </label>

          <label class="field">Material
            <input id="f-material" type="text" value="${esc(f.material)}" placeholder="z. B. 8 Hütchen, 1 Ball pro Kind" autocomplete="off">
          </label>

          <label class="field">Video-Link <span class="opt">(YouTube, Instagram – optional)</span>
            <input id="f-video" type="url" inputmode="url" value="${esc(f.video)}" placeholder="Link hier einfügen" autocomplete="off">
          </label>

          <div class="field">Wie hat es den Kindern gefallen? <span class="opt">(optional)</span>
            <div class="rating" id="f-rating">
              ${RATINGS.map(r => `<button type="button" class="rate-btn ${f.rating === r.v ? 'on' : ''}" data-v="${r.v}" aria-label="${r.label}">
                  <span>${r.sym}</span><small>${r.label}</small></button>`).join('')}
            </div>
          </div>

          <div id="f-error" class="error" hidden></div>
          <button type="submit" class="btn primary wide">Speichern</button>
          ${f.isNew ? '' : '<button type="button" id="f-delete" class="btn danger wide">Übung löschen</button>'}
        </form>`;
    },
    after() {
      if (!form) return;
      const el = id => document.getElementById(id);
      const text = el('f-text');
      autoGrow(text);
      text.addEventListener('input', () => autoGrow(text));

      // Bilder
      drawPics();
      el('f-pic-input').addEventListener('change', e => addPics(e.target));
      el('f-pics').addEventListener('click', e => {
        const rm = e.target.closest('[data-rm]');
        if (rm) { removePic(rm.dataset.rm); return; }
        const img = e.target.closest('[data-i]');
        if (img) showImageViewer(form.pics.map(p => p.url), Number(img.dataset.i));
      });

      // Kategorie an-/abhaken, eigene Kategorie anlegen
      el('f-cats').addEventListener('click', async e => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.add !== undefined) { await addOwnCategory(); return; }
        const id = b.dataset.id;
        const i = form.categories.indexOf(id);
        if (i >= 0) form.categories.splice(i, 1); else form.categories.push(id);
        b.classList.toggle('on', i < 0);
      });

      // Umschalter (eine Auswahl)
      const seg = (boxId, key, parse) => el(boxId).addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        form[key] = parse(b.dataset.v);
        el(boxId).querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      });
      seg('f-effort', 'effort', Number);
      seg('f-season', 'season', String);

      // Bewertung: nochmal tippen = Angabe wieder weg
      el('f-rating').addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        const v = Number(b.dataset.v);
        form.rating = form.rating === v ? 0 : v;
        el('f-rating').querySelectorAll('button').forEach(x => x.classList.toggle('on', Number(x.dataset.v) === form.rating));
      });

      // Eingefügter Text mit Link drumherum -> nur den Link behalten
      el('f-video').addEventListener('change', e => {
        const link = extractLink(e.target.value);
        if (link) e.target.value = link;
      });

      el('ex-form').addEventListener('submit', e => { e.preventDefault(); saveExercise(); });
      const del = el('f-delete');
      if (del) del.addEventListener('click', deleteExercise);
    },
    leave() { form = null; },
  };
}

pages.neu = exerciseForm(true);
pages.aendern = exerciseForm(false);

function catChips(cats) {
  return cats.map(c => `<button type="button" class="chip ${form.categories.includes(c.id) ? 'on' : ''}" data-id="${esc(c.id)}">
      ${esc(c.sym || '📁')} ${esc(c.name)}</button>`).join('') +
    `<button type="button" class="chip add" data-add>+ Eigene Kategorie</button>`;
}

// ---------- Bilder im Formular ----------

function drawPics() {
  const box = document.getElementById('f-pics');
  if (!box || !form) return;
  box.innerHTML = form.pics.map((p, i) => `<div class="pic">
      <img src="${p.url}" alt="" data-i="${i}">
      <button type="button" class="pic-rm" data-rm="${esc(p.id)}" aria-label="Bild entfernen">✕</button>
    </div>`).join('');
  document.getElementById('f-pic-add').hidden = form.pics.length >= MAX_IMAGES;
}

async function addPics(input) {
  const files = [...input.files];
  input.value = ''; // gleiche Datei später nochmal wählbar
  if (!files.length || !form) return;
  const room = MAX_IMAGES - form.pics.length;
  if (files.length > room) toast(`Es passen nur noch ${room} ${room === 1 ? 'Bild' : 'Bilder'} dazu.`, 3000);
  const add = document.getElementById('f-pic-add');
  add.classList.add('busy');
  let failed = 0;
  for (const file of files.slice(0, room)) {
    try {
      const { blob, w, h } = await resizeImage(file);
      if (!form) return; // Formular inzwischen verlassen
      form.pics.push({ id: newId(), blob, w, h, url: blobUrl(blob), isNew: true });
      drawPics();
    } catch (e) {
      failed++;
    }
  }
  add.classList.remove('busy');
  if (failed) toast(failed === 1 ? 'Ein Bild konnte nicht gelesen werden.' : `${failed} Bilder konnten nicht gelesen werden.`, 3500);
}

function removePic(id) {
  const i = form.pics.findIndex(p => p.id === id);
  if (i < 0) return;
  const [p] = form.pics.splice(i, 1);
  if (!p.isNew) form.removedImages.push(p.id);
  drawPics();
}

function autoGrow(t) {
  t.style.height = 'auto';
  t.style.height = Math.min(t.scrollHeight + 2, window.innerHeight * 0.6) + 'px';
}

async function addOwnCategory() {
  let name = '';
  const ok = await dialog({
    title: 'Eigene Kategorie',
    html: `<input id="cat-name" class="dlg-input" type="text" placeholder="z. B. Torwart" autocomplete="off">`,
    init: d => {
      const i = d.querySelector('#cat-name');
      i.focus();
      i.addEventListener('input', () => { name = i.value; });
      // Enter auf der Tastatur = "Anlegen"
      i.addEventListener('keydown', e => { if (e.key === 'Enter') d.querySelector('.btn.primary').click(); });
    },
    buttons: [{ label: 'Abbrechen', value: false }, { label: 'Anlegen', value: true, cls: 'primary' }],
  });
  name = name.trim();
  if (!ok || !name) return;
  const cats = await allCategories();
  let cat = cats.find(c => c.name.toLowerCase() === name.toLowerCase());
  if (!cat) {
    cat = { id: 'eigen-' + newId(), name, sym: '📁', fixed: false, order: 100 + cats.length };
    await DB.put('categories', cat);
  }
  if (!form) return;
  if (!form.categories.includes(cat.id)) form.categories.push(cat.id);
  document.getElementById('f-cats').innerHTML = catChips(await allCategories());
  toast(`Kategorie „${name}“ angelegt`);
}

async function saveExercise() {
  const el = id => document.getElementById(id);
  const f = form;
  f.title = el('f-title').value.trim();
  f.text = el('f-text').value.replace(/\s+$/, '');
  const min = parseInt(el('f-minutes').value, 10);
  f.minutes = min > 0 ? min : null;
  f.material = el('f-material').value.trim();
  const v = el('f-video').value.trim();
  f.video = extractLink(v) || v;

  const problems = [];
  if (!f.title) problems.push('einen Titel');
  if (!f.categories.length) problems.push('mindestens eine Kategorie');
  if (!f.effort) problems.push('den Aufbauaufwand');
  const err = el('f-error');
  if (problems.length) {
    err.textContent = 'Bitte noch angeben: ' + problems.join(', ') + '.';
    err.hidden = false;
    err.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (f.video && !/^https?:\/\//i.test(f.video)) {
    err.textContent = 'Der Video-Link sieht nicht richtig aus. Er muss mit https:// beginnen.';
    err.hidden = false;
    return;
  }

  const { isNew, pics, removedImages, ...ex } = f;
  ex.updated = Date.now();
  ex.images = pics.map(p => p.id);
  try {
    for (const p of pics.filter(p => p.isNew)) await DB.put('images', { id: p.id, blob: p.blob, w: p.w, h: p.h });
    await DB.put('exercises', ex);
  } catch (e) {
    err.textContent = 'Speichern hat nicht geklappt (Speicher voll?). Bitte ein Bild weniger versuchen.';
    err.hidden = false;
    return;
  }
  for (const id of removedImages) await DB.del('images', id);
  pics.forEach(p => { p.isNew = false; });
  toast(isNew ? `„${ex.title}“ gespeichert` : 'Änderungen gespeichert');
  goBack('');
}

async function deleteExercise() {
  const ok = await dialog({
    title: 'Übung löschen?',
    text: `„${form.title || 'Ohne Titel'}“ wird endgültig gelöscht.`,
    buttons: [{ label: 'Abbrechen', value: false }, { label: 'Löschen', value: true, cls: 'danger' }],
  });
  if (!ok || !form) return;
  await DB.del('exercises', form.id);
  for (const img of form.images || []) await DB.del('images', img);
  toast('Übung gelöscht');
  // Die Übungsansicht davor gibt es nicht mehr -> gleich zwei Seiten zurück (zur Liste)
  if (depth() >= 2) history.go(-2);
  else goBack('');
}

// Liste je Kategorie, Übungsansicht und Suche: siehe sammlung.js