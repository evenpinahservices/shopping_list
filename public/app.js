import { homeGroups, shoppingSections, urgentItems } from './lists.js';
import { normalizeIsraeliNumber, urgentMessage, smsLink } from './sms.js';

const POLL_MS = 4000;
const $ = (sel) => document.querySelector(sel);

const state = {
  items: [],
  aisles: [],
  view: 'items',
  search: '',
  editMode: false,
  passcode: localStorage.getItem('passcode') || '',
  inFlight: 0, // requests we're waiting on
  changeSeq: 0, // bumps on every local change, so a stale poll can't overwrite it
};

// ---------- Screen size ----------

// Keeps pop-ups and the recording screen inside the part of the screen you can see,
// so their buttons aren't hidden behind the keyboard (iPhones don't shrink the page for it).
const vv = window.visualViewport;
function fitScreen() {
  const zoomed = vv.scale > 1.05; // pinch zoom isn't a keyboard
  const root = document.documentElement;
  const height = zoomed ? root.clientHeight : vv.height;
  root.style.setProperty('--seen-h', `${height}px`);
  root.style.setProperty('--seen-top', `${zoomed ? 0 : vv.offsetTop}px`);
  root.classList.toggle('keyboard', root.clientHeight - height > 120);
}
if (vv) {
  vv.addEventListener('resize', fitScreen);
  vv.addEventListener('scroll', fitScreen);
  fitScreen();
}

// ---------- API ----------

