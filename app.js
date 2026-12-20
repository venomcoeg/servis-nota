/**
 * app.js - Main application logic
 * Manajemen Servis & Nota Konter (offline-first)
 */
import {
  getProfile, saveProfile, addOrder, updateOrder, getOrder, getAllOrders, countOrders,
  generateTicketNo, exportAll, importAll, markPickedUp, getOrderByTicket, DEFAULT_PROFILE
} from './db.js';
import {
  buildReceiptText, buildEscPos, printReceipt, browserPrintText, receiptPreviewHtml,
  digitalNotaPreviewHtml, drawCode128, downloadDigitalNota, shareDigitalNota,
  formatRupiah, formatDate
} from './printer.js';
import {
  getDeviceId, computeActivationCode, verifyActivationCode, getStoredLicenseCode,
  storeLicenseCode, isLicensed, canCreateTicket, buildLicenseWaMessage, getTrialLimit,
  syncDeviceWithFirebase, recordNewTicketCreated, recordLicenseActivated
} from './license.js';

// ---------- Nota color (localStorage) ----------
const NOTA_COLOR_KEY = 'sn_nota_color';
const DEFAULT_NOTA_COLOR = '#1D4ED8';
const NOTA_COLOR_PRESETS = [
  { name: 'Biru Default', color: '#1D4ED8' },
  { name: 'Hitam Elegan', color: '#111827' },
  { name: 'Hijau Zamrud', color: '#047857' },
  { name: 'Merah Marun', color: '#B91C1C' },
  { name: 'Oranye', color: '#C2410C' },
  { name: 'Ungu', color: '#6D28D9' }
];

function normalizeHexColor(input, fallback = DEFAULT_NOTA_COLOR) {
  let c = String(input || '').trim();
  if (!c) return fallback;
  if (c[0] !== '#') c = '#' + c;
  if (/^#[0-9a-fA-F]{3}$/.test(c)) {
    c = '#' + c.slice(1).split('').map(ch => ch + ch).join('');
  }
  return /^#[0-9a-fA-F]{6}$/.test(c) ? c.toUpperCase() : fallback;
}

function getNotaColor() {
  try {
    const v = localStorage.getItem(NOTA_COLOR_KEY);
    if (v) return normalizeHexColor(v, DEFAULT_NOTA_COLOR);
  } catch { /* ignore */ }
  return normalizeHexColor(state.profile?.nota_color, DEFAULT_NOTA_COLOR);
}

function setNotaColor(color) {
  const c = normalizeHexColor(color, DEFAULT_NOTA_COLOR);
  try { localStorage.setItem(NOTA_COLOR_KEY, c); } catch { /* ignore */ }
  return c;
}

function notaTextColor(bgHex) {
  const hex = normalizeHexColor(bgHex, DEFAULT_NOTA_COLOR).slice(1);
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  // YIQ-ish perceived brightness
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 150 ? '#111827' : '#FFFFFF';
}

