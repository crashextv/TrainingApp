'use strict';
// Training zusammenstellen: Aufwärmen + 2 Hauptübungen (gewürfelt) + Abschlussspiel (fester Block).
// Regel: Der Durchschnitt des Aufwands der gewürfelten Übungen darf den gewählten Wert nicht
// überschreiten (Summe ≤ Wert × Anzahl). Auch beim Neu-Würfeln einzelner Übungen.
// Markierung für die Offline-Prüfung in sw.js: build-6

const WARMUP = 'aufwaermen';
const SLOTS = [
  { key: 'warm', label: 'Aufwärmen', sym: '🔥' },
  { key: 'main1', label: 'Hauptteil 1', sym: '⚽' },
  { key: 'main2', label: 'Hauptteil 2', sym: '⚽' },
];
const HISTORY_KEEP = 6; // so viele vergangene Trainings merkt sich die App für die Abwechslung

// Von April bis September: Sommer, sonst Winter
function defaultSeason() {
  const m = new Date().getMonth() + 1;
  return m >= 4 && m <= 9 ? 'sommer' : 'winter';
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function fmtNum(x) {
  return (Math.round(x * 10) / 10).toLocaleString('de-DE');
}

const eff = e => e.effort || 1;

// ---------- Auswahl-Pools ----------

// Kandidaten für einen Platz (ohne Rücksicht auf den Aufwand)
function poolFor(slotKey, all, settings, useFocus) {
  const seasonal = all.filter(e => fitsSeason(e, settings.season));
  if (slotKey === 'warm') return seasonal.filter(e => (e.categories || []).includes(WARMUP));
  if (useFocus && settings.focus) return seasonal.filter(e => (e.categories || []).includes(settings.focus));
  // Ohne Schwerpunkt: alles, was (auch) zu einer anderen Kategorie als Aufwärmen gehört
  return seasonal.filter(e => (e.categories || []).some(c => c !== WARMUP));
}

// Gewicht für die Zufallsauswahl: Abwechslung + Favoriten
function weightOf(e, history, picked) {
  let w = 1;
  const idx = history.findIndex(h => h.ids.includes(e.id));
  if (idx === 0) w *= 0.15;          // beim letzten Training dran gewesen
  else if (idx > 0 && idx < 3) w *= 0.4;
  else if (idx >= 3) w *= 0.75;
  if (e.favorite) w *= 1.6;
  // Hauptteil möglichst aus verschiedenen Kategorien
  if (picked) {
    const cats = c => (c.categories || []).filter(x => x !== WARMUP);
    const other = cats(picked);
    if (other.length && cats(e).every(c => other.includes(c))) w *= 0.4;
  }
  return w;
}

function weightedPick(list, weight) {
  if (!list.length) return null;
  const ws = list.map(weight);
  let r = Math.random() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) {
    r -= ws[i];
    if (r <= 0) return list[i];
  }
  return list[list.length - 1];
}

// Kleinster Aufwand, mit dem sich die späteren Plätze (je ein Pool) noch füllen lassen –
// jede Übung nur einmal. Es reicht, die 3 einfachsten je Pool durchzuprobieren (max. 2 Pools).
function minCost(pools, used) {
  if (!pools.length) return 0;
  const cheapest = p => p.filter(e => !used.has(e.id)).sort((a, b) => eff(a) - eff(b)).slice(0, 3);
  const [first, ...rest] = pools;
  let best = Infinity;
  for (const e of cheapest(first)) {
    const u = new Set(used).add(e.id);
    best = Math.min(best, eff(e) + minCost(rest, u));
  }
  return best;
}

// Einen kompletten Vorschlag würfeln. pools: [warm, main1, main2] (je eine Liste)
// Liefert { picks: [e|null, ...] } oder null, wenn die Regel nicht einzuhalten ist.
function drawUnit(pools, limit, history) {
  const present = pools.map(p => p.length > 0);
  const count = present.filter(Boolean).length;
  if (!count) return { picks: [null, null, null] };
  const budget = limit * count;
  const picks = [null, null, null];
  const used = new Set();
  let sum = 0;
  for (let s = 0; s < 3; s++) {
    if (!present[s]) continue;
    // Wie viele Plätze kommen danach noch, und aus welchem Pool?
    const later = [];
    for (let t = s + 1; t < 3; t++) if (present[t]) later.push(pools[t]);
    // Nur Übungen, nach denen die restlichen Plätze noch im Rahmen gefüllt werden können
    const ok = pools[s].filter(e => {
      if (used.has(e.id)) return false;
      return sum + eff(e) + minCost(later, new Set(used).add(e.id)) <= budget;
    });
    const pick = weightedPick(ok, e => weightOf(e, history, s === 2 ? picks[1] : null));
    if (!pick) return null;
    picks[s] = pick;
    used.add(pick.id);
    sum += eff(pick);
  }
  return { picks };
}

