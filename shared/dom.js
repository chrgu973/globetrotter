// Small DOM helpers shared by the games.

export const $ = (id) => document.getElementById(id);

/** el('button', { class: 'btn', onclick }, 'Text', child, [more children]) */
export function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return e;
}

/** JSON from localStorage, or the fallback. */
export function load(key, fallback = null) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

/** JSON to localStorage; null removes the key. */
export function store(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the game still works */
  }
}

let toastTimer;
/** Short message at the bottom (needs an element #toast). ms 0 = until hidden. */
export function toast(message, ms = 3000) {
  const t = $('toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => (t.hidden = true), ms);
}
export function hideToast() {
  clearTimeout(toastTimer);
  $('toast').hidden = true;
}

/** A labelled row of toggle buttons. options: [[value, text], ...] */
export function segField(label, options, value, onPick, enabled = true, cls = 'seg') {
  return el(
    'div',
    { class: 'field' },
    el('span', {}, label),
    el(
      'div',
      { class: cls, role: 'group', 'aria-label': label },
      options.map(([val, text]) =>
        el('button', { type: 'button', 'aria-pressed': String(val === value), disabled: !enabled, onclick: () => onPick(val) }, text),
      ),
    ),
  );
}

export const hint = (text, cls = '') => el('p', { class: `hint ${cls}` }, text);

export const bigButton = (text, onclick, cls = 'btn-primary') =>
  el('button', { class: `btn ${cls} btn-big`, type: 'button', onclick }, text);