function applyNotaColorToUI() {
  // Sinkronkan swatch aktif jika ada di DOM
  const current = getNotaColor();
  $$('.nota-color-swatch').forEach(btn => {
    const c = normalizeHexColor(btn.dataset.color || '', '');
    const active = c && c === current;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  const picker = $('#set-nota-color-picker');
  if (picker && picker.value.toUpperCase() !== current) picker.value = current;
  const label = $('#set-nota-color-label');
  if (label) label.textContent = current;
}

// ---------- State ----------
const state = {
  screen: 'dashboard',
  orders: [],
  profile: { ...DEFAULT_PROFILE },
  filter: 'ALL',
  search: '',
  editingId: null,
  activeOrderId: null,
  deviceId: '',
  licensed: false,
  trialUsed: 0,
  trialLimit: getTrialLimit(),
  notaColor: DEFAULT_NOTA_COLOR
};

// ---------- Helpers ----------
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const fmtRp = (n) => 'Rp' + (Number(n) || 0).toLocaleString('id-ID');
const todayStr = () => {
  const d = new Date(); const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;
};
const isToday = (iso) => (iso || '').slice(0, 10) === todayStr();
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Math.random().toString(36).slice(2, 9);

function normalizePhoneToWa(phone) {
  let p = String(phone || '').replace(/[^0-9+]/g, '');
  if (p.startsWith('+')) p = p.slice(1);
  if (p.startsWith('0')) p = '62' + p.slice(1);
  // if starts with 8 (missing 0) assume indonesian
  if (p.startsWith('8')) p = '62' + p;
  return p;
}

function parseRupiahInput(val) {
  const digits = String(val || '').replace(/[^0-9]/g, '');
  return digits ? parseInt(digits, 10) : 0;
}

function formatRupiahInputValue(val) {
  const n = parseRupiahInput(val);
  if (!n) return '';
  return n.toLocaleString('id-ID');
}

function toast(msg, type = 'info') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast show ${type}`;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.className = 'toast'; }, 2600);
}

function showConfirm(message, okLabel = 'Ya', cancelLabel = 'Batal') {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `
      <div class="modal">
        <div class="modal-title">Konfirmasi</div>
        <div class="modal-body" style="white-space:pre-wrap">${escapeHtml(message)}</div>
        <div class="modal-actions">
          <button class="btn btn-muted" data-act="cancel">${escapeHtml(cancelLabel)}</button>
          <button class="btn btn-danger" data-act="ok">${escapeHtml(okLabel)}</button>
        </div>
      </div>`;
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) { wrap.remove(); resolve(false); }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'ok') { wrap.remove(); resolve(true); }
      if (act === 'cancel') { wrap.remove(); resolve(false); }
    });
    document.body.appendChild(wrap);
  });
}

function openModal(title, bodyHtml, actionsHtml = '') {
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `
    <div class="modal modal-lg">
      <div class="modal-header">
        <div class="modal-title">${escapeHtml(title)}</div>
        <button class="icon-btn" data-act="close" aria-label="Tutup">✕</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
      ${actionsHtml ? `<div class="modal-actions">${actionsHtml}</div>` : ''}
    </div>`;
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap || e.target.closest('[data-act="close"]')) wrap.remove();
  });
  document.body.appendChild(wrap);
  return wrap;
}

function statusBadge(status) {
  const map = { MASUK: 'badge-blue', PROSES: 'badge-amber', SELESAI: 'badge-green', DIAMBIL: 'badge-slate', BATAL: 'badge-red' };
  return `<span class="badge ${map[status] || 'badge-slate'}">${escapeHtml(status || '-')}</span>`;
}

// ---------- Navigation ----------
function go(screen, params = {}) {
  state.screen = screen;
  if (screen === 'form') {
    state.editingId = params.id || null;
  }
  if (screen === 'detail') {
    state.activeOrderId = params.id || null;
    state.detailFromScan = !!params.fromScan;
  } else {
    state.detailFromScan = false;
  }
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

window._go = go; // for inline handlers

// ---------- Data Loading ----------
async function refresh() {
  [state.profile, state.orders, state.deviceId] = await Promise.all([
    getProfile(),
    getAllOrders(),
    getDeviceId()
  ]);
  // Load nota color: localStorage is source of truth, fallback to profile/DB
  let storedColor = null;
  try { storedColor = localStorage.getItem(NOTA_COLOR_KEY); } catch { /* ignore */ }
  if (storedColor) {
    state.notaColor = normalizeHexColor(storedColor, DEFAULT_NOTA_COLOR);
  } else {
    state.notaColor = normalizeHexColor(state.profile?.nota_color, DEFAULT_NOTA_COLOR);
    try { localStorage.setItem(NOTA_COLOR_KEY, state.notaColor); } catch { /* ignore */ }
  }
  // Keep profile in memory aligned
  state.profile = { ...state.profile, nota_color: state.notaColor };

  state.licensed = await isLicensed(state.deviceId);
  const syncRes = await syncDeviceWithFirebase(state.deviceId, state.profile.store_name, state.orders.length);
  if (syncRes) {
    state.trialUsed = Math.max(state.orders.length, Number(syncRes.trialUsed) || 0);
    state.licensed = await isLicensed(state.deviceId);
  }
}

async function bootstrap() {
  bindGlobalEvents();
  await refresh();
  // Show lock screen only when trying to add; but also show notice on dashboard handled in render
  render();
  // Re-verify license on focus (in case activated elsewhere) - light
  window.addEventListener('focus', async () => {
    const lic = await isLicensed(state.deviceId);
    if (lic !== state.licensed) { state.licensed = lic; render(); }
  });
}

// ---------- Renderers ----------
function render() {
  renderHeader();
  renderScreen();
  renderNav();
}

function renderHeader() {
  const titles = {
    dashboard: state.profile.store_name || 'Manajemen Servis',
    form: state.editingId ? 'Edit Servis' : 'Servis Baru',
    detail: 'Detail Servis',
    settings: 'Pengaturan',
    license: 'Aktivasi Lisensi'
  };
  $('#header-title').textContent = titles[state.screen] || 'Servis';
  $('#header-sub').textContent = state.screen === 'dashboard'
    ? (state.profile.address || 'Nota & manajemen servis offline')
    : (state.profile.store_name || '');
  $('#btn-back').classList.toggle('hidden', state.screen === 'dashboard');
  $('#btn-header-settings').classList.toggle('hidden', state.screen === 'settings');
}

function renderNav() {
  $$('.nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.nav === state.screen);
  });
}

function renderScreen() {
  const root = $('#screen-root');
  switch (state.screen) {
    case 'dashboard': root.innerHTML = renderDashboard(); bindDashboard(); break;
    case 'form': root.innerHTML = renderForm(); bindForm(); break;
    case 'detail': root.innerHTML = renderDetail(); bindDetail(); break;
    case 'settings': root.innerHTML = renderSettings(); bindSettings(); break;
    case 'license': root.innerHTML = renderLicense(); bindLicense(); break;
    default: root.innerHTML = renderDashboard(); bindDashboard();
  }
}

// ---------- Dashboard ----------
function renderDashboard() {
  const orders = state.orders;
  // Omzet hari ini: gunakan picked_up_at untuk DIAMBIL agar nota lama yang diambil hari ini ikut terhitung.
  const todayDone = orders.filter(o => {
    if (o.status !== 'SELESAI' && o.status !== 'DIAMBIL') return false;
    const ref = o.status === 'DIAMBIL' ? (o.picked_up_at || o.updated_at || o.created_at) : (o.updated_at || o.created_at);
    return isToday(ref);
  });
  const omzet = todayDone.reduce((s, o) => s + (Number(o.cost) || 0), 0);
  const unitAktif = orders.filter(o => o.status === 'MASUK' || o.status === 'PROSES').length;
  const total = orders.length;
  const used = Math.max(total, state.trialUsed || 0);
  const lic = state.licensed;
  const remaining = Math.max(0, state.trialLimit - used);

  const filters = ['ALL','MASUK','PROSES','SELESAI','DIAMBIL','BATAL'];
  const filterLabels = { ALL: 'Semua', MASUK:'Masuk', PROSES:'Proses', SELESAI:'Selesai', DIAMBIL:'Diambil', BATAL:'Batal' };

  const q = state.search.trim().toLowerCase();
  let list = orders;
  if (state.filter !== 'ALL') list = list.filter(o => o.status === state.filter);
  if (q) {
    list = list.filter(o => {
      const hay = `${o.ticket_no} ${o.customer_name} ${o.customer_phone} ${o.device_model} ${o.imei || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }

  return `
    <div class="space-y-4">
      <div class="grid grid-cols-2 gap-3">
        <div class="card stat-card">
          <div class="stat-label">Omzet Hari Ini</div>
          <div class="stat-value text-emerald-600">${escapeHtml(fmtRp(omzet))}</div>
          <div class="stat-sub">${todayDone.length} nota selesai/diambil</div>
        </div>
        <div class="card stat-card">
          <div class="stat-label">Unit Aktif</div>
          <div class="stat-value text-blue-600">${unitAktif}</div>
          <div class="stat-sub">dari ${total} total nota</div>
        </div>
      </div>

      ${!lic ? `
      <div class="card license-banner" id="banner-license">
        <div class="flex items-start gap-3">
          <div class="banner-icon">🔒</div>
          <div class="flex-1 min-w-0">
            <div class="font-semibold text-amber-800">Mode Trial</div>
            <div class="text-sm text-amber-700">${remaining > 0 ? `Sisa ${remaining} dari ${state.trialLimit} nota gratis.` : `Batas ${state.trialLimit} nota gratis tercapai.`} Aktifkan lisensi untuk nota tanpa batas.</div>
          </div>
          <button class="btn btn-amber btn-sm" id="btn-go-license">Aktifkan</button>
        </div>
      </div>` : `
      <div class="card license-banner license-banner-ok">
        <div class="flex items-center gap-2 text-sm text-emerald-700">
          <span>✅</span><span class="font-medium">Lisensi aktif</span><span class="text-emerald-600">• Nota tanpa batas</span>
        </div>
      </div>`}

      <div class="card p-3">
        <div class="flex items-stretch gap-2">
          <div class="relative flex-1">
            <span class="search-icon">🔎</span>
            <input id="search-input" class="input input-search" type="search" placeholder="Cari nama, HP, tipe, atau no nota..." value="${escapeHtml(state.search)}" />
          </div>
          <button type="button" class="scan-btn" id="btn-scan" aria-label="Scan QR/Barcode nota">
            <span>📷</span><span>Scan</span>
          </button>
        </div>
      </div>

      <div class="filter-row">
        ${filters.map(f => `
          <button class="chip ${state.filter === f ? 'chip-active' : ''}" data-filter="${f}">
            ${filterLabels[f]}${f === 'ALL' ? ` <span class="chip-count">${orders.length}</span>` : ''}
          </button>
        `).join('')}
      </div>

      ${renderPickupHistory(orders, state.filter)}

      <div class="space-y-3" id="order-list">
        ${list.length === 0 ? `
          <div class="empty-state card">
            <div class="empty-icon">📋</div>
            <div class="empty-title">Belum ada nota</div>
            <div class="empty-sub">${q || state.filter !== 'ALL' ? 'Tidak ada hasil untuk filter/pencarian ini.' : 'Tekan tombol + untuk membuat nota servis pertama.'}</div>
          </div>
        ` : list.map(o => renderOrderCard(o)).join('')}
      </div>
    </div>

    <button class="fab" id="fab-add" aria-label="Tambah Servis Baru">
      <span class="fab-plus">+</span>
      <span class="fab-text">Servis Baru</span>
    </button>
  `;
}

function renderOrderCard(o) {
  const sisa = Math.max(0, (Number(o.cost)||0) - (Number(o.dp_amount)||0));
  const canPickup = o.status !== 'DIAMBIL' && o.status !== 'BATAL';
  return `
    <div class="card order-card" data-open-order="${o.id}" role="button" tabindex="0">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2 mb-1">
            <span class="ticket-no">${escapeHtml(o.ticket_no || '-')}</span>
            ${statusBadge(o.status)}
          </div>
          <div class="order-name">${escapeHtml(o.customer_name || '-')}</div>
          <div class="order-device">${escapeHtml(o.device_model || '-')}</div>
          <div class="order-issue">${escapeHtml((o.issue_desc || '').slice(0, 70))}${(o.issue_desc||'').length>70?'…':''}</div>
          ${o.picked_up_at ? `<div class="pickup-info">✅ Diambil ${escapeHtml(formatDate(o.picked_up_at))}${o.picked_up_by ? ' • ' + escapeHtml(o.picked_up_by) : ''}</div>` : ''}
        </div>
        <div class="text-right shrink-0">
          <div class="text-xs text-gray-500">${formatDate(o.created_at).split(' ')[0]}</div>
          <div class="font-semibold text-sm text-gray-800 mt-1">${fmtRp(o.cost)}</div>
          ${sisa > 0 ? `<div class="text-xs text-rose-600">Sisa ${fmtRp(sisa)}</div>` : `<div class="text-xs text-emerald-600">Lunas</div>`}
          ${canPickup ? `<button type="button" class="pickup-mini mt-2" data-mark-pickup="${o.id}">✓ Diambil</button>` : ''}
        </div>
      </div>
    </div>
  `;
}

/** Ringkasan riwayat pengambilan (dipakai saat klaim garansi). */
function renderPickupHistory(orders, filter) {
  const picked = orders
    .filter(o => o.status === 'DIAMBIL')
    .sort((a, b) => (b.picked_up_at || '').localeCompare(a.picked_up_at || ''));
  if (!picked.length) return '';
  const limit = filter === 'DIAMBIL' ? picked.length : 5;
  const rows = picked.slice(0, limit).map(o => `
    <div class="pickup-history-item">
      <div class="ph-left">
        <div class="font-semibold text-gray-800">${escapeHtml(o.ticket_no)} • ${escapeHtml(o.customer_name)}</div>
        <div class="text-gray-500">${escapeHtml(o.device_model || '-')}</div>
      </div>
      <div class="ph-right">
        <div>${escapeHtml(formatDate(o.picked_up_at))}</div>
        <div>Diambil: ${escapeHtml(o.picked_up_by || '-')}</div>
      </div>
    </div>
  `).join('');
  return `
    <div class="card pickup-history">
      <div class="flex items-center justify-between gap-2 mb-1">
        <div class="section-title">Riwayat Sudah Diambil</div>
        ${filter !== 'DIAMBIL' ? `<button class="text-xs text-blue-600 font-semibold" data-filter="DIAMBIL">Lihat semua</button>` : ''}
      </div>
      ${rows}
    </div>
  `;
}

function bindDashboard() {
  $('#btn-go-license')?.addEventListener('click', () => go('license'));
  $('#btn-scan')?.addEventListener('click', () => openScannerModal());
  $('#fab-add')?.addEventListener('click', async () => {
    const gate = canCreateTicket(state.orders.length, state.licensed);
    if (!gate.allowed) {
      showLicenseLock();
      return;
    }
    go('form');
  });
  $$('#screen-root [data-filter]').forEach(btn => {
    btn.addEventListener('click', () => { state.filter = btn.dataset.filter; render(); });
  });
  const search = $('#search-input');
  if (search) {
    search.addEventListener('input', (e) => {
      state.search = e.target.value;
      // Debounce-lite: re-render list only
      const pos = e.target.selectionStart;
      render();
      const s2 = $('#search-input');
      if (s2) { s2.focus(); s2.setSelectionRange(pos, pos); }
    });
  }
  $$('#screen-root [data-open-order]').forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-mark-pickup]')) return; // ditangani tombol cepat
      go('detail', { id: Number(el.dataset.openOrder) });
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        go('detail', { id: Number(el.dataset.openOrder) });
      }
    });
  });
  $$('#screen-root [data-mark-pickup]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const o = state.orders.find(x => x.id === Number(btn.dataset.markPickup));
      if (o) openPickupModal(o);
    });
  });
}

