/* ==========================================================
   Loreto's Farm Tracker — app logic (frontend)
   Talks to the PHP + MySQL backend in /api (session login,
   one database row per record, so edits never overwrite each other).
   ========================================================== */

const COLLECTIONS = ['animals', 'feeds', 'breeding', 'health', 'finance', 'activities'];
let lastSaved = {};

async function api (file, { action, method = 'GET', body } = {}) {
  const res = await fetch('api/' + file + (action ? '?action=' + action : ''), {
    method, credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' } : { 'X-Requested-With': 'fetch' },
    body: body ? JSON.stringify(body) : undefined
  });
  let json = {};
  try { json = await res.json(); } catch (e) { /* non-JSON error page */ }
  if (!res.ok) { const err = new Error(json.error || 'Server not reachable'); err.status = res.status; throw err; }
  return json;
}

function snapshotOf (data) {
  const s = {};
  COLLECTIONS.forEach(c => {
    s[c] = {};
    (data[c] || []).forEach(r => { s[c][r.id] = JSON.stringify(r, Object.keys(r).sort()); });
  });
  return s;
}
lastSaved = snapshotOf({});

function setSyncStatus (state, label) {
  ['syncStatus', 'syncStatusMobile'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('online', 'offline', 'error');
    el.classList.add(state);
  });
  const text = document.getElementById('syncStatusText');
  if (text) text.textContent = label;
}

const Persist = {
  async load () {
    try {
      const d = await api('data.php');
      lastSaved = snapshotOf(d);
      setSyncStatus('online', 'Connected to server');
      return d;
    } catch (e) {
      if (e.status === 401) showAuthScreen();
      setSyncStatus('error', 'Server unreachable');
      return null;
    }
  },
  async save (data) {
    const cur = snapshotOf(data);
    const upserts = [], deletes = [];
    COLLECTIONS.forEach(c => {
      (data[c] || []).forEach(r => { if (lastSaved[c][r.id] !== cur[c][r.id]) upserts.push({ c, r }); });
      Object.keys(lastSaved[c]).forEach(id => { if (!(id in cur[c])) deletes.push({ c, id }); });
    });
    if (!upserts.length && !deletes.length) return;
    try {
      await api('data.php', { action: 'sync', method: 'POST', body: { upserts, deletes } });
      lastSaved = cur;
      setSyncStatus('online', 'Saved to server');
    } catch (e) {
      toast(e.message || 'Save failed');
      setSyncStatus('error', 'Save failed');
      const fresh = await this.load(); // roll the screen back to what the server really has
      if (fresh) { DATA = { ...emptyData(), ...fresh }; renderAll(); }
    }
  },
  /* Pick up changes made on other phones/PCs every 15 seconds. */
  poll (onChange) {
    setInterval(async () => {
      if (document.hidden || overlay.classList.contains('open')) return;
      try {
        const d = await api('data.php');
        const s = snapshotOf(d);
        if (JSON.stringify(s) !== JSON.stringify(lastSaved)) { lastSaved = s; onChange(d); }
      } catch (e) { if (e.status === 401) showAuthScreen(); }
    }, 15000);
  }
};

function emptyData () {
  return { animals: [], feeds: [], breeding: [], health: [], finance: [], activities: [] };
}

let DATA = emptyData();

function uid () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