// Vorschlag erstellen – mit Schwerpunkt, notfalls aufgefüllt
function buildUnit(all, settings, history) {
  const warm = poolFor('warm', all, settings);
  const general = poolFor('main', all, settings, false);
  const notes = [];
  let result = null;

  if (settings.focus) {
    const focus = poolFor('main', all, settings, true);
    // 1. Versuch: beide aus dem Schwerpunkt, 2.: einer, 3.: keiner
    result = drawUnit([warm, focus, focus], settings.limit, history);
    if (!result || result.picks[2] === null || result.picks[1] === null) {
      const r2 = drawUnit([warm, focus, general], settings.limit, history);
      if (r2 && r2.picks[1]) { result = r2; notes.push('focus-partly'); }
      else {
        result = drawUnit([warm, general, general], settings.limit, history);
        notes.push('focus-none');
      }
    }
  } else {
    result = drawUnit([warm, general, general], settings.limit, history);
  }
  if (!result) return { error: 'limit' };
  if (!warm.length) notes.push('no-warm');
  return { picks: result.picks, notes };
}

// Pool für das Neu-Würfeln eines einzelnen Platzes
function rerollPool(slotIndex, all, unit) {
  const settings = unit.settings;
  if (slotIndex === 0) return poolFor('warm', all, settings);
  if (settings.focus) {
    const focus = poolFor('main', all, settings, true);
    // Lässt sich aus dem Schwerpunkt noch etwas finden? Sonst allgemein.
    return { focus, general: poolFor('main', all, settings, false) };
  }
  return poolFor('main', all, settings, false);
}

// ---------- Gespeicherter Vorschlag und Verlauf ----------

async function getUnit() { return getMeta('unit'); }
async function getHistory() { return (await getMeta('history')) || []; }

// Neuer Vorschlag: Der alte zählt als "durchgeführt", wenn er von einem früheren Tag ist.
async function saveNewUnit(unit) {
  const old = await getUnit();
  if (old && old.date !== unit.date) {
    const ids = old.slots.filter(Boolean);
    if (ids.length) {
      const history = await getHistory();
      history.unshift({ date: old.date, ids });
      await setMeta('history', history.slice(0, HISTORY_KEEP));
    }
  }
  await setMeta('unit', unit);
}

// ---------- Seite ----------

let trainingState = null; // Einstellungen, die gerade auf der Seite gewählt sind