function showLicenseLock() {
  const used = Math.max(state.orders.length, state.trialUsed || 0);
  const wrap = openModal('Batas Trial Tercapai', `
    <div class="text-center py-2">
      <div class="text-4xl mb-3">🔒</div>
      <p class="text-gray-700 mb-2">Anda sudah membuat <strong>${used}</strong> nota (batas trial ${state.trialLimit} nota).</p>
      <p class="text-gray-600 text-sm">Data lama tetap aman dan bisa dibaca. Untuk menambah nota baru, silakan aktivasi lisensi untuk perangkat ini.</p>
      <div class="mt-4 p-3 bg-gray-50 rounded-lg text-sm">
        <div class="text-gray-500">Device ID Anda</div>
        <div class="font-mono font-bold text-lg tracking-wider text-gray-800 mt-1">${escapeHtml(state.deviceId)}</div>
      </div>
    </div>
  `, `
    <button class="btn btn-muted" data-act="close">Nanti</button>
    <button class="btn btn-primary" id="lock-go-license">Aktifkan Sekarang</button>
  `);
  wrap.querySelector('#lock-go-license')?.addEventListener('click', () => { wrap.remove(); go('license'); });
}

// ---------- Form (Add/Edit) ----------
function renderForm() {
  const editing = state.editingId ? state.orders.find(o => o.id === Number(state.editingId)) : null;
  const o = editing || {
    customer_name: '', customer_phone: '', device_model: '', imei: '', passcode: '',
    accessories: '', issue_desc: '', repair_note: '', cost: 0, dp_amount: 0, status: 'MASUK'
  };
  const isEdit = !!editing;

  return `
    <form id="service-form" class="space-y-4 pb-6" novalidate>
      <div class="card p-4 space-y-4">
        <div class="section-title">Pelanggan</div>
        <div>
          <label class="label">Nama Pelanggan <span class="req">*</span></label>
          <input class="input" name="customer_name" required maxlength="80" value="${escapeHtml(o.customer_name)}" placeholder="Contoh: Budi" />
        </div>
        <div>
          <label class="label">No. HP / WhatsApp <span class="req">*</span></label>
          <input class="input" name="customer_phone" required maxlength="20" inputmode="tel" value="${escapeHtml(o.customer_phone)}" placeholder="Contoh: 08123456789" />
          <div class="help">Otomatis dikonversi ke format 628... saat kirim WA.</div>
        </div>
      </div>

      <div class="card p-4 space-y-4">
        <div class="section-title">Perangkat</div>
        <div>
          <label class="label">Tipe HP / Perangkat <span class="req">*</span></label>
          <input class="input" name="device_model" required maxlength="80" value="${escapeHtml(o.device_model)}" placeholder="Contoh: Samsung A14" />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="label">IMEI (opsional)</label>
            <input class="input" name="imei" maxlength="40" value="${escapeHtml(o.imei || '')}" placeholder="IMEI" />
          </div>
          <div>
            <label class="label">Sandi/Pola (opsional)</label>
            <input class="input" name="passcode" maxlength="40" value="${escapeHtml(o.passcode || '')}" placeholder="PIN / Pola" />
          </div>
        </div>
        <div>
          <label class="label">Kelengkapan (opsional)</label>
          <input class="input" name="accessories" maxlength="120" value="${escapeHtml(o.accessories || '')}" placeholder="Contoh: Unit + SIM tray + case" />
        </div>
      </div>

      <div class="card p-4 space-y-4">
        <div class="section-title">Keluhan & Servis</div>
        <div>
          <label class="label">Keluhan / Kerusakan <span class="req">*</span></label>
          <textarea class="input" name="issue_desc" required rows="3" maxlength="500" placeholder="Jelaskan keluhan...">${escapeHtml(o.issue_desc || '')}</textarea>
        </div>
        <div>
          <label class="label">Catatan Teknisi (opsional)</label>
          <textarea class="input" name="repair_note" rows="2" maxlength="500" placeholder="Catatan perbaikan, sparepart, dll.">${escapeHtml(o.repair_note || '')}</textarea>
        </div>
        <div>
          <label class="label">Status</label>
          <select class="input" name="status">
            ${['MASUK','PROSES','SELESAI','DIAMBIL','BATAL'].map(s => `<option value="${s}" ${o.status===s?'selected':''}>${s}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="card p-4 space-y-4">
        <div class="section-title">Biaya</div>
        <div>
          <label class="label">Total Biaya (Rp)</label>
          <div class="input-rp-wrap">
            <span class="input-rp-prefix">Rp</span>
            <input class="input input-rp" name="cost" inputmode="numeric" value="${o.cost ? Number(o.cost).toLocaleString('id-ID') : ''}" placeholder="0" />
          </div>
        </div>
        <div>
          <label class="label">DP / Uang Muka (Rp)</label>
          <div class="input-rp-wrap">
            <span class="input-rp-prefix">Rp</span>
            <input class="input input-rp" name="dp_amount" inputmode="numeric" value="${o.dp_amount ? Number(o.dp_amount).toLocaleString('id-ID') : ''}" placeholder="0" />
          </div>
        </div>
        <div class="sisa-box">
          <span class="text-gray-600">Sisa Tagihan</span>
          <span class="sisa-value" id="sisa-preview">Rp0</span>
        </div>
      </div>

      <div class="flex gap-3 pt-2">
        <button type="button" class="btn btn-muted flex-1" id="btn-cancel-form">Batal</button>
        <button type="submit" class="btn btn-primary flex-1" id="btn-save-form">${isEdit ? 'Simpan Perubahan' : 'Simpan Nota'}</button>
      </div>
      ${isEdit ? `<div class="text-center text-xs text-gray-400">No. Nota: ${escapeHtml(editing.ticket_no || '-')}</div>` : ''}
    </form>
  `;
}

function bindForm() {
  const form = $('#service-form');
  if (!form) return;
  const costInput = form.querySelector('[name="cost"]');
  const dpInput = form.querySelector('[name="dp_amount"]');
  const sisaEl = $('#sisa-preview');

  const updateSisa = () => {
    const cost = parseRupiahInput(costInput.value);
    const dp = parseRupiahInput(dpInput.value);
    const sisa = Math.max(0, cost - dp);
    sisaEl.textContent = fmtRp(sisa);
    sisaEl.className = 'sisa-value ' + (sisa > 0 ? 'text-rose-600' : 'text-emerald-600');
  };
  const bindMoney = (inp) => {
    inp.addEventListener('input', (e) => {
      const caretEnd = e.target.selectionEnd;
      const raw = e.target.value;
      const beforeDigits = raw.slice(0, caretEnd).replace(/[^0-9]/g, '').length;
      const formatted = formatRupiahInputValue(raw);
      e.target.value = formatted;
      // restore caret roughly
      let pos = 0, digits = 0;
      while (pos < formatted.length && digits < beforeDigits) { if (/[0-9]/.test(formatted[pos])) digits++; pos++; }
      e.target.setSelectionRange(pos, pos);
      updateSisa();
    });
  };
  bindMoney(costInput);
  bindMoney(dpInput);
  updateSisa();

  $('#btn-cancel-form').addEventListener('click', () => {
    if (state.editingId) go('detail', { id: state.editingId });
    else go('dashboard');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const data = {
      customer_name: String(fd.get('customer_name') || '').trim(),
      customer_phone: String(fd.get('customer_phone') || '').trim(),
      device_model: String(fd.get('device_model') || '').trim(),
      imei: String(fd.get('imei') || '').trim(),
      passcode: String(fd.get('passcode') || '').trim(),
      accessories: String(fd.get('accessories') || '').trim(),
      issue_desc: String(fd.get('issue_desc') || '').trim(),
      repair_note: String(fd.get('repair_note') || '').trim(),
      cost: parseRupiahInput(fd.get('cost')),
      dp_amount: parseRupiahInput(fd.get('dp_amount')),
      status: String(fd.get('status') || 'MASUK')
    };

    // Validation
    const errors = [];
    if (!data.customer_name) errors.push('Nama pelanggan wajib diisi.');
    if (!data.customer_phone) errors.push('No. HP wajib diisi.');
    if (data.customer_phone && data.customer_phone.replace(/[^0-9]/g, '').length < 8) errors.push('No. HP terlalu pendek.');
    if (!data.device_model) errors.push('Tipe perangkat wajib diisi.');
    if (!data.issue_desc) errors.push('Keluhan wajib diisi.');
    if (data.dp_amount > data.cost) errors.push('DP tidak boleh lebih besar dari total biaya.');
    if (errors.length) { toast(errors[0], 'error'); return; }

    try {
      if (state.editingId) {
        await updateOrder(Number(state.editingId), data);
        await refresh();
        toast('Nota berhasil diperbarui.', 'success');
        go('detail', { id: Number(state.editingId) });
      } else {
        // License gate (defense in depth)
        const gate = canCreateTicket(state.orders.length, state.licensed);
        if (!gate.allowed) { showLicenseLock(); return; }
        const ticket_no = await generateTicketNo();
        const created = await addOrder({ ...data, ticket_no });
        await recordNewTicketCreated(state.deviceId, state.profile.store_name);
        await refresh();
        toast('Nota berhasil disimpan.', 'success');
        go('detail', { id: created.id });
      }
    } catch (err) {
      console.error(err);
      toast('Gagal menyimpan: ' + (err?.message || err), 'error');
    }
  });
}

// ---------- Detail ----------
function renderDetail() {
  const o = state.orders.find(x => x.id === Number(state.activeOrderId));
  if (!o) {
    return `
      <div class="card empty-state">
        <div class="empty-icon">📄</div>
        <div class="empty-title">Nota tidak ditemukan</div>
        <div class="empty-sub">Nota mungkin sudah dihapus.</div>
        <button class="btn btn-primary mt-4" id="back-home">Kembali</button>
      </div>`;
  }
  const sisa = Math.max(0, (Number(o.cost)||0) - (Number(o.dp_amount)||0));
  const fromScan = !!state.detailFromScan;
  const canPickup = o.status !== 'DIAMBIL' && o.status !== 'BATAL';
  const intakePhoto = o.intakePhoto || o.intake_photo || null;
  const pickupPhoto = o.pickupPhoto || o.pickup_photo || null;
  const pickupBy = o.picked_up_by || o.pickupBy || '';
  const pickupAt = o.picked_up_at || o.pickupAt || '';

  const photoCard = (label, photo, metaHtml = '') => {
    if (photo) {
      return `
        <div class="photo-slot">
          <div class="photo-slot-label">${label}</div>
          <button type="button" class="photo-thumb-btn" data-zoom-photo="${escapeHtml(photo)}" data-zoom-title="${escapeHtml(label)}" aria-label="Perbesar ${escapeHtml(label)}">
            <img src="${photo}" alt="${escapeHtml(label)}" class="photo-thumb" loading="lazy" />
            <span class="photo-zoom-hint">Ketuk untuk perbesar</span>
          </button>
          ${metaHtml}
        </div>`;
    }
    return `
      <div class="photo-slot">
        <div class="photo-slot-label">${label}</div>
        <div class="photo-empty">
          <div class="photo-empty-icon">🖼️</div>
          <div>Belum ada foto</div>
        </div>
        ${metaHtml}
      </div>`;
  };

  return `
    <div class="space-y-4 pb-6">
      ${fromScan && canPickup ? `
      <div class="card p-3 scan-found-banner">
        <div class="flex items-start gap-3">
          <div class="text-xl leading-none">✅</div>
          <div class="flex-1 min-w-0">
            <div class="font-bold text-emerald-800">Nota ditemukan dari hasil scan</div>
            <div class="text-sm text-emerald-700 mt-0.5">Periksa arsip foto, lalu proses serah terima bila perangkat sudah diambil.</div>
          </div>
        </div>
      </div>` : ''}

      <div class="card p-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <div class="text-xs text-gray-500">Nomor Nota</div>
            <div class="text-lg font-bold text-gray-900 tracking-wide">${escapeHtml(o.ticket_no)}</div>
            <div class="text-xs text-gray-500 mt-1">Dibuat: ${escapeHtml(formatDate(o.created_at))}</div>
            <div class="text-xs text-gray-500">Update: ${escapeHtml(formatDate(o.updated_at))}</div>
          </div>
          <div>${statusBadge(o.status)}</div>
        </div>
        ${pickupAt ? `<div class="pickup-info mt-3">✅ SUDAH DIAMBIL pada ${escapeHtml(formatDate(pickupAt))}${pickupBy ? ' · Pengambil: ' + escapeHtml(pickupBy) : ''}</div>` : ''}
      </div>

      <div class="card p-4">
        <div class="flex items-center justify-between gap-2 mb-3">
          <div class="section-title">Arsip Foto Serah Terima</div>
          <div class="text-[11px] text-gray-500">Ketuk foto untuk perbesar</div>
        </div>
        <div class="photo-archive-grid">
          ${photoCard('Foto Saat Masuk', intakePhoto, `<div class="photo-meta">Kondisi/perangkat saat diterima.</div>`)}
          ${photoCard('Foto Saat Diambil', pickupPhoto, `
            <div class="photo-meta">
              ${pickupBy ? `<div><span class="text-gray-500">Pengambil:</span> <span class="font-semibold text-gray-800">${escapeHtml(pickupBy)}</span></div>` : `<div class="text-gray-500">Pengambil: -</div>`}
              ${pickupAt ? `<div class="mt-1"><span class="pickup-badge-ok">SUDAH DIAMBIL</span><div class="text-[11px] text-gray-500 mt-1">${escapeHtml(formatDate(pickupAt))}</div></div>` : `<div class="text-gray-500 mt-1">Belum diambil</div>`}
            </div>
          `)}
        </div>
      </div>

      ${canPickup ? `
      <div class="card p-4 space-y-3 pickup-action-card">
        <div>
          <div class="section-title">Aksi Serah Terima</div>
          <p class="text-sm text-gray-600 mt-1">Jika perangkat sudah diserahkan, ubah status ke DIAMBIL dan simpan foto pengambil.</p>
        </div>
        <button class="btn btn-primary w-full" id="btn-mark-pickup">
          <span class="btn-icon">📦</span> Ubah ke DIAMBIL &amp; Foto Pengambil
        </button>
      </div>` : ''}

      <div class="card p-4 space-y-3">
        <div class="section-title">Status Cepat</div>
        <div class="status-grid">
          ${['MASUK','PROSES','SELESAI','DIAMBIL','BATAL'].map(s => `
            <button class="status-btn ${o.status===s?'status-btn-active':''}" data-set-status="${s}">${s}</button>
          `).join('')}
        </div>
      </div>

      <div class="card p-4">
        <div class="section-title mb-3">Pelanggan & Perangkat</div>
        <div class="detail-grid">
          <div class="detail-row"><span class="detail-label">Nama</span><span class="detail-value">${escapeHtml(o.customer_name)}</span></div>
          <div class="detail-row"><span class="detail-label">No. HP</span><span class="detail-value"><a class="link" href="tel:${escapeHtml(o.customer_phone)}">${escapeHtml(o.customer_phone)}</a></span></div>
          <div class="detail-row"><span class="detail-label">Perangkat</span><span class="detail-value">${escapeHtml(o.device_model)}</span></div>
          <div class="detail-row"><span class="detail-label">IMEI</span><span class="detail-value">${escapeHtml(o.imei || '-')}</span></div>
          <div class="detail-row"><span class="detail-label">Sandi/Pola</span><span class="detail-value">${escapeHtml(o.passcode || '-')}</span></div>
          <div class="detail-row"><span class="detail-label">Kelengkapan</span><span class="detail-value">${escapeHtml(o.accessories || '-')}</span></div>
        </div>
      </div>

      <div class="card p-4">
        <div class="section-title mb-2">Keluhan</div>
        <div class="text-sm text-gray-800 whitespace-pre-wrap">${escapeHtml(o.issue_desc || '-')}</div>
        ${o.repair_note ? `
          <div class="section-title mt-4 mb-2">Catatan Teknisi</div>
          <div class="text-sm text-gray-800 whitespace-pre-wrap">${escapeHtml(o.repair_note)}</div>
        ` : ''}
      </div>

      <div class="card p-4">
        <div class="section-title mb-3">Biaya</div>
        <div class="space-y-2 text-sm">
          <div class="flex justify-between"><span class="text-gray-600">Total Biaya</span><span class="font-semibold">${fmtRp(o.cost)}</span></div>
          <div class="flex justify-between"><span class="text-gray-600">DP</span><span class="font-semibold">${fmtRp(o.dp_amount)}</span></div>
          <div class="flex justify-between border-t pt-2 mt-2"><span class="text-gray-800 font-medium">Sisa Tagihan</span><span class="font-bold ${sisa>0?'text-rose-600':'text-emerald-600'}">${fmtRp(sisa)}</span></div>
        </div>
      </div>

      <div class="card p-4 space-y-3">
        <div class="section-title">Aksi</div>
        <button class="btn btn-whatsapp w-full" id="btn-wa">
          <span class="btn-icon">💬</span> Kirim WhatsApp
        </button>
        <button class="btn btn-outline w-full" id="btn-share-digital">
          <span class="btn-icon">🖼️</span> Share Nota Digital
        </button>
        <div class="grid grid-cols-2 gap-3">
          <button class="btn btn-primary w-full" id="btn-print-thermal">
            <span class="btn-icon">🖨️</span> Cetak Nota
          </button>
          <button class="btn btn-outline w-full" id="btn-print-preview">
            <span class="btn-icon">👁️</span> Pratinjau
          </button>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <button class="btn btn-muted w-full" id="btn-edit-order">Edit Nota</button>
          <button class="btn btn-danger-soft w-full" id="btn-delete-order">Hapus</button>
        </div>
        <p class="text-xs text-gray-500 leading-relaxed">Cetak Nota mencoba koneksi Bluetooth (jika di APK & MAC printer diatur). Jika gagal/tidak tersedia, gunakan pratinjau lalu Print Browser.</p>
      </div>
    </div>
  `;
}

function bindDetail() {
  const o = state.orders.find(x => x.id === Number(state.activeOrderId));
  if (!o) { $('#back-home')?.addEventListener('click', () => go('dashboard')); return; }

  $$('#screen-root [data-set-status]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const newStatus = btn.dataset.setStatus;
      if (newStatus === o.status) return;
      try {
        await updateOrder(o.id, { status: newStatus });
        await refresh();
        toast(`Status diubah ke ${newStatus}.`, 'success');
        render();
      } catch (e) { toast('Gagal ubah status: ' + (e?.message || e), 'error'); }
    });
  });

  // Zoom foto arsip
  $$('#screen-root [data-zoom-photo]').forEach(btn => {
    btn.addEventListener('click', () => {
      const src = btn.getAttribute('data-zoom-photo') || '';
      const title = btn.getAttribute('data-zoom-title') || 'Foto';
      if (!src) return;
      openPhotoLightbox(src, title);
    });
  });

  $('#btn-edit-order')?.addEventListener('click', () => go('form', { id: o.id }));

  $('#btn-delete-order')?.addEventListener('click', async () => {
    const ok = await showConfirm(`Hapus nota ${o.ticket_no} (${o.customer_name})?\nTindakan ini tidak bisa dibatalkan.`, 'Hapus', 'Batal');
    if (!ok) return;
    try {
      await (await import('./db.js')).deleteOrder(o.id);
      await refresh();
      toast('Nota dihapus.', 'success');
      go('dashboard');
    } catch (e) { toast('Gagal menghapus: ' + (e?.message || e), 'error'); }
  });

  $('#btn-wa')?.addEventListener('click', () => sendWhatsApp(o));
  $('#btn-share-digital')?.addEventListener('click', () => showDigitalNota(o));
  $('#btn-mark-pickup')?.addEventListener('click', () => openPickupModal(o));
  $('#btn-print-thermal')?.addEventListener('click', () => handlePrint(o));
  $('#btn-print-preview')?.addEventListener('click', () => showReceiptPreview(o));
}

function openPhotoLightbox(src, title = 'Foto') {
  const wrap = openModal(title, `
    <div class="photo-lightbox">
      <img src="${src}" alt="${escapeHtml(title)}" class="photo-lightbox-img" />
      <div class="photo-lightbox-caption">${escapeHtml(title)}</div>
    </div>
  `, `
    <button class="btn btn-primary" data-act="close">Tutup</button>
  `);
  return wrap;
}

function readImageFileAsDataUrl(file, { maxDim = 1280, quality = 0.82 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file) { resolve(null); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file foto.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format foto tidak didukung.'));
      img.onload = () => {
        try {
          let { width, height } = img;
          const scale = Math.min(1, maxDim / Math.max(width, height));
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve(dataUrl);
        } catch (err) { reject(err); }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function sendWhatsApp(o) {
  const phone = normalizePhoneToWa(o.customer_phone);
  if (!phone || phone.length < 8) { toast('Nomor HP pelanggan tidak valid.', 'error'); return; }
  const sisa = Math.max(0, (Number(o.cost)||0) - (Number(o.dp_amount)||0));
  const lines = [
    `Halo ${o.customer_name || 'Kak'},`,
    `Berikut update servis di *${state.profile.store_name || 'Konter Kami'}*:`,
    ``,
    `No. Nota: *${o.ticket_no}*`,
    `Perangkat: ${o.device_model}`,
    `Status: *${o.status}*`,
    `Keluhan: ${o.issue_desc || '-'}`,
  ];
  if (o.repair_note) lines.push(`Catatan: ${o.repair_note}`);
  lines.push('');
  lines.push(`Biaya: ${fmtRp(o.cost)}`);
  lines.push(`DP: ${fmtRp(o.dp_amount)}`);
  lines.push(`Sisa: *${fmtRp(sisa)}*`);
  if (state.profile.receipt_footer) {
    lines.push('');
    lines.push(`_${state.profile.receipt_footer}_`);
  }
  lines.push('');
  lines.push('Terima kasih.');
  const text = lines.join('\n');
  const url = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  window.open(url, '_blank');
}

async function handlePrint(o) {
  try {
    toast('Menyiapkan cetak...', 'info');
    const res = await printReceipt(o, state.profile, { forceBrowser: false });
    if (res.mode === 'bluetooth') toast('Nota terkirim ke printer Bluetooth.', 'success');
    // browser mode opens print dialog itself
  } catch (e) {
    console.error(e);
    const msg = e?.message || String(e);
    // Show fallback option
    const wrap = openModal('Cetak Gagal', `
      <p class="text-sm text-gray-700 mb-3">Gagal cetak via Bluetooth:</p>
      <div class="p-3 bg-rose-50 text-rose-700 rounded-lg text-sm break-words">${escapeHtml(msg)}</div>
      <p class="text-sm text-gray-600 mt-3">Anda tetap bisa mencetak lewat dialog Print browser.</p>
    `, `
      <button class="btn btn-muted" data-act="close">Tutup</button>
      <button class="btn btn-primary" id="fallback-browser-print">Print Browser</button>
    `);
    wrap.querySelector('#fallback-browser-print')?.addEventListener('click', () => {
      browserPrintText(buildReceiptText(o, state.profile), o.ticket_no);
      wrap.remove();
    });
  }
}



// ---------- Scan QR / Barcode (100% offline) ----------
let scanStream = null;   // MediaStream kamera aktif
let scanRaf = 0;         // requestAnimationFrame loop deteksi
let scanToken = 0;       // token pembatalan loop

/** Hentikan kamera & loop deteksi (saat scan sukses / modal ditutup). */
function stopScanCamera() {
  scanToken++; // batalkan loop yang sedang menunggu detect()
  if (scanRaf) { cancelAnimationFrame(scanRaf); scanRaf = 0; }
  if (scanStream) {
    scanStream.getTracks().forEach(t => t.stop());
    scanStream = null;
  }
}

/** Ambil nomor nota dari hasil scan / teks bebas. */
function normalizeTicket(raw) {
  let s = String(raw ?? '').trim();
  const m = s.match(/SRV[- ]?\d{8}[- ]?\d{3}/i);
  if (m) s = m[0]; // abaikan teks lain di sekitar nomor nota
  return s.replace(/\s+/g, '').toUpperCase();
}

/**
 * Modal scanner kamera memakai BarcodeDetector bawaan WebView (QR + Code128).
 * Fallback: input manual / tempel nomor nota bila kamera atau API tidak ada.
 */
async function openScannerModal() {
  const wrap = openModal('Scan QR / Barcode Nota', `
    <div class="scan-video-wrap" id="scan-video-wrap">
      <video id="scan-video" class="scan-video" playsinline muted autoplay></video>
      <div class="scan-frame"></div>
    </div>
    <div class="scan-hint" id="scan-hint">Menyiapkan kamera…</div>
    <div class="scan-manual">
      <label class="label">Input manual / tempel nomor nota</label>
      <input class="input font-mono" id="scan-manual-input" maxlength="40" placeholder="SRV-YYYYMMDD-XXX" autocomplete="off" />
      <div class="scan-actions">
        <button class="btn btn-primary" id="scan-check">Cek Status</button>
        <button class="btn btn-outline" id="scan-paste">📋 Tempel</button>
      </div>
    </div>
    <p class="text-xs text-gray-500 mt-3">Kamera & BarcodeDetector berjalan offline tanpa internet. Jika tidak tersedia, ketik/tempel nomor nota.</p>
  `, `
    <button class="btn btn-muted" data-act="close">Tutup</button>
  `);

  // Kamera harus mati kapan pun modal ditutup (tombol Tutup / klik backdrop).
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap || e.target.closest('[data-act="close"]')) stopScanCamera();
  });

  const video = wrap.querySelector('#scan-video');
  const hint = wrap.querySelector('#scan-hint');
  const input = wrap.querySelector('#scan-manual-input');

  const check = async (raw) => {
    const ticket = normalizeTicket(raw);
    if (!ticket) { toast('Nomor nota kosong / tidak terbaca.', 'error'); return; }
    // Hentikan kamera dulu agar hemat baterai, lalu proses hasil scan
    stopScanCamera();
    wrap.remove();
    await checkTicketStatus(ticket);
  };

  wrap.querySelector('#scan-check')?.addEventListener('click', () => check(input.value));
  input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(input.value); });
  wrap.querySelector('#scan-paste')?.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      input.value = normalizeTicket(text);
      input.focus();
      toast('Nomor nota ditempel.', 'success');
    } catch {
      toast('Clipboard tidak bisa diakses. Ketik nomor nota manual.', 'error');
      input.focus();
    }
  });

  try {
    if (typeof BarcodeDetector === 'undefined') throw new Error('BarcodeDetector tidak didukung');
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Kamera tidak tersedia');

    let formats = [];
    try {
      const supported = await BarcodeDetector.getSupportedFormats();
      formats = ['qr_code', 'code_128', 'code_39', 'ean_13'].filter(f => supported.includes(f));
    } catch { /* getSupportedFormats tidak ada di beberapa WebView */ }
    if (!formats.length) formats = ['qr_code', 'code_128'];
    const detector = new BarcodeDetector({ formats });

    scanStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } }, audio: false
    });
    if (!wrap.isConnected) { stopScanCamera(); return; } // modal sudah ditutup saat izin diminta
    video.srcObject = scanStream;
    await video.play();
    hint.textContent = 'Arahkan kamera ke QR / barcode pada nota digital.';

    const token = ++scanToken;
    const tick = async () => {
      if (token !== scanToken || !wrap.isConnected) return;
      if (video.readyState >= 2) {
        try {
          const codes = await detector.detect(video);
          if (codes.length && codes[0].rawValue) { check(codes[0].rawValue); return; }
        } catch { /* frame berikutnya */ }
      }
      scanRaf = requestAnimationFrame(tick);
    };
    scanRaf = requestAnimationFrame(tick);
  } catch (e) {
    stopScanCamera();
    video?.classList.add('hidden');
    wrap.querySelector('#scan-video-wrap')?.classList.add('hidden');
    hint.innerHTML = `<span style="color:#b91c1c">Kamera / BarcodeDetector tidak tersedia (${escapeHtml(e?.message || 'tidak didukung')}). Ketik atau tempel nomor nota di bawah.</span>`;
    input?.focus();
  }
}

/** Cari nota di IndexedDB lalu langsung buka Detail Nota bila ditemukan. */
async function checkTicketStatus(ticket) {
  let order = null;
  try { order = await getOrderByTicket(ticket); }
  catch (e) { toast('Gagal membaca database: ' + (e?.message || e), 'error'); return; }

  if (!order) {
    toast(`Nota ${ticket} tidak ditemukan di perangkat ini`, 'error');
    return;
  }

  // Kamera sudah dihentikan oleh pemanggil; langsung buka detail.
  go('detail', { id: order.id, fromScan: true });
}

// ---------- Pengambilan & Pelunasan Cepat ----------
/**
 * Modal konfirmasi "Tandai Diambil".
 * - Otomatis menawarkan pelunasan jika masih ada sisa tagihan.
 * - Nama pengambil default = nama pelanggan.
 */
function openPickupModal(o) {
  const sisa = Math.max(0, (Number(o.cost) || 0) - (Number(o.dp_amount) || 0));
  const existingPickupPhoto = o.pickupPhoto || o.pickup_photo || null;
  const wrap = openModal('Tandai Sudah Diambil', `
    <p class="text-sm text-gray-600 mb-3">
      Konfirmasi pengambilan perangkat <strong>${escapeHtml(o.ticket_no)}</strong> - ${escapeHtml(o.customer_name)}.
    </p>
    <label class="modal-check">
      <input type="checkbox" id="pickup-payfull" ${sisa > 0 ? 'checked' : ''} />
      <span>
        <strong>Sudah Lunas</strong><br />
        <span class="text-xs text-gray-500">${sisa > 0
          ? `Sisa ${fmtRp(sisa)} akan dianggap lunas (DP disamakan dengan total biaya).`
          : 'Tagihan memang sudah lunas.'}</span>
      </span>
    </label>
    <div class="mt-3">
      <label class="label">Nama Pengambil</label>
      <input class="input" id="pickup-by" maxlength="60" value="${escapeHtml(o.picked_up_by || o.customer_name || '')}" placeholder="Nama pengambil (opsional)" />
    </div>
    <div class="pickup-photo-wrap">
      <label class="label">Foto Pengambil / Serah Terima (opsional)</label>
      <input class="input" id="pickup-photo-input" type="file" accept="image/*" capture="environment" />
      <div class="help">Ambil foto pengambil atau kondisi HP saat diserahkan. Foto disimpan lokal di perangkat.</div>
      <div class="pickup-photo-preview ${existingPickupPhoto ? 'has-photo' : ''}" id="pickup-photo-preview">
        ${existingPickupPhoto ? `<img id="pickup-photo-img" src="${existingPickupPhoto}" alt="Foto pengambil" />` : `<img id="pickup-photo-img" alt="Foto pengambil" />`}
        <div class="pickup-photo-actions">
          <button type="button" class="btn btn-muted btn-sm" id="pickup-photo-clear">${existingPickupPhoto ? 'Hapus Foto' : 'Bersihkan Pilihan'}</button>
        </div>
      </div>
    </div>
  `, `
    <button class="btn btn-muted" data-act="close">Batal</button>
    <button class="btn btn-primary" id="pickup-confirm">Simpan & Tandai Diambil</button>
  `);

  let pickupPhotoData = existingPickupPhoto || null;
  const photoInput = wrap.querySelector('#pickup-photo-input');
  const previewWrap = wrap.querySelector('#pickup-photo-preview');
  const previewImg = wrap.querySelector('#pickup-photo-img');
  const clearBtn = wrap.querySelector('#pickup-photo-clear');

  const syncPreview = () => {
    if (pickupPhotoData) {
      previewImg.src = pickupPhotoData;
      previewWrap.classList.add('has-photo');
      clearBtn.textContent = 'Hapus Foto';
    } else {
      previewImg.removeAttribute('src');
      previewWrap.classList.remove('has-photo');
      clearBtn.textContent = 'Bersihkan Pilihan';
      if (photoInput) photoInput.value = '';
    }
  };

  photoInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      pickupPhotoData = await readImageFileAsDataUrl(file, { maxDim: 1280, quality: 0.82 });
      syncPreview();
      toast('Foto pengambil siap disimpan.', 'success');
    } catch (err) {
      console.error(err);
      toast('Gagal memproses foto: ' + (err?.message || err), 'error');
    }
  });

  clearBtn?.addEventListener('click', () => {
    pickupPhotoData = null;
    syncPreview();
  });

  wrap.querySelector('#pickup-confirm')?.addEventListener('click', async () => {
    const payFull = !!wrap.querySelector('#pickup-payfull')?.checked;
    const pickedUpBy = (wrap.querySelector('#pickup-by')?.value || '').trim();
    try {
      await markPickedUp(o.id, { payFull, pickedUpBy, pickupPhoto: pickupPhotoData });
      wrap.remove();
      await refresh();
      toast('Perangkat ditandai sudah diambil.', 'success');
      render();
    } catch (e) {
      toast('Gagal menyimpan: ' + (e?.message || e), 'error');
    }
  });
}

// ---------- Nota Digital ----------
/** Modal pratinjau nota digital + barcode offline + unduh/share PNG. */
function showDigitalNota(o) {
  const wrap = openModal('Nota Digital', `
    ${digitalNotaPreviewHtml(o, state.profile)}
    <p class="text-xs text-gray-500 mt-3">Barcode dibuat sepenuhnya offline dari nomor nota. Simpan/share gambar ini sebagai bukti garansi.</p>
  `, `
    <button class="btn btn-muted" data-act="close">Tutup</button>
    <button class="btn btn-outline" id="dn-download">⬇ Unduh PNG</button>
    <button class="btn btn-primary" id="dn-share">📤 Share</button>
  `);

  const canvas = wrap.querySelector('#digital-barcode');
  if (canvas) {
    try { drawCode128(canvas, o.ticket_no || '-', { module: 2, barHeight: 60, textHeight: 0 }); }
    catch (e) { console.error('Gagal menggambar barcode:', e); }
  }

  wrap.querySelector('#dn-download')?.addEventListener('click', async () => {
    try {
      const name = await downloadDigitalNota(o, state.profile);
      toast(`Gambar tersimpan: ${name}`, 'success');
    } catch (e) {
      toast('Gagal membuat gambar: ' + (e?.message || e), 'error');
    }
  });

  wrap.querySelector('#dn-share')?.addEventListener('click', async () => {
    try {
      const res = await shareDigitalNota(o, state.profile);
      if (res.mode === 'download') {
        toast('PNG diunduh. Kirim gambar tersebut lewat WhatsApp.', 'success');
      }
    } catch (e) {
      toast('Gagal berbagi: ' + (e?.message || e), 'error');
    }
  });
}

function showReceiptPreview(o) {
  const preview = receiptPreviewHtml(o, state.profile);
  const wrap = openModal('Pratinjau Nota (58mm)', `
    <div class="receipt-preview-wrap">
      ${preview}
    </div>
    <p class="text-xs text-gray-500 mt-3">Lebar format: 32 karakter per baris. Pratinjau ini mendekati hasil cetak thermal 58mm.</p>
  `, `
    <button class="btn btn-muted" data-act="close">Tutup</button>
    <button class="btn btn-outline" id="preview-copy">Salin Teks</button>
    <button class="btn btn-primary" id="preview-print-browser">Print Browser</button>
  `);
  wrap.querySelector('#preview-copy')?.addEventListener('click', async () => {
    const text = buildReceiptText(o, state.profile);
    try { await navigator.clipboard.writeText(text); toast('Teks nota disalin.', 'success'); }
    catch { fallbackCopy(text); }
  });
  wrap.querySelector('#preview-print-browser')?.addEventListener('click', () => {
    browserPrintText(buildReceiptText(o, state.profile), o.ticket_no);
  });
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); toast('Teks nota disalin.', 'success'); }
  catch { toast('Gagal menyalin teks.', 'error'); }
  ta.remove();
}

// ---------- Settings ----------
function renderSettings() {
  const p = state.profile;
  const notaColor = normalizeHexColor(state.notaColor || p.nota_color || DEFAULT_NOTA_COLOR, DEFAULT_NOTA_COLOR);
  const presetBtns = NOTA_COLOR_PRESETS.map(preset => {
    const c = normalizeHexColor(preset.color, DEFAULT_NOTA_COLOR);
    const active = c === notaColor;
    const text = notaTextColor(c);
    return `
      <button type="button" class="nota-color-swatch ${active ? 'active' : ''}" data-color="${c}" aria-label="${escapeHtml(preset.name)}" aria-pressed="${active ? 'true' : 'false'}" title="${escapeHtml(preset.name)}" style="background:${c}; color:${text};">
        <span class="nota-swatch-check">✓</span>
        <span class="nota-swatch-name">${escapeHtml(preset.name)}</span>
      </button>`;
  }).join('');

  return `
    <div class="space-y-4 pb-6">
      <div class="card p-4 space-y-4">
        <div class="section-title">Profil Konter</div>
        <div>
          <label class="label">Nama Konter</label>
          <input class="input" id="set-store-name" maxlength="60" value="${escapeHtml(p.store_name || '')}" placeholder="Contoh: Arya Cell" />
        </div>
        <div>
          <label class="label">Alamat</label>
          <textarea class="input" id="set-address" rows="2" maxlength="160" placeholder="Alamat konter">${escapeHtml(p.address || '')}</textarea>
        </div>
        <div>
          <label class="label">No. WhatsApp Konter</label>
          <input class="input" id="set-phone" maxlength="20" inputmode="tel" value="${escapeHtml(p.phone || '')}" placeholder="08xxxxxxxxxx" />
        </div>
        <div>
          <label class="label">Footer Nota / Garansi</label>
          <textarea class="input" id="set-footer" rows="2" maxlength="200" placeholder="Teks footer nota">${escapeHtml(p.receipt_footer || '')}</textarea>
        </div>
        <button class="btn btn-primary w-full" id="btn-save-profile">Simpan Pengaturan</button>
      </div>

      <div class="card p-4 space-y-4">
        <div class="section-title">Warna Header Nota</div>
        <p class="text-sm text-gray-600">Pilih warna brand konter untuk header Nota Digital. Warna ini disimpan di perangkat ini dan ikut dibawa saat backup/restore.</p>
        <div class="nota-color-grid" id="nota-color-presets">
          ${presetBtns}
        </div>
        <div class="flex items-center gap-3 flex-wrap">
          <label class="nota-color-picker-wrap" for="set-nota-color-picker">
            <input type="color" id="set-nota-color-picker" class="nota-color-picker" value="${escapeHtml(notaColor)}" aria-label="Pilih warna kustom" />
            <span class="nota-color-picker-text">
              <span class="font-semibold text-sm text-gray-800">Warna kustom</span>
              <span class="text-xs text-gray-500">Sesuai logo konter</span>
            </span>
          </label>
          <div class="nota-color-current">
            <span class="text-xs text-gray-500">Warna aktif</span>
            <span class="nota-color-code" id="set-nota-color-label">${escapeHtml(notaColor)}</span>
          </div>
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          <button type="button" class="btn btn-muted btn-sm" id="btn-reset-nota-color">Reset ke Biru Default</button>
          <span class="text-xs text-gray-500">Pratinjau header:</span>
          <span class="nota-color-preview" id="nota-color-preview" style="background:${notaColor}; color:${notaTextColor(notaColor)};">
            <span class="font-bold">${escapeHtml((p.store_name || 'Konter Saya').slice(0, 18))}</span>
            <span class="opacity-90 text-[10px]">NOTA DIGITAL</span>
          </span>
        </div>
      </div>

      <div class="card p-4 space-y-4">
        <div class="section-title">Printer Bluetooth (Thermal 58mm)</div>
        <p class="text-sm text-gray-600">Untuk APK (Capacitor) dengan plugin <code class="code-inline">@capacitor-community/bluetooth-serial</code>. Pair printer di pengaturan Bluetooth HP terlebih dahulu, lalu isi MAC address.</p>
        <div>
          <label class="label">Nama Printer (opsional)</label>
          <input class="input" id="set-printer-name" maxlength="60" value="${escapeHtml(p.printer_name || '')}" placeholder="Contoh: RPP02N" />
        </div>
        <div>
          <label class="label">MAC Address Printer</label>
          <input class="input" id="set-printer-mac" maxlength="30" value="${escapeHtml(p.printer_mac || '')}" placeholder="Contoh: 66:22:AA:BB:CC:DD" />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <button class="btn btn-outline w-full" id="btn-save-printer">Simpan Printer</button>
          <button class="btn btn-muted w-full" id="btn-test-print">Test Print</button>
        </div>
        <p class="text-xs text-gray-500">Jika test print gagal di browser, itu normal. Gunakan tombol ini di dalam APK.</p>
      </div>

      <div class="card p-4 space-y-4">
        <div class="section-title">Backup & Restore</div>
        <p class="text-sm text-gray-600">Ekspor semua data (profil + nota) ke file JSON. Simpan file untuk cadangan/pindah HP.</p>
        <div class="grid grid-cols-2 gap-3">
          <button class="btn btn-outline w-full" id="btn-export">Export JSON</button>
          <button class="btn btn-muted w-full" id="btn-import-trigger">Import JSON</button>
        </div>
        <input type="file" id="import-file" accept="application/json,.json" class="hidden" />
        <p class="text-xs text-amber-700 bg-amber-50 p-2 rounded">Import akan mengganti seluruh data saat ini dengan isi file backup.</p>
      </div>

      <div class="card p-4 space-y-3">
        <div class="section-title">Lisensi & Perangkat</div>
        <div class="flex items-center justify-between gap-3">
          <div>
            <div class="text-sm text-gray-600">Status</div>
            <div class="font-semibold ${state.licensed ? 'text-emerald-600' : 'text-amber-600'}">${state.licensed ? 'Aktif (Lisensi penuh)' : 'Trial (maks. ' + state.trialLimit + ' nota)'}</div>
          </div>
          <button class="btn btn-sm ${state.licensed ? 'btn-muted' : 'btn-amber'}" id="btn-open-license">${state.licensed ? 'Lihat' : 'Aktifkan'}</button>
        </div>
        <div>
          <div class="text-sm text-gray-600">Device ID</div>
          <div class="mono-id mt-1">${escapeHtml(state.deviceId)}</div>
        </div>
      </div>

      <div class="card p-4 space-y-2">
        <div class="section-title">Tentang Aplikasi</div>
        <div class="text-sm text-gray-600">Manajemen Servis & Nota Konter</div>
        <div class="text-sm text-gray-600">Offline-first • Siap dibungkus APK (Capacitor)</div>
        <div class="text-xs text-gray-400">v1.0.0</div>
      </div>
    </div>
  `;
}

function bindSettings() {
  const syncNotaColorUI = (color) => {
    const c = setNotaColor(color);
    state.notaColor = c;
    state.profile = { ...state.profile, nota_color: c };
    const label = $('#set-nota-color-label');
    if (label) label.textContent = c;
    const picker = $('#set-nota-color-picker');
    if (picker && picker.value.toUpperCase() !== c) picker.value = c;
    $$('.nota-color-swatch').forEach(btn => {
      const active = normalizeHexColor(btn.dataset.color || '', '') === c;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const preview = $('#nota-color-preview');
    if (preview) {
      preview.style.background = c;
      preview.style.color = notaTextColor(c);
    }
  };

  // Warna nota preset
  $$('#nota-color-presets .nota-color-swatch').forEach(btn => {
    btn.addEventListener('click', () => {
      syncNotaColorUI(btn.dataset.color || DEFAULT_NOTA_COLOR);
    });
  });
  // Warna nota custom
  $('#set-nota-color-picker')?.addEventListener('input', (e) => {
    syncNotaColorUI(e.target.value);
  });
  // Reset warna
  $('#btn-reset-nota-color')?.addEventListener('click', () => {
    syncNotaColorUI(DEFAULT_NOTA_COLOR);
    toast('Warna nota dikembalikan ke Biru Default.', 'info');
  });

  $('#btn-save-profile')?.addEventListener('click', async () => {
    const profile = {
      ...state.profile,
      store_name: $('#set-store-name').value.trim() || 'Konter Saya',
      address: $('#set-address').value.trim(),
      phone: $('#set-phone').value.trim(),
      receipt_footer: $('#set-footer').value.trim(),
      nota_color: getNotaColor()
    };
    await saveProfile(profile);
    await refresh();
    toast('Profil konter disimpan.', 'success');
    render();
  });

  $('#btn-save-printer')?.addEventListener('click', async () => {
    const profile = {
      ...state.profile,
      printer_name: $('#set-printer-name').value.trim(),
      printer_mac: $('#set-printer-mac').value.trim(),
      nota_color: getNotaColor()
    };
    await saveProfile(profile);
    await refresh();
    toast('Pengaturan printer disimpan.', 'success');
  });

  $('#btn-test-print')?.addEventListener('click', async () => {
    // Save printer fields first
    const profile = {
      ...state.profile,
      printer_name: $('#set-printer-name').value.trim(),
      printer_mac: $('#set-printer-mac').value.trim(),
      nota_color: getNotaColor()
    };
    await saveProfile(profile);
    await refresh();
    const sample = {
      ticket_no: 'TEST-PRINT',
      customer_name: 'Pelanggan Tes',
      customer_phone: '081234567890',
      device_model: 'Contoh HP',
      imei: '',
      passcode: '',
      accessories: 'Unit saja',
      issue_desc: 'Tes cetak nota thermal 58mm.',
      repair_note: '',
      cost: 150000,
      dp_amount: 50000,
      status: 'PROSES',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    try {
      toast('Mengirim test print...', 'info');
      const res = await printReceipt(sample, state.profile, { forceBrowser: false });
      if (res.mode === 'bluetooth') toast('Test print terkirim ke printer.', 'success');
    } catch (e) {
      const wrap = openModal('Test Print Gagal', `
        <p class="text-sm text-gray-700 mb-2">Gagal kirim ke printer Bluetooth:</p>
        <div class="p-3 bg-rose-50 text-rose-700 rounded text-sm break-words">${escapeHtml(e?.message || e)}</div>
      `, `
        <button class="btn btn-muted" data-act="close">Tutup</button>
        <button class="btn btn-primary" id="test-print-browser">Print Browser</button>
      `);
      wrap.querySelector('#test-print-browser')?.addEventListener('click', () => {
        browserPrintText(buildReceiptText(sample, state.profile), 'Test Print');
        wrap.remove();
      });
    }
  });

  $('#btn-export')?.addEventListener('click', async () => {
    try {
      const payload = await exportAll();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const name = `backup-servis-nota-${todayStr()}.json`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast('Backup berhasil diexport.', 'success');
    } catch (e) {
      toast('Gagal export: ' + (e?.message || e), 'error');
    }
  });

  $('#btn-import-trigger')?.addEventListener('click', () => $('#import-file').click());
  $('#import-file')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ok = await showConfirm(`Import akan MENGGANTI semua data saat ini dengan isi file:\n${file.name}\n\nLanjutkan?`, 'Import', 'Batal');
    if (!ok) { e.target.value = ''; return; }
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      await importAll(payload);
      await refresh();
      toast('Data berhasil diimport.', 'success');
      render();
    } catch (err) {
      console.error(err);
      toast('Gagal import: ' + (err?.message || err), 'error');
    } finally {
      e.target.value = '';
    }
  });

  $('#btn-open-license')?.addEventListener('click', () => go('license'));
}

// ---------- License Screen ----------
function renderLicense() {
  const code = getStoredLicenseCode();
  const lic = state.licensed;
  // GANTI nomor WA admin penjual lisensi di sini (format 628...). Contoh: 6281234567890
  const ADMIN_WA_LICENSE = '6281264620011';
  const waMsg = buildLicenseWaMessage(state.deviceId, state.profile.store_name);
  const waTarget = normalizePhoneToWa(ADMIN_WA_LICENSE);
  const waReady = /^628\d{6,15}$/.test(waTarget);
  const waLink = waReady ? `https://wa.me/${waTarget}?text=${encodeURIComponent(waMsg)}` : '#';

  return `
    <div class="space-y-4 pb-6">
      <div class="card p-4">
        <div class="flex items-start gap-3">
          <div class="text-3xl">${lic ? '✅' : '🔐'}</div>
          <div>
            <div class="font-bold text-lg ${lic ? 'text-emerald-700' : 'text-gray-900'}">${lic ? 'Lisensi Aktif' : 'Aktivasi Lisensi'}</div>
            <div class="text-sm text-gray-600 mt-1">${lic
              ? 'Perangkat ini sudah teraktivasi. Terima kasih telah menggunakan versi penuh.'
              : `Trial gratis ${state.trialLimit} nota. Setelah itu diperlukan aktivasi untuk menambah nota baru.`}</div>
          </div>
        </div>
      </div>

      <div class="card p-4 space-y-3">
        <div class="section-title">Device ID Perangkat Ini</div>
        <div class="mono-id text-center text-xl tracking-widest" id="device-id-box">${escapeHtml(state.deviceId)}</div>
        <div class="grid grid-cols-2 gap-3">
          <button class="btn btn-outline w-full" id="btn-copy-device">Salin Device ID</button>
          <a class="btn btn-whatsapp w-full text-center no-underline ${waReady ? '' : 'opacity-60 pointer-events-none'}" id="btn-buy-wa" href="${waLink}" target="_blank" rel="noopener" ${waReady ? '' : 'aria-disabled="true" tabindex="-1"'}>Beli via WA</a>
        </div>
        <p class="text-xs ${waReady ? 'text-gray-500' : 'text-amber-700'}">${waReady
          ? 'Kirim Device ID ke admin untuk mendapatkan kode aktivasi. Kode terikat ke perangkat ini.'
          : 'Nomor WA admin lisensi belum diatur. Ganti <code class="code-inline">ADMIN_WA_LICENSE</code> di <code class="code-inline">app.js</code> (format 628...). Sementara, gunakan tombol Salin Device ID.'}</p>
      </div>

      <div class="card p-4 space-y-4">
        <div class="section-title">Masukkan Kode Aktivasi</div>
        <div>
          <label class="label">Kode Aktivasi</label>
          <input class="input font-mono tracking-widest text-center text-lg" id="license-code-input" maxlength="19" placeholder="XXXX-XXXX-XXXX" value="${escapeHtml(code)}" ${lic ? 'readonly' : ''} />
          <div class="help">Format: XXXX-XXXX-XXXX (12 karakter).</div>
        </div>
        ${!lic ? `
        <button class="btn btn-primary w-full" id="btn-activate">Aktifkan Sekarang</button>
        ` : `
        <div class="p-3 bg-emerald-50 text-emerald-700 rounded-lg text-sm text-center">Perangkat ini sudah aktif. Kode tersimpan aman di perangkat.</div>
        `}
        <div id="license-msg" class="text-sm"></div>
      </div>

      <div class="card p-4 space-y-2">
        <div class="section-title">Info Trial</div>
        <div class="flex justify-between text-sm"><span class="text-gray-600">Nota terpakai</span><span class="font-semibold">${Math.max(state.orders.length, state.trialUsed || 0)} / ${state.trialLimit}</span></div>
        <div class="w-full bg-gray-200 rounded-full h-2.5 overflow-hidden">
          <div class="h-2.5 rounded-full ${state.licensed ? 'bg-emerald-500' : 'bg-amber-500'}" style="width:${Math.min(100, (Math.max(state.orders.length, state.trialUsed || 0)/state.trialLimit)*100)}%"></div>
        </div>
        <p class="text-xs text-gray-500">Batas trial hanya berlaku untuk pembuatan nota baru. Data yang sudah ada tetap aman.</p>
      </div>
    </div>
  `;
}