function fmtMoney (n) {
  const v = Number(n) || 0;
  // "NGN" is used instead of the ₦ glyph because many web fonts
  // (IBM Plex Mono, Fraunces, etc.) do not include U+20A6, which caused
  // amounts to appear as "N0" on some devices. Grouping stays en-NG style.
  return '₱' + v.toLocaleString('en-PH', { maximumFractionDigits: 2 });
}
function fmtDate (d) {
  if (!d) return '—';
  const dt = new Date(d + 'T00:00:00');
  if (isNaN(dt)) return d;
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}
function localISO (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function todayISO () { return localISO(new Date()); }

async function persist () { await Persist.save(DATA); }

/* ============ TOAST ============ */
let toastTimer = null;
function toast (msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

/* ============ NAVIGATION ============ */
function showView (view) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-tag').forEach(b => b.classList.remove('active'));
  const target = document.getElementById('view-' + view);
  if (target) target.classList.add('active');
  const btn = document.querySelector(`.nav-tag[data-view="${view}"]`);
  if (btn) btn.classList.add('active');
  closeSidebar();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function openSidebar () {
  document.getElementById('sidebar').classList.add('open');
  document.getElementById('sidebarOverlay').classList.add('open');
  document.getElementById('menuToggle').setAttribute('aria-expanded', 'true');
}
function closeSidebar () {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarOverlay').classList.remove('open');
  document.getElementById('menuToggle').setAttribute('aria-expanded', 'false');
}

const GESTATION = { Cattle: 283, Goat: 150, Sheep: 147, Pig: 114, Poultry: 21 }; // days

/* ============ FORM DEFINITIONS ============ */
const FORM_DEFS = {
  animal: {
    title: 'Add Animal',
    collection: 'animals',
    fields: [
      { key: 'tag', label: 'Ear Tag / ID', type: 'text', required: true, placeholder: 'e.g. CW-014' },
      { key: 'species', label: 'Species', type: 'select', options: ['Cattle', 'Goat', 'Sheep', 'Pig', 'Poultry', 'Other'], required: true },
      { key: 'breed', label: 'Breed', type: 'text', placeholder: 'e.g. Boer' },
      { key: 'sex', label: 'Sex', type: 'select', options: ['Female', 'Male'] },
      { key: 'dob', label: 'Date of Birth', type: 'date' },
      { key: 'status', label: 'Status', type: 'select', options: ['Active', 'Sold', 'Deceased'], default: 'Active' },
      { key: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Optional' }
    ]
  },
  feed: {
    title: 'Add Feed',
    collection: 'feeds',
    fields: [
      { key: 'name', label: 'Feed Name', type: 'text', required: true, placeholder: 'e.g. Maize Bran' },
      { key: 'type', label: 'Type', type: 'select', options: ['Grain', 'Hay', 'Concentrate', 'Supplement', 'Other'] },
      { key: 'quantity', label: 'Quantity', type: 'number', required: true, placeholder: '0' },
      { key: 'unit', label: 'Unit', type: 'select', options: ['kg', 'bags', 'bales', 'litres'] },
      { key: 'reorderLevel', label: 'Reorder Level', type: 'number', placeholder: '0' },
      { key: 'lastRestocked', label: 'Last Restocked', type: 'date' }
    ]
  },
  breeding: {
    title: 'Add Breeding Record',
    collection: 'breeding',
    fields: [
      { key: 'damTag', label: 'Dam Tag (female)', type: 'animalTag', sex: 'Female', required: true },
      { key: 'sireTag', label: 'Sire Tag (male)', type: 'animalTag', sex: 'Male' },
      { key: 'breedDate', label: 'Breeding Date', type: 'date' },
      { key: 'expectedDate', label: 'Estimated Farrowing / Birth Date (auto-calculated)', type: 'date' },
      { key: 'status', label: 'Status', type: 'select', options: ['Ongoing', 'Completed', 'Failed'], default: 'Ongoing' },
      { key: 'offspringCount', label: 'Offspring Count', type: 'number', placeholder: '0' }
    ]
  },
  health: {
    title: 'Add Health / Mortality Entry',
    collection: 'health',
    fields: [
      { key: 'animalTag', label: 'Animal Tag', type: 'animalTag', required: true },
      { key: 'type', label: 'Type', type: 'select', options: ['Vaccination', 'Treatment', 'Mortality'], required: true },
      { key: 'description', label: 'Description', type: 'text', placeholder: 'e.g. Newcastle vaccine' },
      { key: 'date', label: 'Date', type: 'date', default: todayISO() },
      { key: 'cost', label: 'Cost', type: 'number', placeholder: '0' }
    ]
  },
  finance: {
    title: 'Add Transaction',
    collection: 'finance',
    fields: [
      { key: 'date', label: 'Date', type: 'date', default: todayISO() },
      { key: 'type', label: 'Type', type: 'select', options: ['Capital', 'Expense', 'Sale'], required: true },
      { key: 'category', label: 'Category', type: 'text', placeholder: 'e.g. Feed, Vet, Livestock sale' },
      { key: 'animalTag', label: 'Animal sold (optional — marks it Sold)', type: 'animalTag' },
      { key: 'description', label: 'Description', type: 'text' },
      { key: 'amount', label: 'Amount', type: 'number', required: true, placeholder: '0' }
    ]
  },
  activity: {
    title: 'Add Daily Task',
    collection: 'activities',
    fields: [
      { key: 'date', label: 'Date', type: 'date', default: todayISO() },
      { key: 'task', label: 'Task', type: 'text', required: true, placeholder: 'e.g. Deworm goats, pen 2' },
      { key: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Optional' }
    ]
  }
};

/* ============ MODAL ============ */
const overlay = document.getElementById('modalOverlay');
const modalTitle = document.getElementById('modalTitle');
const modalForm = document.getElementById('modalForm');
let editingContext = null; // { formKey, id }

function openForm (formKey, existing = null) {
  const def = FORM_DEFS[formKey];
  editingContext = { formKey, id: existing ? existing.id : null };
  modalTitle.textContent = existing ? 'Edit Entry' : def.title;
  modalForm.innerHTML = '';

  def.fields.forEach(f => {
    const wrap = document.createElement('div');
    wrap.className = 'field';
    const label = document.createElement('label');
    label.textContent = f.label + (f.required ? ' *' : '');
    label.setAttribute('for', 'f_' + f.key);
    wrap.appendChild(label);

    let input;
    const currentVal = existing ? existing[f.key] : (f.default !== undefined ? f.default : '');

    if (f.type === 'animalTag' && DATA.animals.length) {
      input = document.createElement('select');
      const blank = document.createElement('option');
      blank.value = ''; blank.textContent = f.required ? '— choose animal —' : '— none —';
      input.appendChild(blank);
      DATA.animals
        .filter(a => a.tag === currentVal || ((a.status || 'Active') === 'Active' && (!f.sex || !a.sex || a.sex === f.sex)))
        .forEach(a => {
          const o = document.createElement('option');
          o.value = a.tag; o.textContent = a.tag + (a.species ? ' · ' + a.species : '');
          if (a.tag === currentVal) o.selected = true;
          input.appendChild(o);
        });
    } else if (f.type === 'select') {
      input = document.createElement('select');
      f.options.forEach(opt => {
        const o = document.createElement('option');
        o.value = opt; o.textContent = opt;
        if (opt === currentVal) o.selected = true;
        input.appendChild(o);
      });
    } else if (f.type === 'textarea') {
      input = document.createElement('textarea');
      input.value = currentVal || '';
      input.placeholder = f.placeholder || '';
    } else {
      input = document.createElement('input');
      input.type = f.type === 'animalTag' ? 'text' : f.type;
      input.value = currentVal || '';
      if (f.placeholder) input.placeholder = f.placeholder;
      if (f.type === 'number') input.step = 'any';
    }
    input.id = 'f_' + f.key;
    input.name = f.key;
    if (f.required) input.required = true;
    wrap.appendChild(input);
    modalForm.appendChild(wrap);
  });

  const actions = document.createElement('div');
  actions.className = 'form-actions';
  actions.innerHTML = `
    <button type="button" class="btn-cancel" id="formCancel">Cancel</button>
    <button type="submit" class="btn-primary">${existing ? 'Save Changes' : 'Save'}</button>
  `;
  modalForm.appendChild(actions);

  if (formKey === 'breeding') {
    const bd = document.getElementById('f_breedDate'), ed = document.getElementById('f_expectedDate'), dm = document.getElementById('f_damTag');
    if (ed.value) ed.dataset.touched = '1';
    ed.addEventListener('input', () => { ed.dataset.touched = '1'; });
    const autofill = () => {
      const a = DATA.animals.find(x => x.tag === dm.value);
      const days = a && GESTATION[a.species];
      if (days && bd.value && !ed.dataset.touched) {
        const d = new Date(bd.value + 'T00:00:00');
        d.setDate(d.getDate() + days);
        ed.value = localISO(d);
        ed.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const label = modalForm.querySelector('label[for="f_expectedDate"]');
      if (label) label.textContent = a && a.species === 'Pig' ? 'Estimated Farrowing Date (114 days after breeding)' : 'Estimated Birth / Due Date';
    };
    bd.addEventListener('change', autofill);
    dm.addEventListener('change', () => { ed.dataset.touched = ''; autofill(); });
    autofill();
  }
  overlay.classList.add('open');
  document.getElementById('formCancel').addEventListener('click', closeForm);
  setTimeout(() => { const first = modalForm.querySelector('input,select,textarea'); if (first) first.focus(); }, 50);
}

function closeForm () {
  overlay.classList.remove('open');
  modalForm.innerHTML = '';
  editingContext = null;
}

document.getElementById('modalClose').addEventListener('click', closeForm);
overlay.addEventListener('click', e => { if (e.target === overlay) closeForm(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && overlay.classList.contains('open')) closeForm(); });

function validateRecord (formKey, r, id) {
  if (formKey === 'animal') {
    r.tag = (r.tag || '').trim();
    if (!r.tag) return 'Ear tag is required';
    if (DATA.animals.some(a => a.id !== id && (a.tag || '').toLowerCase() === r.tag.toLowerCase())) return 'That ear tag is already used';
  }
  if (formKey === 'finance' && !(r.amount > 0)) return 'Amount must be more than 0';
  if (formKey === 'finance' && !['Capital', 'Expense', 'Sale'].includes(r.type)) return 'Choose Capital, Expense or Sale';
  if (formKey === 'health' && r.cost < 0) return 'Cost cannot be negative';
  if (formKey === 'feed' && (r.quantity < 0 || r.reorderLevel < 0)) return 'Quantities cannot be negative';
  if (formKey === 'breeding') {
    if (r.sireTag && r.sireTag === r.damTag) return 'Dam and sire cannot be the same animal';
    if (r.breedDate && r.expectedDate && r.expectedDate < r.breedDate) return 'Expected date is before the breeding date';
  }
  return null;
}

function syncLinks (formKey, r, old) {
  const animal = tag => DATA.animals.find(a => a.tag === tag);
  if (formKey === 'health' && r.type === 'Mortality') { const a = animal(r.animalTag); if (a) a.status = 'Deceased'; }
  if (formKey === 'finance' && r.type === 'Sale' && r.animalTag) { const a = animal(r.animalTag); if (a) a.status = 'Sold'; }
  if (formKey === 'animal' && old && old.tag !== r.tag) { // keep references in step when a tag is renamed
    DATA.breeding.forEach(b => { if (b.damTag === old.tag) b.damTag = r.tag; if (b.sireTag === old.tag) b.sireTag = r.tag; });
    DATA.health.forEach(h => { if (h.animalTag === old.tag) h.animalTag = r.tag; });
    DATA.finance.forEach(t => { if (t.animalTag === old.tag) t.animalTag = r.tag; });
  }
}

modalForm.addEventListener('submit', async e => {
  e.preventDefault();
  const { formKey, id } = editingContext;
  const def = FORM_DEFS[formKey];
  const record = {};
  def.fields.forEach(f => {
    const el = document.getElementById('f_' + f.key);
    record[f.key] = f.type === 'number' ? (el.value === '' ? 0 : Number(el.value)) : el.value;
  });

  const err = validateRecord(formKey, record, id);
  if (err) { toast(err); return; }
  const list = DATA[def.collection];
  const oldRec = id ? list.find(r => r.id === id) : null;
  if (id) {
    const idx = list.findIndex(r => r.id === id);
    if (idx > -1) list[idx] = { ...list[idx], ...record };
    toast('Entry updated');
  } else {
    record.id = uid();
    if (formKey === 'activity') record.done = false;
    list.push(record);
    toast('Entry added');
  }
  syncLinks(formKey, record, oldRec);
  await persist();
  renderAll();
  closeForm();
});

document.querySelectorAll('[data-open-form]').forEach(btn => {
  btn.addEventListener('click', () => openForm(btn.getAttribute('data-open-form')));
});

/* ============ DELETE ============ */
async function deleteRecord (collection, id) {
  DATA[collection] = DATA[collection].filter(r => r.id !== id);
  await persist();
  renderAll();
  toast('Entry removed');
}

/* ============ RENDER: ANIMALS ============ */
function animalAge (dob) {
  if (!dob) return 'Age not set';
  const birth = new Date(dob + 'T00:00:00');
  if (Number.isNaN(birth.getTime())) return 'Age not set';
  const now = new Date();
  let years = now.getFullYear() - birth.getFullYear();
  let months = now.getMonth() - birth.getMonth();
  if (now.getDate() < birth.getDate()) months--;
  if (months < 0) { years--; months += 12; }
  if (years < 1) return `${Math.max(0, months)} month${months === 1 ? '' : 's'} old`;
  return `${years} year${years === 1 ? '' : 's'} old`;
}

function renderAnimals () {
  const tbody = document.querySelector('#animalsTable tbody');
  const cards = document.getElementById('animalCards');
  const search = (document.getElementById('animalSearch').value || '').toLowerCase();
  const statusFilter = document.getElementById('animalFilterStatus').value;
  const all = DATA.animals;
  const rows = all.filter(a => {
    const matchesSearch = !search || [a.tag, a.species, a.breed, a.sex, a.notes].join(' ').toLowerCase().includes(search);
    const matchesStatus = !statusFilter || a.status === statusFilter;
    return matchesSearch && matchesStatus;
  });
  const count = (status) => all.filter(a => (a.status || 'Active') === status).length;
  document.getElementById('animalTotal').textContent = all.length;
  document.getElementById('animalActive').textContent = count('Active');
  document.getElementById('animalSold').textContent = count('Sold');
  document.getElementById('animalHealthAlerts').textContent = DATA.health.length;
  tbody.innerHTML = '';
  cards.innerHTML = '';
  document.getElementById('animalsEmpty').style.display = rows.length ? 'none' : 'block';
  document.getElementById('animalsEmptyMobile').style.display = rows.length ? 'none' : 'block';
  rows.forEach(a => {
    const status = a.status || 'Active';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${escapeHtml(a.tag)}</strong></td>
      <td>${escapeHtml(a.species || '—')}</td>
      <td>${escapeHtml(a.breed || '—')}</td>
      <td>${escapeHtml(a.sex || '—')}</td>
      <td>${fmtDate(a.dob)}</td>
      <td><span class="badge ${status}">${status}</span></td>
      <td>${escapeHtml(a.notes || '—')}</td>
      <td><div class="row-actions">
        <button class="icon-btn" data-edit="${a.id}" title="Edit" aria-label="Edit ${escapeHtml(a.tag)}">✎</button>
        <button class="icon-btn" data-del="${a.id}" title="Delete" aria-label="Delete ${escapeHtml(a.tag)}">🗑</button>
      </div></td>`;
    tbody.appendChild(tr);

    const card = document.createElement('article');
    card.className = 'animal-record-card';
    const speciesIcon = ({ cattle: '🐄', cow: '🐄', goat: '🐐', sheep: '🐑', pig: '🐖', chicken: '🐓', horse: '🐎', carabao: '🐃' }[(a.species || '').toLowerCase()] || '🐾');
    card.innerHTML = `
      <div class="animal-card-top">
        <span class="animal-tag">${speciesIcon} <b>${escapeHtml(a.tag)}</b></span>
        <span class="badge ${status}">${escapeHtml(status)}</span>
      </div>
      <div class="animal-card-main">
        <div class="animal-avatar" aria-hidden="true">${speciesIcon}</div>
        <div class="animal-card-info">
          <h3>${escapeHtml([a.species, a.breed].filter(Boolean).join(' · ') || 'Animal')}</h3>
          <p>${escapeHtml(a.sex || 'Sex not set')} <span>•</span> ${escapeHtml(animalAge(a.dob))}</p>
          <small>DOB: ${fmtDate(a.dob)}</small>
        </div>
      </div>
      ${a.notes ? `<p class="animal-card-notes">${escapeHtml(a.notes)}</p>` : ''}
      <div class="animal-card-actions">
        <button class="animal-detail-btn" type="button" data-edit="${a.id}">View / Edit details <span aria-hidden="true">→</span></button>
        <button class="icon-btn" type="button" data-del="${a.id}" title="Delete" aria-label="Delete ${escapeHtml(a.tag)}">🗑</button>
      </div>`;
    cards.appendChild(card);
  });
  [tbody, cards].forEach(container => {
    container.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
      const rec = DATA.animals.find(a => a.id === b.getAttribute('data-edit'));
      if (rec) openForm('animal', rec);
    }));
    container.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      const rec = DATA.animals.find(a => a.id === b.getAttribute('data-del'));
      if (!rec) return;
      const n = DATA.breeding.filter(x => x.damTag === rec.tag || x.sireTag === rec.tag).length
        + DATA.health.filter(x => x.animalTag === rec.tag).length + DATA.finance.filter(x => x.animalTag === rec.tag).length;
      const msg = n ? `${rec.tag} has ${n} linked breeding/health/finance record(s) that will stay in the books. Remove anyway?` : 'Remove this animal record?';
      if (confirm(msg)) deleteRecord('animals', rec.id);
    }));
  });
}

/* ============ RENDER: FEEDS ============ */
function renderFeeds () {
  const tbody = document.querySelector('#feedsTable tbody');
  tbody.innerHTML = '';
  document.getElementById('feedsEmpty').style.display = DATA.feeds.length ? 'none' : 'block';
  DATA.feeds.forEach(f => {
    const low = Number(f.quantity) <= Number(f.reorderLevel || 0);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${escapeHtml(f.name)}</strong></td>
      <td>${escapeHtml(f.type || '—')}</td>
      <td>${f.quantity} ${escapeHtml(f.unit || '')}</td>
      <td>${f.reorderLevel || 0} ${escapeHtml(f.unit || '')}</td>
      <td>${fmtDate(f.lastRestocked)}</td>
      <td><span class="badge ${low ? 'Low' : 'OK'}">${low ? 'Reorder' : 'OK'}</span></td>
      <td><div class="row-actions">
        <button class="icon-btn" data-edit="${f.id}" title="Edit" aria-label="Edit">✎</button>
        <button class="icon-btn" data-del="${f.id}" title="Delete" aria-label="Delete">🗑</button>
      </div></td>`;
    tbody.appendChild(tr);
  });
  tbody.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
    const rec = DATA.feeds.find(a => a.id === b.getAttribute('data-edit'));
    openForm('feed', rec);
  }));
  tbody.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
    if (confirm('Remove this feed record?')) deleteRecord('feeds', b.getAttribute('data-del'));
  }));
}