async function api(method, body, query = '') {
  const res = await fetch(`/api/items${query}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-passcode': state.passcode },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    lock('Wrong passcode');
    throw new Error('Wrong passcode');
  }
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

async function refresh() {
  if (!state.passcode || state.inFlight) return;
  const seq = state.changeSeq;
  try {
    const data = await api('GET');
    if (seq !== state.changeSeq || state.inFlight) return; // a local change happened meanwhile
    state.aisles = data.aisles;
    if (JSON.stringify(data.items) !== JSON.stringify(state.items)) {
      state.items = data.items;
      render();
    }
    showApp();
  } catch (e) {
    if (e.message !== 'Wrong passcode') toast('Offline? Couldn’t refresh');
  }
}

// Apply a change locally right away, then save it. On failure, reload from the server.
async function change(ids, patch) {
  ids = [].concat(ids);
  state.changeSeq++;
  for (const it of state.items) {
    if (!ids.includes(it.id)) continue;
    if (patch.red === true && !it.red) it.redAddedAt = new Date().toISOString();
    if (patch.red === false) it.redAddedAt = null;
    if (patch.yellow === false) it.bought = false;
    Object.assign(it, patch);
  }
  render();
  await send(async () => {
    const { items } = await api('PATCH', { ids, ...patch });
    merge(items);
  });
}

async function send(fn) {
  state.inFlight++;
  try {
    await fn();
  } catch (e) {
    toast(e.message || 'Couldn’t save, please try again');
    state.inFlight--;
    state.changeSeq++;
    return refresh();
  }
  state.inFlight--;
}

function merge(updated) {
  for (const u of updated) {
    const i = state.items.findIndex((x) => x.id === u.id);
    if (i >= 0) state.items[i] = u;
    else state.items.push(u);
  }
  render();
}

// ---------- Rendering ----------

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function render() {
  renderItems();
  renderShopping();
  renderUrgent();
  renderBadges();
}

function renderItems() {
  const q = state.search.trim().toLowerCase();
  const groups = homeGroups(state.items)
    .map((g) => ({ ...g, items: q ? g.items.filter((i) => i.name.toLowerCase().includes(q)) : g.items }))
    .filter((g) => g.items.length || (state.editMode && !q));

  $('#items-list').innerHTML =
    groups
      .map(
        (g) => `
      <div class="group">
        <h2 dir="auto"${state.editMode ? ` class="tappable" data-group="${esc(g.name)}"` : ''}>${esc(g.name)}${state.editMode ? '<span class="edit-hint">Edit</span>' : ''}</h2>
        <div class="rows">
          ${g.items.map(itemRow).join('')}
          ${state.editMode ? `<button class="add-row" data-add="${esc(g.name)}">+ Add item to ${esc(g.name)}</button>` : ''}
        </div>
      </div>`,
      )
      .join('') +
    (state.editMode && !q ? `<div class="group"><div class="rows"><button class="add-row" data-add="">+ New category</button></div></div>` : '') +
    (!groups.length ? `<p class="empty">${q ? 'No items match.' : 'No items yet.'}</p>` : '');
}

// A Notes-style round checkbox. The real <input> covers a 48px tap area.
const check = (color, flag, on, label) => `
  <label class="check ${color}">
    <input type="checkbox" class="box ${color}" data-flag="${flag}" ${on ? 'checked' : ''} aria-label="${label}" />
    <span class="circle"></span>
  </label>`;

function itemRow(it) {
  const n = esc(it.name);
  return `
    <div class="row" data-id="${it.id}">
      ${check('yellow', 'yellow', it.yellow, `Shopping list: ${n}`)}
      ${check('red', 'red', it.red, `Urgent: ${n}`)}
      <span class="name${state.editMode ? ' tappable' : ''}" ${state.editMode ? 'data-edit="1"' : ''}>
        <span class="label" dir="auto">${n}</span>${state.editMode ? `<span class="sub">${esc(it.aisle)} · tap to edit</span>` : ''}
      </span>
    </div>`;
}

function renderShopping() {
  const sections = shoppingSections(state.items, state.aisles);
  const all = sections.flatMap((s) => s.items);
  const inTrolley = all.filter((i) => i.bought).length;
  $('#shop-total').textContent = all.length ? `${all.length} items${inTrolley ? ` · ${inTrolley} in trolley` : ''}` : '';
  $('#finish-shop').disabled = !inTrolley;
  $('#finish-shop').textContent = inTrolley ? `Finish shop (${inTrolley})` : 'Finish shop';
  $('#shopping-list').innerHTML = sections.length
    ? sections
        .map(
          (s) => `
      <div class="section">
        <h2><span>${esc(s.aisle)}</span><span>${s.items.length}</span></h2>
        <div class="rows">
          ${s.items
            .map(
              (it) => `
            <div class="row tappable${it.bought ? ' done' : ''}" data-id="${it.id}" data-bought="1" role="button" aria-pressed="${it.bought}">
              <span class="check yellow"><span class="circle${it.bought ? ' on' : ''}"></span></span><span class="name"><span class="label" dir="auto">${esc(it.name)}</span><span class="sub" dir="auto">${esc(it.homeGroup)}</span></span>
            </div>`,
            )
            .join('')}
        </div>
      </div>`,
        )
        .join('')
    : `<p class="empty">Nothing on the shopping list.<br/>Tick the yellow boxes on Items to add things.</p>`;
}

function renderUrgent() {
  const list = urgentItems(state.items);
  $('#urgent-total').textContent = list.length ? `${list.length} items` : '';
  $('#urgent-list').innerHTML = list.length
    ? `<p class="hint">Tap the circle when bought.</p><div class="rows">${list
        .map(
          (it) => `
        <div class="row" data-id="${it.id}">
          <button class="check red" data-unred="1" aria-label="Bought ${esc(it.name)}"><span class="circle"></span></button>
          <span class="name"><span class="label" dir="auto">${esc(it.name)}</span>${it.urgentOnly ? '' : `<span class="sub" dir="auto">${esc(it.homeGroup)}</span>`}</span>
        </div>`,
        )
        .join('')}</div>`
    : `<p class="empty">Nothing urgent.<br/>Tick the red boxes on Items for things needed ASAP.</p>`;
  $('#sms-form').hidden = !list.length;
}

function renderBadges() {
  const y = state.items.filter((i) => i.yellow).length;
  const r = state.items.filter((i) => i.red).length;
  const by = $('#badge-shopping');
  const br = $('#badge-urgent');
  by.textContent = y;
  by.hidden = !y;
  br.textContent = r;
  br.hidden = !r;
}

// Each tab remembers its own scroll position.
const scrollPos = { items: 0, shopping: 0, urgent: 0 };

function setView(view) {
  if (view === state.view) return;
  scrollPos[state.view] = window.scrollY;
  state.view = view;
  document.body.dataset.view = view;
  for (const v of ['items', 'shopping', 'urgent']) $(`#view-${v}`).hidden = v !== view;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  window.scrollTo(0, scrollPos[view]);
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2500);
}

// ---------- Passcode ----------

function lock(message = '') {
  state.passcode = '';
  localStorage.removeItem('passcode');
  $('#app').hidden = true;
  $('#fab-record').hidden = true;
  $('#lock').hidden = false;
  $('#lock-error').textContent = message;
  $('#passcode').focus();
}

function showApp() {
  $('#lock').hidden = true;
  $('#app').hidden = false;
  $('#fab-record').hidden = false;
}

$('#lock-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  state.passcode = $('#passcode').value.trim();
  localStorage.setItem('passcode', state.passcode);
  $('#lock-error').textContent = '';
  await refresh();
});

// ---------- Events ----------