function bindLicense() {
  $('#btn-copy-device')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(state.deviceId); toast('Device ID disalin.', 'success'); }
    catch { fallbackCopy(state.deviceId); }
  });

  const codeInput = $('#license-code-input');
  codeInput?.addEventListener('input', (e) => {
    const raw = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    const parts = [];
    for (let i = 0; i < raw.length; i += 4) parts.push(raw.slice(i, i + 4));
    e.target.value = parts.join('-');
  });

  $('#btn-activate')?.addEventListener('click', async () => {
    const code = ($('#license-code-input').value || '').trim().toUpperCase();
    const msg = $('#license-msg');
    if (!code || code.replace(/[^A-Z0-9]/g, '').length < 12) {
      msg.innerHTML = '<span class="text-rose-600">Masukkan kode aktivasi lengkap (12 karakter).</span>';
      return;
    }
    msg.innerHTML = '<span class="text-gray-500">Memverifikasi...</span>';
    try {
      const ok = await verifyActivationCode(state.deviceId, code);
      if (ok) {
        await recordLicenseActivated(state.deviceId, code, state.profile.store_name);
        state.licensed = true;
        msg.innerHTML = '<span class="text-emerald-600 font-medium">Kode valid! Lisensi aktif.</span>';
        toast('Lisensi berhasil diaktifkan.', 'success');
        setTimeout(() => render(), 500);
      } else {
        msg.innerHTML = '<span class="text-rose-600">Kode tidak valid untuk Device ID ini.</span>';
        toast('Kode aktivasi tidak valid.', 'error');
      }
    } catch (e) {
      msg.innerHTML = `<span class="text-rose-600">Error verifikasi: ${escapeHtml(e?.message || e)}</span>`;
    }
  });

}

