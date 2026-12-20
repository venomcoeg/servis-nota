/**
 * db.js - IndexedDB helper for offline-first storage.
 * Stores: store_profile (single settings row) and service_orders.
 */
const DB_NAME = 'servis_nota_db';
const DB_VERSION = 1;
const STORE_PROFILE = 'store_profile';
const STORE_ORDERS = 'service_orders';

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_PROFILE)) {
        db.createObjectStore(STORE_PROFILE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ORDERS)) {
        const os = db.createObjectStore(STORE_ORDERS, { keyPath: 'id', autoIncrement: true });
        os.createIndex('ticket_no', 'ticket_no', { unique: true });
        os.createIndex('created_at', 'created_at', { unique: false });
        os.createIndex('status', 'status', { unique: false });
        os.createIndex('customer_phone', 'customer_phone', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(storeName, mode, fn) {
  return openDB().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(storeName, mode);
    const store = t.objectStore(storeName);
    let result;
    try { result = fn(store, t); } catch (err) { reject(err); }
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Transaction aborted'));
  }));
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// ---------- Store Profile ----------
export const DEFAULT_PROFILE = {
  id: 1,
  store_name: 'Konter Saya',
  address: '',
  phone: '',
  receipt_footer: 'Garansi servis 7 hari berlaku bila segel utuh & nota dibawa.',
  printer_mac: '',
  printer_name: '',
  nota_color: '#1D4ED8'
};

export async function getProfile() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_PROFILE, 'readonly');
    const req = t.objectStore(STORE_PROFILE).get(1);
    req.onsuccess = () => resolve({ ...DEFAULT_PROFILE, ...(req.result || {}) });
    req.onerror = () => reject(req.error);
  });
}

export async function saveProfile(profile) {
  const data = { ...DEFAULT_PROFILE, ...profile, id: 1 };
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_PROFILE, 'readwrite');
    t.objectStore(STORE_PROFILE).put(data);
    t.oncomplete = () => resolve(data);
    t.onerror = () => reject(t.error);
  });
}

// ---------- Service Orders ----------
// Field baru untuk fitur "Sudah Diambil" & arsip foto. Data lama tetap kompatibel karena
// dibackfill lewat spread DEFAULT_ORDER_FIELDS saat baca/update/import.
const DEFAULT_ORDER_FIELDS = {
  picked_up_at: null, // ISO8601 atau null
  picked_up_by: '',    // nama pengambil (opsional)
  intakePhoto: null,  // dataURL foto saat masuk (opsional)
  pickupPhoto: null   // dataURL foto saat diambil (opsional)
};

export async function addOrder(order) {
  const now = new Date().toISOString();
  const record = {
    ...DEFAULT_ORDER_FIELDS,
    ...order,
    created_at: now,
    updated_at: now
  };
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_ORDERS, 'readwrite');
    const req = t.objectStore(STORE_ORDERS).add(record);
    req.onsuccess = () => resolve({ ...record, id: req.result });
    req.onerror = () => reject(req.error);
  });
}

export async function updateOrder(id, patch) {
  const db = await openDB();
  const existing = await getOrder(id);
  if (!existing) throw new Error('Nota tidak ditemukan');
  const updated = { ...DEFAULT_ORDER_FIELDS, ...existing, ...patch, id, updated_at: new Date().toISOString() };
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_ORDERS, 'readwrite');
    t.objectStore(STORE_ORDERS).put(updated);
    t.oncomplete = () => resolve(updated);
    t.onerror = () => reject(t.error);
  });
}

/**
 * Tandai nota sudah diambil.
 * @param {number} id
 * @param {{payFull?: boolean, pickedUpBy?: string, pickupPhoto?: string|null}} opts
 * - payFull=true => DP disamakan dengan total biaya (pelunasan cepat).
 * - pickupPhoto: dataURL foto pengambil (opsional). Jika undefined, foto lama tidak diubah.
 */
export async function markPickedUp(id, opts = {}) {
  const order = await getOrder(id);
  if (!order) throw new Error('Nota tidak ditemukan');
  const patch = {
    status: 'DIAMBIL',
    picked_up_at: new Date().toISOString(),
    picked_up_by: (opts.pickedUpBy || order.customer_name || '').trim()
  };
  if (opts.payFull) {
    patch.dp_amount = Number(order.cost) || 0;
  }
  if (Object.prototype.hasOwnProperty.call(opts, 'pickupPhoto')) {
    patch.pickupPhoto = opts.pickupPhoto || null;
  }
  return updateOrder(id, patch);
}

