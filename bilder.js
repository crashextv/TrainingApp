'use strict';
// Bilder: verkleinern, speichern, anzeigen.
// Bilder liegen im Bereich "images" als { id, blob, w, h }; die Übung merkt sich nur die ids.
// Markierung für die Offline-Prüfung in sw.js: build-7

const MAX_IMAGES = 5;
const MAX_SIDE = 1600;   // längste Seite in Pixeln – reicht fürs Handy, spart viel Platz
const JPEG_QUALITY = 0.8;

// Foto aus der Galerie verkleinern -> JPEG-Blob
async function resizeImage(file) {
  let src;
  try {
    // Dreht Handyfotos automatisch richtig herum
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (e) {
    src = await new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Bild nicht lesbar')); };
      img.src = url;
    });
  }
  const w0 = src.width, h0 = src.height;
  const scale = Math.min(1, MAX_SIDE / Math.max(w0, h0));
  const w = Math.round(w0 * scale), h = Math.round(h0 * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // durchsichtige Bilder (PNG) bekommen weißen Hintergrund
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(src, 0, 0, w, h);
  if (src.close) src.close();
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', JPEG_QUALITY));
  if (!blob) throw new Error('Bild konnte nicht umgewandelt werden');
  return { blob, w, h };
}

// ---------- Vorschau-Adressen für Bilder (werden beim Seitenwechsel wieder freigegeben) ----------

let pageUrls = [];
function blobUrl(blob) {
  const u = URL.createObjectURL(blob);
  pageUrls.push(u);
  return u;
}
// show() holt sich vor jedem Seitenwechsel die alten Adressen und gibt sie danach frei
function takeUrls() {
  const old = pageUrls;
  pageUrls = [];
  return old;
}

// Bilder einer Übung laden -> [{ id, url }]
async function loadImages(ids) {
  const out = [];
  for (const id of ids || []) {
    const rec = await DB.get('images', id);
    if (rec && rec.blob) out.push({ id, blob: rec.blob, url: blobUrl(rec.blob) });
  }
  return out;
}

// ---------- Vollbild-Ansicht ----------

function showImageViewer(urls, start) {
  let i = start || 0;
  const wrap = document.createElement('div');
  wrap.className = 'viewer';
  const draw = () => {
    wrap.innerHTML = `
      <img src="${urls[i]}" alt="">
      <button class="viewer-close" aria-label="Schließen">✕</button>
      ${urls.length > 1 ? `
        <button class="viewer-nav prev" aria-label="Voriges Bild" ${i === 0 ? 'disabled' : ''}>‹</button>
        <button class="viewer-nav next" aria-label="Nächstes Bild" ${i === urls.length - 1 ? 'disabled' : ''}>›</button>
        <div class="viewer-count">${i + 1} / ${urls.length}</div>` : ''}`;
  };
  draw();
  // Zurück-Taste des Handys schließt das Bild (siehe overlayClose in app.js)
  history.pushState({ d: depth() + 1, overlay: true }, '', location.href);
  overlayClose = () => wrap.remove();
  wrap.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b && b.classList.contains('prev')) { if (i > 0) { i--; draw(); } return; }
    if (b && b.classList.contains('next')) { if (i < urls.length - 1) { i++; draw(); } return; }
    if (b || e.target === wrap) history.back();
  });
  // Wischen nach links/rechts
  let x0 = null;
  wrap.addEventListener('touchstart', e => { if (e.touches.length === 1) x0 = e.touches[0].clientX; }, { passive: true });
  wrap.addEventListener('touchend', e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (dx < -50 && i < urls.length - 1) { i++; draw(); }
    else if (dx > 50 && i > 0) { i--; draw(); }
  });
  document.body.appendChild(wrap);
}