// ---------- Global Events ----------
function bindGlobalEvents() {
  // Bottom nav
  $$('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const nav = btn.dataset.nav;
      if (nav === 'dashboard') go('dashboard');
      else if (nav === 'add') {
        (async () => {
          const gate = canCreateTicket(state.orders.length, state.licensed);
          if (!gate.allowed) { showLicenseLock(); return; }
          go('form');
        })();
      }
      else if (nav === 'settings') go('settings');
      else if (nav === 'license') go('license');
    });
  });

  $('#btn-back').addEventListener('click', () => {
    if (state.screen === 'form' && state.editingId) go('detail', { id: state.editingId });
    else go('dashboard');
  });
  $('#btn-header-settings').addEventListener('click', () => go('settings'));

  // Keyboard escape closes top modal
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const modals = $$('.modal-backdrop');
      const top = modals[modals.length - 1];
      if (top) top.remove();
    }
  });
}

// ---------- Start ----------
bootstrap().catch(err => {
  console.error('Bootstrap error', err);
  const root = document.getElementById('screen-root');
  if (root) root.innerHTML = `<div class="card p-4 text-rose-700">Gagal memuat aplikasi: ${escapeHtml(err?.message || err)}<br><br>Pastikan browser mendukung IndexedDB.</div>`;
});