// Switch on touch-down (not on release) so tabs respond instantly.
const onTab = (e) => {
  const b = e.target.closest('button[data-view]');
  if (b) setView(b.dataset.view);
};
document.querySelector('.tabs').addEventListener('pointerdown', onTab);
document.querySelector('.tabs').addEventListener('click', onTab); // keyboard / fallback

$('#search').addEventListener('input', (e) => {
  state.search = e.target.value;
  renderItems();
  window.scrollTo(0, 0); // the search box stays put when scrolled, so show the first match
});

$('#edit-toggle').addEventListener('click', () => {
  state.editMode = !state.editMode;
  $('#edit-toggle').setAttribute('aria-pressed', state.editMode);
  $('#edit-toggle').textContent = state.editMode ? 'Done' : 'Edit';
  renderItems();
});

$('#items-list').addEventListener('click', (e) => {
  const box = e.target.closest('input[data-flag]');
  const row = e.target.closest('.row');
  if (box) {
    change(Number(row.dataset.id), { [box.dataset.flag]: box.checked });
    return;
  }
  const add = e.target.closest('[data-add]');
  if (add) return openDialog(null, add.dataset.add);
  const heading = e.target.closest('[data-group]');
  if (heading) return openGroupDialog(heading.dataset.group);
  if (e.target.closest('[data-edit]')) openDialog(state.items.find((i) => i.id === Number(row.dataset.id)));
});

$('#shopping-list').addEventListener('click', (e) => {
  const row = e.target.closest('[data-bought]');
  if (!row) return;
  const it = state.items.find((i) => i.id === Number(row.dataset.id));
  change(it.id, { bought: !it.bought });
});

$('#finish-shop').addEventListener('click', () => {
  const done = state.items.filter((i) => i.yellow && i.bought);
  if (!done.length) return;
  if (!confirm(`Finish shop?\n\n${done.length} ticked item(s) will be removed from the shopping list.`)) return;
  change(
    done.map((i) => i.id),
    { yellow: false },
  );
  toast('Shop finished 🎉');
});

$('#urgent-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-unred]');
  if (!b) return;
  b.querySelector('.circle').classList.add('on'); // brief tick before it disappears
  setTimeout(() => change(Number(b.closest('.row').dataset.id), { red: false }), 250);
});

// Add something that isn't on the list yet (e.g. Doritos).
// From Shopping it's saved under a category on Items too, so it can be ticked again next time.
// From Urgent it's just a name: it lives only on the Urgent tab and is gone once bought.
// Starts on Simcha's “One off” category if there is one.
const firstGroup = () => {
  const names = homeGroups(state.items).map((g) => g.name);
  return names.find((n) => /^one[\s-]?offs?$/i.test(n.trim())) ?? names[0] ?? '';
};
$('#add-item').addEventListener('click', () => openDialog(null, firstGroup()));
$('#add-shopping').addEventListener('click', () => openDialog(null, firstGroup(), { yellow: true }));
$('#add-urgent').addEventListener('click', () => openDialog(null, '', { urgentOnly: true }));

// SMS
$('#sms-number').value = localStorage.getItem('smsNumber') || '';
$('#sms-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const number = normalizeIsraeliNumber($('#sms-number').value);
  if (!number) {
    $('#sms-error').textContent = 'Enter a number like 054-1234567 or +972 54-1234567';
    return;
  }
  $('#sms-error').textContent = '';
  localStorage.setItem('smsNumber', $('#sms-number').value.trim());
  const href = smsLink(number, urgentMessage(urgentItems(state.items)));
  window.lastSmsLink = href; // handy for testing
  window.location.href = href;
});

// ---------- Add / edit dialog ----------

const dlg = $('#item-dialog');
let editing = null; // item being edited, or null when adding
let addTo = {}; // { yellow: true } or { urgentOnly: true } when adding from the Shopping / Urgent tab

function openDialog(item, group = '', list = {}) {
  editing = item;
  addTo = list;
  $('#item-dialog-title').textContent = item
    ? 'Edit item'
    : list.yellow ? 'Add to shopping list' : list.urgentOnly ? 'Add to urgent' : group === '' ? 'New category' : 'Add item';
  if (item) group = item.homeGroup;
  $('#f-name').value = item?.name ?? '';
  $('#f-aisle').innerHTML =
    (item ? '' : '<option value="">Guess automatically</option>') +
    state.aisles.map((a) => `<option ${item?.aisle === a ? 'selected' : ''}>${esc(a)}</option>`).join('');
  const groups = homeGroups(state.items).map((g) => g.name);
  $('#f-group').innerHTML =
    groups.map((g) => `<option ${g === group ? 'selected' : ''}>${esc(g)}</option>`).join('') +
    `<option value="__new" ${group === '' ? 'selected' : ''}>New category…</option>`;
  $('#f-newgroup').value = '';
  $('#f-group-wrap').hidden = $('#f-aisle-wrap').hidden = !!list.urgentOnly;
  $('#f-newgroup-wrap').hidden = !!list.urgentOnly || $('#f-group').value !== '__new';
  $('#f-delete').hidden = !item;
  dlg.showModal();
  if (group === '' && !item && !list.urgentOnly) $('#f-newgroup').focus();
  else if (!item) $('#f-name').focus();
}