/* ============ RENDER: BREEDING ============ */
function renderBreeding () {
  const tbody = document.querySelector('#breedingTable tbody');
  tbody.innerHTML = '';
  document.getElementById('breedingEmpty').style.display = DATA.breeding.length ? 'none' : 'block';
  DATA.breeding.forEach(r => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${escapeHtml(r.damTag)}</strong></td>
      <td>${escapeHtml(r.sireTag || '—')}</td>
      <td>${fmtDate(r.breedDate)}</td>
      <td>${fmtDate(r.expectedDate)}${(r.status || 'Ongoing') === 'Ongoing' && r.expectedDate ? `<small class="due-countdown">${Math.ceil((new Date(r.expectedDate + 'T00:00:00') - new Date(todayISO() + 'T00:00:00')) / 86400000) < 0 ? 'Overdue' : Math.ceil((new Date(r.expectedDate + 'T00:00:00') - new Date(todayISO() + 'T00:00:00')) / 86400000) + ' days left'}</small>` : ''}</td>
      <td><span class="badge ${r.status || 'Ongoing'}">${r.status || 'Ongoing'}</span></td>
      <td>${r.offspringCount || 0}</td>
      <td><div class="row-actions">
        <button class="icon-btn" data-edit="${r.id}" title="Edit" aria-label="Edit">✎</button>
        <button class="icon-btn" data-del="${r.id}" title="Delete" aria-label="Delete">🗑</button>
      </div></td>`;
    tbody.appendChild(tr);
  });
  tbody.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
    const rec = DATA.breeding.find(a => a.id === b.getAttribute('data-edit'));
    openForm('breeding', rec);
  }));
  tbody.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
    if (confirm('Remove this breeding record?')) deleteRecord('breeding', b.getAttribute('data-del'));
  }));
}

/* ============ RENDER: HEALTH ============ */
function renderHealth () {
  const tbody = document.querySelector('#healthTable tbody');
  const typeFilter = document.getElementById('healthFilterType').value;
  const rows = DATA.health.filter(h => !typeFilter || h.type === typeFilter);
  tbody.innerHTML = '';
  document.getElementById('healthEmpty').style.display = rows.length ? 'none' : 'block';
  rows.forEach(h => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${escapeHtml(h.animalTag)}</strong></td>
      <td><span class="badge ${h.type}">${h.type}</span></td>
      <td>${escapeHtml(h.description || '—')}</td>
      <td>${fmtDate(h.date)}</td>
      <td class="mono">${fmtMoney(h.cost)}</td>
      <td><div class="row-actions">
        <button class="icon-btn" data-edit="${h.id}" title="Edit" aria-label="Edit">✎</button>
        <button class="icon-btn" data-del="${h.id}" title="Delete" aria-label="Delete">🗑</button>
      </div></td>`;
    tbody.appendChild(tr);
  });
  tbody.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
    const rec = DATA.health.find(a => a.id === b.getAttribute('data-edit'));
    openForm('health', rec);
  }));
  tbody.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
    if (confirm('Remove this health record?')) deleteRecord('health', b.getAttribute('data-del'));
  }));
}