export async function getOrder(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_ORDERS, 'readonly');
    const req = t.objectStore(STORE_ORDERS).get(Number(id));
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Cari nota berdasarkan nomor nota (hasil scan QR/Barcode atau input manual).
 * Perbandingan case-insensitive; data lama ikut dibackfill field pickup.
 * @param {string} ticketNo
 * @returns {Promise<object|null>}
 */
export async function getOrderByTicket(ticketNo) {
  const key = String(ticketNo ?? '').trim().replace(/\s+/g, '').toUpperCase();
  if (!key) return null;
  const db = await openDB();
  const all = await new Promise((resolve, reject) => {
    const t = db.transaction(STORE_ORDERS, 'readonly');
    const req = t.objectStore(STORE_ORDERS).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
  const found = all.find(o => String(o.ticket_no ?? '').trim().replace(/\s+/g, '').toUpperCase() === key);
  return found ? { ...DEFAULT_ORDER_FIELDS, ...found } : null;
}

export async function deleteOrder(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_ORDERS, 'readwrite');
    t.objectStore(STORE_ORDERS).delete(Number(id));
    t.oncomplete = () => resolve(true);
    t.onerror = () => reject(t.error);
  });
}

export async function getAllOrders() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_ORDERS, 'readonly');
    const req = t.objectStore(STORE_ORDERS).getAll();
    req.onsuccess = () => {
      const rows = req.result || [];
      rows.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
      resolve(rows);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function countOrders() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_ORDERS, 'readonly');
    const req = t.objectStore(STORE_ORDERS).count();
    req.onsuccess = () => resolve(req.result || 0);
    req.onerror = () => reject(req.error);
  });
}

// Generate ticket number: SRV-YYYYMMDD-XXX (daily sequence)
export async function generateTicketNo() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const prefix = `SRV-${y}${m}${day}-`;
  const all = await getAllOrders();
  const sameDay = all.filter(o => (o.ticket_no || '').startsWith(prefix));
  let maxSeq = 0;
  for (const o of sameDay) {
    const n = parseInt((o.ticket_no || '').slice(-3), 10);
    if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
  }
  return prefix + String(maxSeq + 1).padStart(3, '0');
}

// ---------- Backup / Restore ----------
export async function exportAll() {
  const profile = await getProfile();
  const orders = await getAllOrders();
  // Pastikan warna nota (yang juga disimpan di localStorage) ikut terbawa di backup
  let notaColor = profile.nota_color;
  try { notaColor = localStorage.getItem('sn_nota_color') || notaColor; } catch { /* ignore */ }
  return {
    app: 'servis-nota-konter',
    version: 1,
    exported_at: new Date().toISOString(),
    profile: { ...profile, nota_color: notaColor || '#1D4ED8' },
    orders
  };
}

export async function importAll(payload) {
  if (!payload || !Array.isArray(payload.orders) || !payload.profile) {
    throw new Error('Format backup tidak valid');
  }
  const db = await openDB();
  // Clear and restore
  await new Promise((resolve, reject) => {
    const t = db.transaction([STORE_PROFILE, STORE_ORDERS], 'readwrite');
    t.objectStore(STORE_PROFILE).clear();
    t.objectStore(STORE_ORDERS).clear();
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  });
  // Restore profile
  const restoredProfile = { ...DEFAULT_PROFILE, ...payload.profile, id: 1 };
  await saveProfile(restoredProfile);
  // Sinkronkan warna nota ke localStorage agar langsung aktif setelah restore
  try {
    const nc = restoredProfile.nota_color || '#1D4ED8';
    localStorage.setItem('sn_nota_color', nc);
  } catch { /* ignore */ }
  // Restore orders preserving IDs where possible
  for (const o of payload.orders) {
    await new Promise((resolve, reject) => {
      const t = db.transaction(STORE_ORDERS, 'readwrite');
      // Backfill field baru agar backup lama tetap terbaca
      const clean = { ...DEFAULT_ORDER_FIELDS, ...o };
      // Ensure numeric id if present
      if (clean.id != null) clean.id = Number(clean.id);
      const req = t.objectStore(STORE_ORDERS).put(clean);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(t.error);
    });
  }
  return true;
}