pages.training = {
  title: 'Training',
  async render() {
    const [unit, cats, all] = await Promise.all([getUnit(), allCategories(), DB.all('exercises')]);
    const s = trainingState || (unit ? { ...unit.settings } : { season: defaultSeason(), limit: 2, focus: '' });
    trainingState = s;
    const focusCats = cats.filter(c => c.id !== WARMUP);
    const open = !unit || sessionStorage.getItem('trainingSettingsOpen') === '1';

    let unitHtml = '';
    if (unit) {
      const byId = Object.fromEntries(all.map(e => [e.id, e]));
      const picks = unit.slots.map(id => (id ? byId[id] || 'deleted' : null));
      const real = picks.filter(p => p && p !== 'deleted');
      const avg = real.length ? real.reduce((a, e) => a + eff(e), 0) / real.length : 0;
      const minutes = real.reduce((a, e) => a + (e.minutes || 0), 0) + (unit.finalMinutes || 0);
      const noMin = real.filter(e => !e.minutes).length;
      const us = unit.settings;
      const focusName = us.focus ? (cats.find(c => c.id === us.focus) || {}).name : '';

      unitHtml = `
        <div class="unit-summary">
          <div class="sum-box ${avg > us.limit + 1e-9 ? 'over' : ''}">
            <span class="k">Ø Aufwand</span>
            <span class="v">${real.length ? fmtNum(avg) : '–'}</span>
            <small>höchstens ${us.limit}</small>
          </div>
          <div class="sum-box">
            <span class="k">Dauer</span>
            <span class="v">${minutes} Min.</span>
            <small>${noMin ? `${noMin} ohne Angabe` : 'gesamt'}</small>
          </div>
        </div>
        ${(unit.notes || []).map(n => `<p class="note">${noteText(n, focusName, us)}</p>`).join('')}

        <ol class="unit">
          ${SLOTS.map((slot, i) => slotCard(slot, i, picks[i])).join('')}
          <li class="slot final">
            <div class="slot-head"><span class="slot-label">🏆 Abschlussspiel</span></div>
            <div class="slot-body">
              <div class="slot-title">Freies Spiel</div>
              <div class="stepper">
                <button class="step" data-step="-5" aria-label="5 Minuten weniger">−</button>
                <span id="final-min">${unit.finalMinutes} Min.</span>
                <button class="step" data-step="5" aria-label="5 Minuten mehr">+</button>
              </div>
            </div>
          </li>
        </ol>`;
    }

    return `
      ${unit ? `<button class="settings-bar" id="toggle-settings">
          <span>${seasonOf(s.season).sym} ${s.season === 'sommer' ? 'Sommer' : 'Winter'} · Aufwand bis ${s.limit}${s.focus ? ' · ' + esc((cats.find(c => c.id === s.focus) || {}).name || '') : ''}</span>
          <span class="chev">${open ? '▴' : '▾'}</span>
        </button>` : `<p class="hint">Wählen Sie, wie das Training heute aussehen soll. Die App sucht dann passende Übungen aus.</p>`}

      <div class="settings" id="settings" ${open ? '' : 'hidden'}>
        <div class="field">Jahreszeit
          <div class="seg" id="t-season">
            ${[['sommer', '☀️', 'Sommer'], ['winter', '❄️', 'Winter']].map(([v, sym, l]) =>
              `<button class="seg-btn ${s.season === v ? 'on' : ''}" data-v="${v}"><b>${sym}</b><small>${l}</small></button>`).join('')}
          </div>
        </div>
        <div class="field">Aufbauaufwand – im Durchschnitt höchstens
          <div class="seg seg3" id="t-limit">
            ${EFFORTS.map(e => `<button class="seg-btn ${s.limit === e.v ? 'on' : ''}" data-v="${e.v}"><b>${e.v}</b><small>${e.label}</small></button>`).join('')}
          </div>
        </div>
        <div class="field">Schwerpunkt <span class="opt">(optional)</span>
          <div class="chips" id="t-focus">
            <button class="chip ${!s.focus ? 'on' : ''}" data-v="">Keiner</button>
            ${focusCats.map(c => `<button class="chip ${s.focus === c.id ? 'on' : ''}" data-v="${esc(c.id)}">${esc(c.sym || '📁')} ${esc(c.name)}</button>`).join('')}
          </div>
        </div>
        <button class="btn primary wide" id="t-go">🎲 ${unit ? 'Neuen Vorschlag würfeln' : 'Vorschlag würfeln'}</button>
        <div id="t-error" class="error" hidden></div>
      </div>

      ${unitHtml}
      ${unit ? `<button class="btn wide ghost" id="t-again">🎲 Alles neu würfeln</button>` : ''}`;
  },
  after() {
    const s = trainingState;
    const el = id => document.getElementById(id);
    const seg = (id, key, parse) => el(id).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      s[key] = parse(b.dataset.v);
      el(id).querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    });
    seg('t-season', 'season', String);
    seg('t-limit', 'limit', Number);
    seg('t-focus', 'focus', String);

    const tog = el('toggle-settings');
    if (tog) tog.addEventListener('click', () => {
      const open = el('settings').hidden;
      sessionStorage.setItem('trainingSettingsOpen', open ? '1' : '0');
      el('settings').hidden = !open;
      tog.querySelector('.chev').textContent = open ? '▴' : '▾';
    });

    el('t-go').addEventListener('click', () => createUnit({ ...s }));
    const again = el('t-again');
    if (again) again.addEventListener('click', async () => {
      const unit = await getUnit();
      createUnit({ ...unit.settings });
    });

    view.querySelectorAll('[data-reroll]').forEach(b =>
      b.addEventListener('click', e => { e.stopPropagation(); rerollSlot(Number(b.dataset.reroll)); }));
    view.querySelectorAll('[data-open]').forEach(b =>
      b.addEventListener('click', () => go('uebung/' + b.dataset.open)));
    view.querySelectorAll('[data-step]').forEach(b =>
      b.addEventListener('click', () => changeFinal(Number(b.dataset.step))));
  },
  leave() { trainingState = null; },
};

function slotCard(slot, i, e) {
  if (!e || e === 'deleted') {
    return `<li class="slot empty">
        <div class="slot-head"><span class="slot-label">${slot.sym} ${slot.label}</span>
          <button class="reroll" data-reroll="${i}">🎲 Würfeln</button></div>
        <div class="slot-body"><div class="slot-title muted">${e === 'deleted'
          ? 'Diese Übung wurde gelöscht.'
          : i === 0 ? 'Keine passende Aufwärm-Übung vorhanden.' : 'Keine passende Übung vorhanden.'}</div></div>
      </li>`;
  }
  const s = seasonOf(e.season);
  return `<li class="slot">
      <div class="slot-head"><span class="slot-label">${slot.sym} ${slot.label}</span>
        <button class="reroll" data-reroll="${i}" aria-label="${slot.label} neu würfeln">🎲 Neu</button></div>
      <button class="slot-body" data-open="${esc(e.id)}">
        <span class="slot-title">${e.favorite ? '<span class="star">★</span> ' : ''}${esc(e.title)}</span>
        <span class="ex-info">${effortDots(eff(e))} <span>Aufwand ${eff(e)}</span> <span>${s.sym}</span>
          ${e.minutes ? `<span>${e.minutes} Min.</span>` : ''}
          ${(e.images || []).length ? '<span>📷</span>' : ''}${e.video ? '<span>▶️</span>' : ''}</span>
        ${e.material ? `<span class="slot-mat">🧺 ${esc(e.material)}</span>` : ''}
      </button>
    </li>`;
}