/* ============ RENDER: FINANCE ============ */
function renderFinance () {
  const tbody = document.querySelector('#financeTable tbody');
  const typeFilter = document.getElementById('financeFilterType').value;
  const rows = [...DATA.finance].filter(t => !typeFilter || t.type === typeFilter)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  tbody.innerHTML = '';
  document.getElementById('financeEmpty').style.display = rows.length ? 'none' : 'block';
  rows.forEach(t => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${fmtDate(t.date)}</td>
      <td><span class="badge ${t.type}">${t.type}</span></td>
      <td>${escapeHtml(t.category || '—')}</td>
      <td>${escapeHtml(t.description || '—')}${t.animalTag ? ' · ' + escapeHtml(t.animalTag) : ''}</td>
      <td class="mono">${fmtMoney(t.amount)}</td>
      <td><div class="row-actions">
        <button class="icon-btn" data-edit="${t.id}" title="Edit" aria-label="Edit">✎</button>
        <button class="icon-btn" data-del="${t.id}" title="Delete" aria-label="Delete">🗑</button>
      </div></td>`;
    tbody.appendChild(tr);
  });
  tbody.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
    const rec = DATA.finance.find(a => a.id === b.getAttribute('data-edit'));
    openForm('finance', rec);
  }));
  tbody.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
    if (confirm('Remove this transaction?')) deleteRecord('finance', b.getAttribute('data-del'));
  }));
}

/* ============ RENDER: ACTIVITIES ============ */
function renderActivities () {
  const list = document.getElementById('activitiesList');
  const rows = [...DATA.activities].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  list.innerHTML = '';
  document.getElementById('activitiesEmpty').style.display = rows.length ? 'none' : 'block';
  rows.forEach(t => {
    const li = document.createElement('li');
    li.className = 'task-item' + (t.done ? ' done' : '');
    li.innerHTML = `
      <input type="checkbox" ${t.done ? 'checked' : ''} data-toggle="${t.id}">
      <div class="task-body">
        <div class="task-title">${escapeHtml(t.task)}</div>
        <div class="task-meta">${fmtDate(t.date)}</div>
        ${t.notes ? `<div class="task-notes">${escapeHtml(t.notes)}</div>` : ''}
      </div>
      <div class="row-actions">
        <button class="icon-btn" data-edit="${t.id}" title="Edit" aria-label="Edit">✎</button>
        <button class="icon-btn" data-del="${t.id}" title="Delete" aria-label="Delete">🗑</button>
      </div>`;
    list.appendChild(li);
  });
  list.querySelectorAll('[data-toggle]').forEach(cb => cb.addEventListener('change', async () => {
    const rec = DATA.activities.find(a => a.id === cb.getAttribute('data-toggle'));
    rec.done = cb.checked;
    await persist();
    renderActivities();
    renderDashboard();
  }));
  list.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
    const rec = DATA.activities.find(a => a.id === b.getAttribute('data-edit'));
    openForm('activity', rec);
  }));
  list.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
    if (confirm('Remove this task?')) deleteRecord('activities', b.getAttribute('data-del'));
  }));
}

/* ============ DASHBOARD ============ */
function computeTotals () {
  const activeAnimals = DATA.animals.filter(a => a.status !== 'Sold' && a.status !== 'Deceased').length;
  const totalCapital = DATA.finance.filter(t => t.type === 'Capital').reduce((s, t) => s + Number(t.amount || 0), 0);
  const totalExpenses = DATA.finance.filter(t => t.type === 'Expense').reduce((s, t) => s + Number(t.amount || 0), 0)
    + DATA.health.reduce((s, h) => s + Number(h.cost || 0), 0);
  const totalSales = DATA.finance.filter(t => t.type === 'Sale').reduce((s, t) => s + Number(t.amount || 0), 0);
  const profit = totalSales - totalExpenses;
  const cashBalance = totalCapital + totalSales - totalExpenses;
  return { activeAnimals, totalCapital, totalExpenses, totalSales, profit, cashBalance };
}

function renderDashboard () {
  const { activeAnimals, totalCapital, totalExpenses, totalSales, profit, cashBalance } = computeTotals();
  document.getElementById('statAnimals').textContent = activeAnimals;
  document.getElementById('statAnimalsSub').textContent = `of ${DATA.animals.length} ever recorded`;
  document.getElementById('statCapital').textContent = fmtMoney(totalCapital);
  document.getElementById('statCash').textContent = fmtMoney(cashBalance);
  document.getElementById('statExpenses').textContent = fmtMoney(totalExpenses);
  document.getElementById('statSales').textContent = fmtMoney(totalSales);
  document.getElementById('statProfit').textContent = fmtMoney(profit);
  document.getElementById('statProfitSub').textContent = profit >= 0 ? 'in the black' : 'running at a loss';

  // today's tasks
  const today = todayISO();
  const tasksToday = DATA.activities.filter(a => a.date === today);
  fillMiniList('dashTasks', tasksToday, t => `<span>${escapeHtml(t.task)}</span><span class="tag ${t.done ? '' : 'warn'}">${t.done ? 'Done' : 'Pending'}</span>`, 'No tasks logged for today.');

  // feed alerts
  const lowFeeds = DATA.feeds.filter(f => Number(f.quantity) <= Number(f.reorderLevel || 0));
  fillMiniList('dashFeedAlerts', lowFeeds, f => `<span>${escapeHtml(f.name)}</span><span class="tag warn">${f.quantity} ${escapeHtml(f.unit || '')} left</span>`, 'All feed stocks are healthy.');

  // health watch — most recent 5
  const recentHealth = [...DATA.health].sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 5);
  fillMiniList('dashHealth', recentHealth, h => `<span>${escapeHtml(h.animalTag)} — ${escapeHtml(h.description || h.type)}</span><span class="tag ${h.type === 'Mortality' ? 'warn' : ''}">${fmtDate(h.date)}</span>`, 'No health events logged yet.');

  // births due within 14 days (or overdue)
  const soon = localISO(new Date(Date.now() + 14 * 864e5));
  const due = DATA.breeding.filter(b => (b.status || 'Ongoing') === 'Ongoing' && b.expectedDate && b.expectedDate <= soon)
    .sort((a, b) => a.expectedDate.localeCompare(b.expectedDate));
  fillMiniList('dashBreeding', due, b => `<span>${escapeHtml(b.damTag)} × ${escapeHtml(b.sireTag || '?')}</span><span class="tag warn">${b.expectedDate < today ? 'Overdue · ' : ''}${fmtDate(b.expectedDate)}</span>`, 'No births due in the next 14 days.');

  // species bar chart
  renderSpeciesChart();
}

function fillMiniList (elId, items, renderFn, emptyMsg) {
  const el = document.getElementById(elId);
  el.innerHTML = '';
  if (!items.length) {
    el.innerHTML = `<li class="mini-empty">${emptyMsg}</li>`;
    return;
  }
  items.forEach(item => {
    const li = document.createElement('li');
    li.innerHTML = renderFn(item);
    el.appendChild(li);
  });
}

function renderSpeciesChart () {
  const counts = {};
  DATA.animals.forEach(a => {
    if (a.status === 'Sold' || a.status === 'Deceased') return;
    const key = a.species || 'Other';
    counts[key] = (counts[key] || 0) + 1;
  });
  const el = document.getElementById('dashSpecies');
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...entries.map(e => e[1]));
  el.innerHTML = entries.length ? '' : '<p class="mini-empty">No active animals yet.</p>';
  entries.forEach(([species, count]) => {
    const row = document.createElement('div');
    row.className = 'bar-row';
    row.innerHTML = `<span>${escapeHtml(species)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${(count / max) * 100}%"></div></div>
      <span class="mono">${count}</span>`;
    el.appendChild(row);
  });
}

/* ============ REPORTS ============ */
function renderReports () {
  // monthly expense vs sales, last 6 months
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ key: localISO(d).slice(0, 7), label: d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }) });
  }
  const monthly = months.map(m => {
    const sales = DATA.finance.filter(t => t.type === 'Sale' && (t.date || '').startsWith(m.key)).reduce((s, t) => s + Number(t.amount || 0), 0);
    const expenses = DATA.finance.filter(t => t.type === 'Expense' && (t.date || '').startsWith(m.key)).reduce((s, t) => s + Number(t.amount || 0), 0)
      + DATA.health.filter(h => (h.date || '').startsWith(m.key)).reduce((s, h) => s + Number(h.cost || 0), 0);
    return { ...m, sales, expenses };
  });
  const maxVal = Math.max(1, ...monthly.flatMap(m => [m.sales, m.expenses]));
  const chart = document.getElementById('monthlyChart');
  chart.innerHTML = '';
  monthly.forEach(m => {
    const row = document.createElement('div');
    row.className = 'bar-row';
    row.innerHTML = `
      <span>${m.label}</span>
      <div class="bar-group">
        <div class="bar-track"><div class="bar-fill sales" style="width:${(m.sales / maxVal) * 100}%"></div></div>
        <div class="bar-track"><div class="bar-fill expense" style="width:${(m.expenses / maxVal) * 100}%"></div></div>
      </div>`;
    chart.appendChild(row);
  });

  // herd status chart
  const statusCounts = {};
  DATA.animals.forEach(a => { const s = a.status || 'Active'; statusCounts[s] = (statusCounts[s] || 0) + 1; });
  const statusEl = document.getElementById('statusChart');
  const maxS = Math.max(1, ...Object.values(statusCounts));
  statusEl.innerHTML = Object.keys(statusCounts).length ? '' : '<p class="mini-empty">No animals recorded yet.</p>';
  Object.entries(statusCounts).forEach(([status, count]) => {
    const row = document.createElement('div');
    row.className = 'bar-row';
    row.innerHTML = `<span>${escapeHtml(status)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${(count / maxS) * 100}%"></div></div>
      <span class="mono">${count}</span>`;
    statusEl.appendChild(row);
  });

  // health summary
  const healthCounts = { Vaccination: 0, Treatment: 0, Mortality: 0 };
  DATA.health.forEach(h => { if (healthCounts[h.type] !== undefined) healthCounts[h.type]++; });
  fillMiniList('reportHealth', Object.entries(healthCounts), ([type, count]) => `<span>${type}</span><span class="tag ${type === 'Mortality' ? 'warn' : ''}">${count}</span>`, 'No health data yet.');

  // feed reorder list
  const lowFeeds = DATA.feeds.filter(f => Number(f.quantity) <= Number(f.reorderLevel || 0));
  fillMiniList('reportFeeds', lowFeeds, f => `<span>${escapeHtml(f.name)}</span><span class="tag warn">${f.quantity} ${escapeHtml(f.unit || '')}</span>`, 'Nothing needs reordering.');
}

/* ============ EXPORT ============ */
document.getElementById('exportBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(DATA, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'loreto-farm-tracker-data.json';
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  toast('Data exported');
});

function csvCell (v) {
  const s = v === undefined || v === null ? '' : String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
document.getElementById('exportCsvBtn').addEventListener('click', () => {
  const out = [];
  COLLECTIONS.forEach(c => {
    const rows = DATA[c];
    if (!rows.length) return;
    const cols = [...new Set(rows.flatMap(r => Object.keys(r)))].filter(k => k !== 'id');
    out.push(csvCell('## ' + c), cols.map(csvCell).join(','));
    rows.forEach(r => out.push(cols.map(k => csvCell(r[k])).join(',')));
    out.push('');
  });
  const url = URL.createObjectURL(new Blob(['\ufeff' + out.join('\r\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'loreto-farm-tracker-data.csv';
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  toast('CSV exported');
});
document.getElementById('importBtn').addEventListener('click', () => document.getElementById('importFile').click());
document.getElementById('importFile').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed || typeof parsed !== 'object' || !COLLECTIONS.some(c => Array.isArray(parsed[c]))) throw new Error('bad file');
    if (!confirm('Replace ALL current farm data with this backup?')) return;
    const next = emptyData();
    COLLECTIONS.forEach(c => {
      next[c] = (Array.isArray(parsed[c]) ? parsed[c] : []).filter(r => r && typeof r === 'object').map(r => ({ ...r, id: r.id || uid() }));
    });
    DATA = next;
    await persist();
    renderAll();
    toast('Backup restored');
  } catch (err) { toast('That file is not a valid backup'); }
});

/* ============ UTIL ============ */
function escapeHtml (str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/[&<>"']/g, s => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]));
}

/* ============ RENDER ALL ============ */
function renderAll () {
  renderDashboard();
  renderAnimals();
  renderFeeds();
  renderBreeding();
  renderHealth();
  renderFinance();
  renderActivities();
  renderReports();
  document.querySelectorAll('.ledger-table').forEach(table => {
    const labels = Array.from(table.querySelectorAll('thead th')).map(th => th.textContent.trim());
    table.querySelectorAll('tbody tr').forEach(row => {
      Array.from(row.cells).forEach((cell, index) => cell.setAttribute('data-label', labels[index] || 'Actions'));
    });
  });
}

/* ============ EVENTS: nav, filters, sidebar ============ */
document.querySelectorAll('.nav-tag').forEach(btn => {
  btn.addEventListener('click', () => showView(btn.getAttribute('data-view')));
});
document.querySelectorAll('[data-goto]').forEach(btn => {
  btn.addEventListener('click', () => showView(btn.getAttribute('data-goto')));
});
document.getElementById('menuToggle').addEventListener('click', () => {
  document.getElementById('sidebar').classList.contains('open') ? closeSidebar() : openSidebar();
});
document.getElementById('sidebarOverlay').addEventListener('click', closeSidebar);

['animalSearch', 'animalFilterStatus'].forEach(id => {
  document.getElementById(id).addEventListener('input', renderAnimals);
});
document.getElementById('healthFilterType').addEventListener('change', renderHealth);
document.getElementById('financeFilterType').addEventListener('change', renderFinance);

function updateTopbarDate () {
  const el = document.getElementById('topbarDate');
  el.textContent = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' });
}

/* ============ DARK MODE ============ */
const THEME_KEY = 'loreto-theme'; // device display preference only — not farm data
const themeButtons = [
  document.getElementById('themeToggleSidebar'),
  document.getElementById('themeToggleMobile'),
  document.getElementById('themeToggleLanding')
];

function applyTheme (theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  themeButtons.forEach(btn => { if (btn) btn.textContent = theme === 'dark' ? '☀️' : '🌙'; });
}

function initTheme () {
  let saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch (e) { /* ignore */ }
  const prefersDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  applyTheme(saved || (prefersDark ? 'dark' : 'light'));
}

function toggleTheme () {
  const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
  applyTheme(next);
  try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
}

themeButtons.forEach(btn => { if (btn) btn.addEventListener('click', toggleTheme); });

/* ============ LANDING + LOGIN ============ */
const landingScreenEl = document.getElementById('landingScreen');
const authScreenEl = document.getElementById('authScreen');
const appRootEl = document.getElementById('appRoot');
const authForm = document.getElementById('authForm');
const authError = document.getElementById('authError');
const authSubmitBtn = document.getElementById('authSubmitBtn');
const authToggleModeBtn = document.getElementById('authToggleMode');
const authSubEl = document.getElementById('authSub');
const authUserLine = document.getElementById('authUserLine');

let authMode = 'signin'; // 'signin', or 'setup' for the very first owner account
let appStarted = false;
let me = null;

function setAuthMode (mode) {
  authMode = mode;
  authError.textContent = '';
  authSubEl.textContent = mode === 'setup' ? 'First time here — create the owner account for this farm.' : 'Sign in to access the farm ledger.';
  authSubmitBtn.textContent = mode === 'setup' ? 'Create Owner Account' : 'Sign In';
  authToggleModeBtn.style.display = 'none';
}

function showAuthScreen (needsSetup) {
  appStarted = false;
  appRootEl.style.display = 'none';
  landingScreenEl.classList.add('hidden');
  authScreenEl.classList.remove('hidden');
  setAuthMode(needsSetup ? 'setup' : 'signin');
}

async function proceedFromLanding () {
  landingScreenEl.classList.add('hidden');
  try {
    const s = await api('auth.php', { action: 'me' });
    me = s.user;
    if (me) startApp(); else showAuthScreen(s.needsSetup);
  } catch (e) {
    showAuthScreen(false);
    authError.textContent = 'Cannot reach the server. Check that Apache and MySQL are running.';
  }
}
document.getElementById('enterAppBtn').addEventListener('click', proceedFromLanding);

authForm.addEventListener('submit', async e => {
  e.preventDefault();
  authError.textContent = '';
  authSubmitBtn.disabled = true;
  try {
    const r = await api('auth.php', {
      action: authMode === 'setup' ? 'setup' : 'login', method: 'POST',
      body: { email: document.getElementById('authEmail').value.trim(), password: document.getElementById('authPassword').value }
    });
    me = r.user;
    document.getElementById('authPassword').value = '';
    startApp();
  } catch (err) { authError.textContent = err.message; }
  finally { authSubmitBtn.disabled = false; }
});

document.getElementById('signOutBtn').addEventListener('click', async () => {
  try { await api('auth.php', { action: 'logout', method: 'POST', body: {} }); } catch (e) { /* ignore */ }
  location.reload();
});

document.getElementById('addStaffBtn').addEventListener('click', async () => {
  const email = prompt('Staff email:');
  if (!email) return;
  const password = prompt('Temporary password (8+ characters) — tell them to keep it private:');
  if (!password) return;
  try { await api('auth.php', { action: 'adduser', method: 'POST', body: { email, password } }); toast('Staff login added'); }
  catch (e) { toast(e.message); }
});

async function startApp () {
  landingScreenEl.classList.add('hidden');
  authScreenEl.classList.add('hidden');
  appRootEl.style.display = 'grid';
  authUserLine.textContent = me ? me.email : '';
  if (appStarted) return;
  appStarted = true;

  const saved = await Persist.load();
  DATA = saved && typeof saved === 'object' ? { ...emptyData(), ...saved } : emptyData();
  updateTopbarDate();
  renderAll();
  Persist.poll(d => { DATA = { ...emptyData(), ...d }; renderAll(); });
}

/* ============ INIT ============ */
initTheme();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* ignore */ });
}
