'use strict';
// Datensicherung: die ganze Sammlung als eine Datei speichern/teilen und wieder einspielen.
// Die Datei ist JSON; Bilder stecken als Text (Base64) mit drin.
// Markierung für die Offline-Prüfung in sw.js: build-7

const BACKUP_APP = 'trainingsplaner';
const BACKUP_VERSION = 1;
const META_KEYS = ['unit', 'history', 'finalMinutes']; // Diese Einstellungen kommen mit in die Sicherung

// "1 Übung" / "3 Übungen", "1 Bild" / "2 Bilder"
const nEx = n => `${n} ${n === 1 ? 'Übung' : 'Übungen'}`;
const nImg = n => `${n} ${n === 1 ? 'Bild' : 'Bilder'}`;

function backupAgeText(ts) {
  if (!ts) return 'Noch nie gesichert';
  const days = Math.floor((Date.now() - ts) / 86400000);
  if (days <= 0) return 'Zuletzt gesichert: heute';
  if (days === 1) return 'Zuletzt gesichert: gestern';
  return `Zuletzt gesichert: vor ${days} Tagen`;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function dataUrlToBlob(url) {
  const [head, data] = String(url).split(',');
  const type = (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

function fmtSize(bytes) {
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  return (bytes / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' MB';
}

// ---------- Sicherung erstellen ----------

async function buildBackupFile() {
  const [exercises, categories, images] = await Promise.all([DB.all('exercises'), DB.all('categories'), DB.all('images')]);
  const meta = {};
  for (const k of META_KEYS) {
    const v = await getMeta(k);
    if (v !== undefined) meta[k] = v;
  }
  // Nur Bilder, die wirklich zu einer Übung gehören
  const usedIds = new Set(exercises.flatMap(e => e.images || []));
  const imgOut = [];
  for (const img of images) {
    if (!usedIds.has(img.id) || !img.blob) continue;
    imgOut.push({ id: img.id, w: img.w, h: img.h, data: await blobToDataUrl(img.blob) });
  }
  const content = {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    created: new Date().toISOString(),
    appVersion: APP_VERSION,
    categories, exercises, images: imgOut, meta,
  };
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const name = `trainingsplaner-sicherung-${stamp}.json`;
  const file = new File([JSON.stringify(content)], name, { type: 'application/json' });
  return { file, counts: { exercises: exercises.length, images: imgOut.length } };
}

async function saveBackup(mode) {
  const btns = view.querySelectorAll('.btn');
  btns.forEach(b => { b.disabled = true; });
  try {
    const { file, counts } = await buildBackupFile();
    if (mode === 'share') {
      if (!(navigator.canShare && navigator.canShare({ files: [file] }))) {
        toast('Teilen geht auf diesem Gerät nicht – bitte „Speichern“ benutzen.', 3500);
        return;
      }
      try {
        await navigator.share({ files: [file], title: 'Trainingsplaner-Sicherung' });
      } catch (e) {
        if (e && e.name === 'AbortError') return; // Teilen abgebrochen -> nicht als gesichert zählen
        throw e;
      }
    } else {
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
    await setMeta('lastBackup', Date.now());
    toast(`Gesichert: ${nEx(counts.exercises)}, ${nImg(counts.images)} (${fmtSize(file.size)})`, 3500);
    show();
  } catch (e) {
    toast('Sicherung hat nicht geklappt: ' + (e && e.message ? e.message : e), 4000);
  } finally {
    btns.forEach(b => { b.disabled = false; });
  }
}

// ---------- Sicherung einspielen ----------

async function restoreBackup(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch (e) {
    await dialog({ title: 'Datei nicht lesbar', text: 'Das ist keine Sicherungsdatei des Trainingsplaners.', buttons: [{ label: 'OK' }] });
    return;
  }
  if (!data || data.app !== BACKUP_APP || !Array.isArray(data.exercises)) {
    await dialog({ title: 'Falsche Datei', text: 'Das ist keine Sicherungsdatei des Trainingsplaners.', buttons: [{ label: 'OK' }] });
    return;
  }
  if ((data.version || 1) > BACKUP_VERSION) {
    await dialog({ title: 'Zu neue Sicherung', text: 'Diese Sicherung stammt aus einer neueren App-Version. Bitte die App zuerst aktualisieren.', buttons: [{ label: 'OK' }] });
    return;
  }

  const [nowEx, nowImg] = await Promise.all([DB.all('exercises'), DB.all('images')]);
  const when = data.created ? new Date(data.created).toLocaleDateString('de-DE') : 'unbekannt';
  const ok = await dialog({
    title: 'Sicherung einspielen?',
    html: `<p>Sicherung vom <b>${esc(when)}</b>:<br>
        ${nEx(data.exercises.length)}, ${nImg((data.images || []).length)}.</p>
      <p class="warn-text">Alles, was jetzt in der App ist (${nEx(nowEx.length)}, ${nImg(nowImg.length)}), wird dadurch <b>ersetzt</b>.</p>`,
    buttons: [{ label: 'Abbrechen', value: false }, { label: 'Einspielen', value: true, cls: 'danger' }],
  });
  if (!ok) return;

  try {
    // Erst alles vorbereiten – erst danach die alten Daten löschen
    const images = (data.images || []).map(i => ({ id: i.id, w: i.w, h: i.h, blob: dataUrlToBlob(i.data) }));
    const categories = Array.isArray(data.categories) ? data.categories : [];
    await DB.clear('exercises');
    await DB.clear('images');
    await DB.clear('categories');
    for (const k of META_KEYS) await delMeta(k);
    if (categories.length) await DB.putAll('categories', categories);
    await ensureCategories(); // feste Kategorien sind immer da
    if (images.length) await DB.putAll('images', images);
    await DB.putAll('exercises', data.exercises);
    for (const [k, v] of Object.entries(data.meta || {})) if (META_KEYS.includes(k)) await setMeta(k, v);
    sessionStorage.removeItem('search');
    toast(`Eingespielt: ${nEx(data.exercises.length)}, ${nImg(images.length)}`, 3500);
    goBack('');
  } catch (e) {
    await dialog({
      title: 'Einspielen fehlgeschlagen',
      text: 'Fehler: ' + (e && e.message ? e.message : e) + '. Bitte die Sicherung noch einmal einspielen.',
      buttons: [{ label: 'OK' }],
    });
  }
}

// ---------- Seite ----------

pages.sicherung = {
  title: 'Sicherung',
  async render() {
    const [exercises, images, last] = await Promise.all([DB.all('exercises'), DB.all('images'), getMeta('lastBackup')]);
    const canShare = !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.json', { type: 'application/json' })] }));
    return `
      <div class="status backup-state ${!last || Date.now() - last > 30 * 86400000 ? 'warn-box' : ''}">
        <b>${backupAgeText(last)}</b><br>
        In der App: ${nEx(exercises.length)}, ${nImg(images.length)}
      </div>

      <h2 class="section">Sichern</h2>
      <p class="hint">Speichert die ganze Sammlung – Übungen, Bilder, Kategorien, Favoriten und den letzten Trainingsvorschlag – in einer Datei.</p>
      ${canShare ? `<button class="btn primary wide two-line" id="b-share"><span>📤 Sicherung teilen</span><small>z. B. an Google Drive oder per Mail an Sie selbst</small></button>` : ''}
      <button class="btn ${canShare ? '' : 'primary'} wide two-line" id="b-save"><span>💾 Auf dem Handy speichern</span><small>landet im Ordner „Download“</small></button>

      <h2 class="section">Einspielen</h2>
      <p class="hint">Holt eine gespeicherte Sicherung zurück, z. B. auf einem neuen Handy. <b>Ersetzt</b> alles, was gerade in der App ist.</p>
      <label class="btn wide" id="b-restore">📥 Sicherung einspielen …
        <input type="file" accept=".json,application/json" hidden id="b-file">
      </label>

      <p class="hint center privacy">🔒 Die Daten bleiben auf Ihrem Handy. Nur wenn Sie die Datei selbst teilen, verlässt sie das Gerät.</p>`;
  },
  after() {
    const share = document.getElementById('b-share');
    if (share) share.addEventListener('click', () => saveBackup('share'));
    document.getElementById('b-save').addEventListener('click', () => saveBackup('save'));
    document.getElementById('b-file').addEventListener('change', e => restoreBackup(e.target));
  }
};