function noteText(n, focusName, s) {
  const season = s.season === 'sommer' ? 'Sommer' : 'Winter';
  if (n === 'focus-partly') return `Nur eine passende Übung für „${esc(focusName)}“ gefunden (${season}, Aufwand bis ${s.limit}) – die zweite kommt aus einer anderen Kategorie.`;
  if (n === 'focus-none') return `Keine passende Übung für „${esc(focusName)}“ im ${season} mit Aufwand bis ${s.limit} – der Hauptteil kommt aus anderen Kategorien.`;
  if (n === 'no-warm') return `Keine Aufwärm-Übung für den ${season} vorhanden.`;
  return '';
}

async function createUnit(settings) {
  const [all, history, unit, lastFinal] = await Promise.all([DB.all('exercises'), getHistory(), getUnit(), getMeta('finalMinutes')]);
  const r = buildUnit(all, settings, history);
  const err = document.getElementById('t-error');
  if (r.error || r.picks.every(p => !p)) {
    const season = settings.season === 'sommer' ? 'Sommer' : 'Winter';
    err.textContent = r.error
      ? `Mit Aufwand ${settings.limit} lässt sich keine Einheit zusammenstellen – alle passenden Übungen sind zu aufwendig. Wählen Sie einen höheren Aufwand.`
      : `Für den ${season} gibt es noch keine passenden Übungen.`;
    err.hidden = false;
    document.getElementById('settings').hidden = false;
    return;
  }
  await saveNewUnit({
    date: todayStr(),
    settings,
    slots: r.picks.map(p => (p ? p.id : null)),
    notes: r.notes,
    finalMinutes: unit ? unit.finalMinutes : (lastFinal || 20),
  });
  sessionStorage.setItem('trainingSettingsOpen', '0');
  trainingState = null;
  await show();
}

async function rerollSlot(i) {
  const [unit, all, history] = await Promise.all([getUnit(), DB.all('exercises'), getHistory()]);
  if (!unit) return;
  const byId = Object.fromEntries(all.map(e => [e.id, e]));
  const current = unit.slots.map(id => (id ? byId[id] : null));
  const others = current.filter((e, k) => k !== i && e);
  const count = others.length + 1;
  const budget = unit.settings.limit * count - others.reduce((a, e) => a + eff(e), 0);
  const excluded = new Set(others.map(e => e.id));
  if (current[i]) excluded.add(current[i].id);
  const fits = list => list.filter(e => !excluded.has(e.id) && eff(e) <= budget);

  let pool = rerollPool(i, all, unit);
  let candidates;
  if (Array.isArray(pool)) candidates = fits(pool);
  else {
    // Mit Schwerpunkt: zuerst dort suchen, sonst allgemein
    candidates = fits(pool.focus);
    if (!candidates.length) candidates = fits(pool.general);
  }

  if (!candidates.length) {
    const anyOther = (Array.isArray(pool) ? pool : pool.general).filter(e => !excluded.has(e.id));
    toast(anyOther.length
      ? 'Keine andere Übung passt – sonst wäre der Durchschnittsaufwand zu hoch.'
      : 'Keine andere passende Übung vorhanden.', 3500);
    return;
  }
  const partner = i === 2 ? current[1] : i === 1 ? current[2] : null;
  const pick = weightedPick(candidates, e => weightOf(e, history, partner));
  unit.slots[i] = pick.id;
  await setMeta('unit', unit);
  const y = view.scrollTop;
  await show();
  view.scrollTop = y;
  const card = view.querySelectorAll('.slot')[i];
  if (card) card.classList.add('flash');
}

async function changeFinal(step) {
  const unit = await getUnit();
  if (!unit) return;
  unit.finalMinutes = Math.max(5, Math.min(60, (unit.finalMinutes || 20) + step));
  await setMeta('unit', unit);
  await setMeta('finalMinutes', unit.finalMinutes);
  const y = view.scrollTop;
  await show();
  view.scrollTop = y;
}