$('#f-group').addEventListener('change', () => {
  $('#f-newgroup-wrap').hidden = $('#f-group').value !== '__new';
});
$('#f-cancel').addEventListener('click', () => dlg.close());

$('#item-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#f-name').value.trim();
  if (!name) return;
  if (addTo.urgentOnly) {
    dlg.close();
    state.changeSeq++;
    await send(async () => {
      merge([(await api('POST', { name, urgentOnly: true })).item]);
      toast(`Added “${name}” to urgent`);
    });
    return;
  }
  const aisle = $('#f-aisle').value;
  const homeGroup = $('#f-group').value === '__new' ? $('#f-newgroup').value.trim() : $('#f-group').value;
  if (!homeGroup) return $('#f-newgroup').focus();
  if (editing) {
    const patch = {};
    if (name !== editing.name) patch.name = name;
    if (aisle !== editing.aisle) patch.aisle = aisle;
    const id = editing.id;
    const moved = homeGroup !== editing.homeGroup;
    dlg.close();
    if (Object.keys(patch).length) await change(id, patch);
    if (moved) {
      state.changeSeq++;
      await send(async () => merge((await api('PATCH', { id, homeGroup })).items));
      toast(`Moved to ${homeGroup}`);
    }
  } else {
    dlg.close();
    state.changeSeq++;
    await send(async () => {
      const { item } = await api('POST', { name, homeGroup, aisle: aisle || undefined, ...addTo });
      merge([item]);
      toast(`Added “${item.name}” (${item.aisle})`);
    });
  }
});

$('#f-delete').addEventListener('click', async () => {
  if (!editing || !confirm(`Delete “${editing.name}” from the list?`)) return;
  const id = editing.id;
  dlg.close();
  state.changeSeq++;
  state.items = state.items.filter((i) => i.id !== id);
  render();
  await send(() => api('DELETE', null, `?id=${id}`));
});

// ---------- Category dialog ----------

const gdlg = $('#group-dialog');
let editingGroup = null;

function openGroupDialog(name) {
  editingGroup = name;
  const groups = homeGroups(state.items);
  const i = groups.findIndex((g) => g.name === name);
  $('#g-name').value = name;
  $('#g-up').disabled = i <= 0;
  $('#g-down').disabled = i >= groups.length - 1;
  $('#g-delete').textContent = `Delete (${groups[i]?.items.length ?? 0} items)`;
  gdlg.showModal();
}

// Category changes come back as the whole list.
async function groupChange(body, query = '') {
  state.changeSeq++;
  await send(async () => {
    const { items } = await api(query ? 'DELETE' : 'PATCH', query ? null : body, query);
    state.items = items;
    render();
  });
}

$('#g-cancel').addEventListener('click', () => gdlg.close());
$('#g-up').addEventListener('click', async () => {
  await groupChange({ moveGroup: { name: editingGroup, direction: 'up' } });
  gdlg.close();
  openGroupDialog(editingGroup);
});
$('#g-down').addEventListener('click', async () => {
  await groupChange({ moveGroup: { name: editingGroup, direction: 'down' } });
  gdlg.close();
  openGroupDialog(editingGroup);
});
$('#group-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const to = $('#g-name').value.trim();
  if (!to) return;
  gdlg.close();
  if (to !== editingGroup) await groupChange({ renameGroup: { from: editingGroup, to } });
});
$('#g-delete').addEventListener('click', async () => {
  const count = state.items.filter((i) => i.homeGroup === editingGroup).length;
  if (!confirm(`Delete the category “${editingGroup}” and its ${count} item(s)?`)) return;
  gdlg.close();
  await groupChange(null, `?group=${encodeURIComponent(editingGroup)}`);
});

// ---------- Sync ----------

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refresh();
});
window.addEventListener('focus', refresh);
setInterval(() => {
  if (document.visibilityState === 'visible') refresh();
}, POLL_MS);

if (state.passcode) refresh();
else lock();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
