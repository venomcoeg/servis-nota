/**
 * printer.js - Thermal receipt formatter (58mm, 32 chars/line) + printing helpers.
 *
 * Bluetooth printing (Capacitor):
 * - Designed for @capacitor-community/bluetooth-serial (SPP) style plugins.
 * - On Android, pair the printer in system Bluetooth settings first.
 * - The plugin API shape varies by version; this module tries common variants.
 *
 * Fallback: browser window.print() using a printable receipt preview.
 */

const LINE_WIDTH = 32;

function padRight(str, len) { str = String(str ?? ''); return str.length >= len ? str.slice(0, len) : str + ' '.repeat(len - str.length); }
function padLeft(str, len) { str = String(str ?? ''); return str.length >= len ? str.slice(0, len) : ' '.repeat(len - str.length) + str; }
function center(str, len = LINE_WIDTH) {
  str = String(str ?? '');
  if (str.length >= len) return str.slice(0, len);
  const left = Math.floor((len - str.length) / 2);
  return ' '.repeat(left) + str + ' '.repeat(len - str.length - left);
}
function line(char = '-') { return char.repeat(LINE_WIDTH); }

function wrapText(text, width = LINE_WIDTH) {
  const t = String(text ?? '').trim();
  if (!t) return ['-'];
  const words = t.split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      if (w.length <= width) cur = w;
      else {
        // hard break long word
        let s = w;
        while (s.length > width) { lines.push(s.slice(0, width)); s = s.slice(width); }
        cur = s;
      }
    } else if ((cur + ' ' + w).length <= width) {
      cur += ' ' + w;
    } else {
      lines.push(cur);
      if (w.length <= width) cur = w;
      else {
        let s = w;
        while (s.length > width) { lines.push(s.slice(0, width)); s = s.slice(width); }
        cur = s;
      }
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : ['-'];
}

function formatRupiah(n) {
  const num = Number(n) || 0;
  return 'Rp' + num.toLocaleString('id-ID');
}

function formatDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  const pad = (x) => String(x).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function kv(label, value, width = LINE_WIDTH) {
  // label: value format, wrap value if needed
  const prefix = label + ': ';
  const avail = width - prefix.length;
  const val = String(value ?? '-');
  if (avail <= 6) {
    return wrapText(prefix + val, width);
  }
  if (val.length <= avail) return [prefix + val];
  const lines = [];
  const first = val.slice(0, avail);
  lines.push(prefix + first);
  const rest = val.slice(avail).trim();
  if (rest) {
    const indent = ' '.repeat(prefix.length);
    for (const l of wrapText(rest, width - prefix.length)) {
      lines.push(indent + l);
    }
  }
  return lines;
}

function moneyRow(label, amount, width = LINE_WIDTH) {
  const amt = formatRupiah(amount);
  const space = width - label.length - amt.length;
  if (space >= 1) return label + ' '.repeat(space) + amt;
  return label + '\n' + padLeft(amt, width);
}

/**
 * Build plain-text receipt for 58mm (32 chars).
 * @param {object} order - service order
 * @param {object} profile - store profile
 * @returns {string}
 */
export function buildReceiptText(order, profile) {
  const p = profile || {};
  const o = order || {};
  const out = [];
  out.push(center(p.store_name || 'KONTER', LINE_WIDTH));
  if (p.address) wrapText(p.address, LINE_WIDTH).forEach(l => out.push(center(l, LINE_WIDTH)));
  if (p.phone) out.push(center('WA: ' + p.phone, LINE_WIDTH));
  out.push(line('='));
  out.push(center('NOTA SERVIS', LINE_WIDTH));
  out.push(line('-'));
  kv('No Nota', o.ticket_no || '-').forEach(l => out.push(l));
  kv('Tanggal', formatDate(o.created_at)).forEach(l => out.push(l));
  kv('Status', o.status || '-').forEach(l => out.push(l));
  out.push(line('-'));
  kv('Nama', o.customer_name || '-').forEach(l => out.push(l));
  kv('No HP', o.customer_phone || '-').forEach(l => out.push(l));
  kv('Perangkat', o.device_model || '-').forEach(l => out.push(l));
  if (o.imei) kv('IMEI', o.imei).forEach(l => out.push(l));
  if (o.passcode) kv('Sandi/Pola', o.passcode).forEach(l => out.push(l));
  if (o.accessories) kv('Kelengkapan', o.accessories).forEach(l => out.push(l));
  out.push(line('-'));
  out.push('Keluhan:');
  wrapText(o.issue_desc || '-', LINE_WIDTH).forEach(l => out.push(l));
  if (o.repair_note) {
    out.push('Catatan Teknisi:');
    wrapText(o.repair_note, LINE_WIDTH).forEach(l => out.push(l));
  }
  out.push(line('-'));
  const cost = Number(o.cost) || 0;
  const dp = Number(o.dp_amount) || 0;
  const sisa = Math.max(0, cost - dp);
  out.push(moneyRow('Biaya', cost));
  out.push(moneyRow('DP', dp));
  out.push(moneyRow('Sisa', sisa));
  out.push(line('='));
  const footer = p.receipt_footer || 'Terima kasih.';
  wrapText(footer, LINE_WIDTH).forEach(l => out.push(center(l, LINE_WIDTH)));
  out.push('');
  out.push(center('-- Terima Kasih --', LINE_WIDTH));
  out.push('');
  out.push('');
  return out.join('\n');
}

/**
 * Build ESC/POS bytes for basic thermal printers.
 * Includes init, text, and feed/cut (partial cut where supported).
 */
export function buildEscPos(order, profile) {
  const text = buildReceiptText(order, profile);
  // ESC/POS: init, select codepage/intl (best effort), print text, feed, partial cut
  const init = '\x1B\x40'; // initialize
  const alignLeft = '\x1B\x61\x00';
  // Use GS ! to keep normal font; some printers default fine.
  const body = text.replace(/\n/g, '\r\n');
  const feed = '\r\n\r\n\r\n\r\n';
  const cut = '\x1D\x56\x01'; // partial cut
  return init + alignLeft + body + feed + cut;
}

function getBluetoothPlugin() {
  // Common plugin shapes
  const C = window.Capacitor;
  // @capacitor-community/bluetooth-serial often exposes as BluetoothSerial (community)
  // Some forks expose as BluetoothSerial under Plugins
  const p = C?.Plugins?.BluetoothSerial // @e-is/capacitor-bluetooth-serial (terdaftar via vendor/bluetoothserial.js)
    || C?.Plugins?.BluetoothLeSerial
    || window.bluetoothSerial // cordova style fallback
    || null;
  return p;
}

function isCapacitorNative() {
  try {
    const C = window.Capacitor;
    if (!C) return false;
    if (typeof C.isNativePlatform === 'function') return C.isNativePlatform();
    return !!C.getPlatform && C.getPlatform() !== 'web';
  } catch { return false; }
}

/**
 * Try to connect and send text to a Bluetooth SPP printer.
 * @param {string} mac - printer MAC address
 * @param {string} text - ESC/POS payload string
 */
export async function printBluetooth(mac, text) {
  if (!mac) throw new Error('MAC printer belum diatur. Simpan di Pengaturan.');
  const plugin = getBluetoothPlugin();
  if (!plugin) {
    throw new Error('Plugin Bluetooth Serial tidak tersedia. Jalankan di APK dengan @capacitor-community/bluetooth-serial, atau gunakan Print Browser.');
  }

  // Normalize API differences across plugin versions.
  // Common: connect({ address }) / connect({ macAddress }) / connect(mac)
  //          write({ data }) / write(data)
  //          disconnect()
  const connect = async () => {
    if (typeof plugin.connect === 'function') {
      try { return await plugin.connect({ address: mac }); } catch (e1) {
        try { return await plugin.connect({ macAddress: mac }); } catch (e2) {
          return await plugin.connect(mac);
        }
      }
    }
    // cordova bluetoothSerial style (callback-based)
    if (window.bluetoothSerial && typeof window.bluetoothSerial.connect === 'function') {
      return new Promise((resolve, reject) => window.bluetoothSerial.connect(mac, resolve, reject));
    }
    throw new Error('Metode connect tidak ditemukan pada plugin Bluetooth.');
  };

  const write = async (data) => {
    if (typeof plugin.write === 'function') {
      try { return await plugin.write({ data }); } catch (e1) {
        try { return await plugin.write({ value: data }); } catch (e2) {
          return await plugin.write(data);
        }
      }
    }
    if (window.bluetoothSerial && typeof window.bluetoothSerial.write === 'function') {
      return new Promise((resolve, reject) => window.bluetoothSerial.write(data, resolve, reject));
    }
    throw new Error('Metode write tidak ditemukan pada plugin Bluetooth.');
  };

  const disconnect = async () => {
    try {
      if (typeof plugin.disconnect === 'function') {
        try { await plugin.disconnect({ address: mac }); }
        catch { try { await plugin.disconnect(); } catch { /* ignore */ } }
      } else if (window.bluetoothSerial && typeof window.bluetoothSerial.disconnect === 'function') {
        await new Promise((resolve) => window.bluetoothSerial.disconnect(resolve, resolve));
      }
    } catch { /* ignore */ }
  };

  await connect();
  try {
    await write(text);
  } finally {
    // Some printers need a moment before disconnect; but we keep it simple.
    await disconnect();
  }
  return true;
}

/**
 * High-level print: tries Bluetooth when mac provided and native; else throws to let caller fallback.
 */
export async function printReceipt(order, profile, { forceBrowser = false } = {}) {
  const text = buildEscPos(order, profile);
  const mac = (profile?.printer_mac || '').trim();
  if (!forceBrowser && isCapacitorNative() && mac) {
    await printBluetooth(mac, text);
    return { mode: 'bluetooth' };
  }
  // Browser fallback
  browserPrintText(buildReceiptText(order, profile), profile?.store_name || 'Nota Servis');
  return { mode: 'browser' };
}

/**
 * Browser print fallback: opens a print window with monospace receipt.
 */
export function browserPrintText(plainText, title = 'Nota') {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
  <style>
    @page { size: 58mm auto; margin: 2mm; }
    body { margin:0; padding:0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    pre { margin:0; padding:0; font-size: 10px; line-height: 1.25; white-space: pre-wrap; word-break: break-word; width: 58mm; }
    @media screen { body { background:#f3f4f6; padding:16px; } pre { background:#fff; padding:8px; margin:0 auto; border:1px solid #ddd; } }
  </style></head><body><pre>${escapeHtml(plainText)}</pre>
  <script>window.onload=()=>{window.focus(); window.print(); setTimeout(()=>window.close(), 300);};</script>
  </body></html>`;
  const w = window.open('', '_blank', 'width=320,height=600');
  if (!w) {
    // Popup blocked: fallback to in-page print area
    inPagePrint(plainText);
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}

function inPagePrint(plainText) {
  let area = document.getElementById('print-area');
  if (!area) {
    area = document.createElement('div');
    area.id = 'print-area';
    document.body.appendChild(area);
  }
  area.innerHTML = `<pre style="font-family:ui-monospace,monospace;font-size:10px;line-height:1.25;white-space:pre-wrap;width:58mm">${escapeHtml(plainText)}</pre>`;
  const styleId = 'print-area-style';
  if (!document.getElementById(styleId)) {
    const s = document.createElement('style');
    s.id = styleId;
    s.textContent = `@media print { body * { visibility: hidden !important; } #print-area, #print-area * { visibility: visible !important; } #print-area { position: absolute; left: 0; top: 0; width: 58mm; } } @media screen { #print-area { display:none; } }`;
    document.head.appendChild(s);
  }
  window.print();
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}


/* ============================================================
   NOTA DIGITAL (offline) — Barcode Code128B + kartu PNG
   Tidak memakai API online / library eksternal.
   ============================================================ */

// 107 pola widths Code128 (indeks 0..106). Start B = 104, Stop = 106.
const CODE128_WIDTHS = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
  '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
  '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
  '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
  '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
  '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','233111'
];
const CODE128_START_B = 104;
const CODE128_STOP = 106;

/**
 * Encode teks ke bit Code128B (1 = bar hitam, 0 = spasi putih).
 * Sudah termasuk quiet zone 10 modul di kiri & kanan.
 */
export function encodeCode128B(text) {
  const raw = String(text ?? '').trim() || '-';
  const chars = raw.split('').map(ch => {
    const c = ch.charCodeAt(0) - 32;
    return c >= 0 && c <= 94 ? c : 16; // fallback ke '0' jika di luar ASCII Code B
  });

  // Checksum mod 103: start(104) + sigma(nilai * posisi)
  let sum = CODE128_START_B;
  chars.forEach((c, i) => { sum += c * (i + 1); });
  const checksum = sum % 103;
  const sequence = [CODE128_START_B, ...chars, checksum, CODE128_STOP];

  let bits = '0'.repeat(10); // quiet zone kiri (10 modul putih)
  sequence.forEach((code) => {
    const widths = code === CODE128_STOP
      ? CODE128_WIDTHS[CODE128_STOP] + '2' // tambah final bar 2 modul
      : CODE128_WIDTHS[code];
    for (let i = 0; i < widths.length; i++) {
      const run = Number(widths[i]);
      const bit = i % 2 === 0 ? '1' : '0'; // kode selalu diawali bar
      bits += bit.repeat(run);
    }
  });
  bits += '0'.repeat(10); // quiet zone kanan (10 modul putih)
  return { bits, checksum, text: raw };
}

/** Gambar Code128B ke canvas. 100% offline. */
export function drawCode128(canvas, text, opts = {}) {
  const enc = encodeCode128B(text);
  const module = opts.module || 2;
  const barHeight = opts.barHeight || 70;
  const textHeight = opts.showText === false ? 0 : (opts.textHeight || 24);
  const fg = opts.fg || '#0f172a';
  const bg = opts.bg || '#ffffff';

  const width = Math.max(1, Math.round(enc.bits.length * module));
  const height = barHeight + textHeight;
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = fg;
  let x = 0;
  for (let i = 0; i < enc.bits.length; i++) {
    if (enc.bits[i] === '1') ctx.fillRect(x, 0, module, barHeight);
    x += module;
  }
  if (textHeight) {
    ctx.fillStyle = fg;
    ctx.font = `600 ${Math.max(11, Math.min(16, module * 7))}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(enc.text, width / 2, barHeight + textHeight / 2);
  }
  return canvas;
}

function canvasWrapText(ctx, text, maxWidth, maxLines = 99) {
  const words = String(text ?? '-').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (ctx.measureText(test).width <= maxWidth) cur = test;
    else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length >= maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (!lines.length) lines.push('-');
  return lines;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// --- Nota color helpers (dipakai preview + render PNG) ---
const DEFAULT_NOTA_COLOR = '#1D4ED8';
function normalizeNotaColor(input, fallback = DEFAULT_NOTA_COLOR) {
  let c = String(input || '').trim();
  if (!c) return fallback;
  if (c[0] !== '#') c = '#' + c;
  if (/^#[0-9a-fA-F]{3}$/.test(c)) c = '#' + c.slice(1).split('').map(ch => ch + ch).join('');
  return /^#[0-9a-fA-F]{6}$/.test(c) ? c.toUpperCase() : fallback;
}
function hexToRgb(hex) {
  const h = normalizeNotaColor(hex).slice(1);
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}
function notaTextColor(hex) {
  const { r, g, b } = hexToRgb(hex);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 150 ? '#111827' : '#FFFFFF';
}
function mixHex(hex, target, ratio) {
  const a = hexToRgb(hex);
  const t = hexToRgb(target);
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const k = Math.max(0, Math.min(1, ratio));
  return '#' + [a.r + (t.r - a.r) * k, a.g + (t.g - a.g) * k, a.b + (t.b - a.b) * k]
    .map(v => clamp(v).toString(16).padStart(2, '0')).join('').toUpperCase();
}
function rgbaHex(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}
function resolveNotaColor(profile) {
  // Prioritas: localStorage (pilihan user saat ini) -> profile -> default
  try {
    const ls = localStorage.getItem('sn_nota_color');
    if (ls) return normalizeNotaColor(ls, DEFAULT_NOTA_COLOR);
  } catch { /* ignore */ }
  return normalizeNotaColor(profile?.nota_color, DEFAULT_NOTA_COLOR);
}
function getNotaTheme(profile) {
  const base = resolveNotaColor(profile);
  const text = notaTextColor(base);
  const isDark = text === '#FFFFFF';
  return {
    base,
    text,
    subText: isDark ? 'rgba(255,255,255,.9)' : 'rgba(17,24,39,.78)',
    // gradient: sedikit lebih terang di sisi kanan agar tetap hidup
    gradTo: mixHex(base, isDark ? '#FFFFFF' : '#000000', isDark ? 0.18 : 0.08),
    accentSoft: mixHex(base, '#FFFFFF', 0.88),
    accentBorder: mixHex(base, '#FFFFFF', 0.72),
    accentText: mixHex(base, '#000000', 0.15)
  };
}

/** Render kartu nota digital (termasuk barcode) ke canvas untuk diunduh. */
export function renderDigitalNotaCanvas(canvas, order, profile) {
  const p = profile || {};
  const o = order || {};
  const theme = getNotaTheme(p);
  const W = 760;
  const H = 1240;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Background & kartu
  ctx.fillStyle = '#e8eef7';
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.shadowColor = 'rgba(15,23,42,.18)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, 24, 24, W - 48, H - 48, 28);
  ctx.fill();
  ctx.restore();

  const M = 64;
  const right = W - M;

  // Header (warna kustom)
  const headerGrad = ctx.createLinearGradient(24, 24, W - 24, 192);
  headerGrad.addColorStop(0, theme.base);
  headerGrad.addColorStop(1, theme.gradTo);
  ctx.fillStyle = headerGrad;
  roundRect(ctx, 24, 24, W - 48, 168, 28);
  ctx.fill();
  ctx.fillRect(24, 150, W - 48, 42); // siku bawah header
  ctx.fillStyle = theme.text;
  ctx.textAlign = 'left';
  ctx.font = '800 32px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText((p.store_name || 'KONTER SAYA').slice(0, 30), M, 84);
  ctx.font = '400 17px ui-sans-serif, system-ui, sans-serif';
  ctx.fillStyle = theme.subText;
  ctx.fillText((p.address || '-').slice(0, 52), M, 118);
  ctx.fillText('WA: ' + (p.phone || '-'), M, 148);
  ctx.textAlign = 'right';
  ctx.fillStyle = theme.text;
  ctx.font = '800 18px ui-monospace, monospace';
  ctx.fillText('NOTA DIGITAL', right, 84);
  ctx.fillStyle = theme.subText;
  ctx.font = '500 14px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('Servis & Perangkat', right, 112);

  let y = 232;
  const label = (t) => { ctx.textAlign = 'left'; ctx.fillStyle = '#64748b'; ctx.font = '600 15px ui-sans-serif, system-ui, sans-serif'; ctx.fillText(t, M, y); };
  const value = (t, bold = false) => { ctx.textAlign = 'right'; ctx.fillStyle = '#0f172a'; ctx.font = `${bold ? '800' : '600'} 20px ui-sans-serif, system-ui, sans-serif`; ctx.fillText(String(t ?? '-').slice(0, 32), right, y); };
  const row = (l, v, bold = false, gap = 42) => { label(l); value(v, bold); y += gap; };

  row('No. Nota', o.ticket_no || '-', true);
  row('Tanggal', formatDate(o.created_at));
  row('Status', o.status || '-', true);

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(M, y - 6); ctx.lineTo(right, y - 6); ctx.stroke();
  y += 30;

  row('Nama', o.customer_name || '-');
  row('No. HP', o.customer_phone || '-');
  row('Perangkat', o.device_model || '-', true);
  if (o.imei) row('IMEI', o.imei);
  if (o.passcode) row('Sandi/Pola', o.passcode);

  ctx.strokeStyle = '#e2e8f0';
  ctx.beginPath(); ctx.moveTo(M, y - 6); ctx.lineTo(right, y - 6); ctx.stroke();
  y += 34;

  ctx.textAlign = 'left'; ctx.fillStyle = '#64748b'; ctx.font = '600 15px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('KELUHAN', M, y);
  y += 28;
  ctx.fillStyle = '#0f172a'; ctx.font = '500 19px ui-sans-serif, system-ui, sans-serif';
  const issueLines = canvasWrapText(ctx, o.issue_desc || '-', right - M, 3);
  issueLines.forEach(line => { ctx.fillText(line, M, y); y += 26; });

  if (o.repair_note) {
    y += 6;
    ctx.fillStyle = '#64748b'; ctx.font = '600 15px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('CATATAN TEKNISI', M, y);
    y += 26;
    ctx.fillStyle = '#334155'; ctx.font = '500 17px ui-sans-serif, system-ui, sans-serif';
    canvasWrapText(ctx, o.repair_note, right - M, 2).forEach(line => { ctx.fillText(line, M, y); y += 24; });
  }

  // Ringkasan biaya
  y = Math.max(y + 12, 650);
  const boxY = y;
  const boxW = (right - M - 24) / 3;
  const cost = Number(o.cost) || 0;
  const dp = Number(o.dp_amount) || 0;
  const sisa = Math.max(0, cost - dp);
  const boxes = [
    { l: 'TOTAL BIAYA', v: formatRupiah(cost), c: theme.base, bg: theme.accentSoft, border: theme.accentBorder },
    { l: 'DP / BAYAR', v: formatRupiah(dp), c: '#b45309', bg: '#f8fafc', border: '#e2e8f0' },
    { l: 'SISA', v: formatRupiah(sisa), c: sisa > 0 ? '#dc2626' : '#15803d', bg: '#f8fafc', border: '#e2e8f0' }
  ];
  boxes.forEach((b, i) => {
    const bx = M + i * (boxW + 12);
    ctx.fillStyle = b.bg;
    roundRect(ctx, bx, boxY, boxW, 96, 14);
    ctx.fill();
    ctx.strokeStyle = b.border;
    roundRect(ctx, bx, boxY, boxW, 96, 14);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748b'; ctx.font = '700 13px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(b.l, bx + boxW / 2, boxY + 30);
    ctx.fillStyle = b.c; ctx.font = '800 20px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(b.v, bx + boxW / 2, boxY + 66);
  });
  y = boxY + 130;

  // Footer garansi
  ctx.textAlign = 'center'; ctx.fillStyle = '#475569';
  ctx.font = '500 16px ui-sans-serif, system-ui, sans-serif';
  canvasWrapText(ctx, p.receipt_footer || 'Terima kasih.', right - M, 2)
    .forEach(line => { ctx.fillText(line, W / 2, y); y += 24; });

  // Panel barcode
  const panelY = 930;
  ctx.fillStyle = '#f8fafc';
  roundRect(ctx, M, panelY, right - M, 230, 16);
  ctx.fill();
  ctx.strokeStyle = theme.accentBorder;
  roundRect(ctx, M, panelY, right - M, 230, 16);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = theme.accentText;
  ctx.font = '700 13px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('SCAN UNTUK CEK NOTA', W / 2, panelY + 26);

  const enc = encodeCode128B(o.ticket_no || '-');
  const bw = right - M - 40;
  const moduleX = bw / enc.bits.length;
  const barTop = panelY + 48;
  const barH = 132;
  ctx.fillStyle = '#0f172a';
  let bx = M + 20;
  for (let i = 0; i < enc.bits.length; i++) {
    if (enc.bits[i] === '1') ctx.fillRect(bx, barTop, moduleX, barH);
    bx += moduleX;
  }
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 18px ui-monospace, monospace';
  ctx.fillText(enc.text, W / 2, panelY + 206);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 13px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('Tunjukkan nota ini saat klaim garansi • Dibuat offline', W / 2, H - 54);

  return canvas;
}

/** Blob PNG dari kartu nota digital. */
export function buildDigitalNotaBlob(order, profile) {
  const canvas = document.createElement('canvas');
  renderDigitalNotaCanvas(canvas, order, profile);
  if (canvas.toBlob) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('Gagal membuat PNG')), 'image/png');
    });
  }
  return fetch(canvas.toDataURL('image/png')).then(r => r.blob());
}

function triggerDownloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Unduh nota digital sebagai .png. */
export async function downloadDigitalNota(order, profile) {
  const blob = await buildDigitalNotaBlob(order, profile);
  const name = `${String(order?.ticket_no || 'nota').replace(/[^A-Za-z0-9_-]/g, '_')}-nota-digital.png`;
  triggerDownloadBlob(blob, name);
  return name;
}

/**
 * Share gambar nota digital.
 * - navigator.share({files}) dipakai jika didukung (APK Android / browser modern).
 * - Jika tidak, file PNG tetap diunduh agar bisa dikirim manual via WhatsApp.
 */
export async function shareDigitalNota(order, profile) {
  const blob = await buildDigitalNotaBlob(order, profile);
  const name = `${String(order?.ticket_no || 'nota').replace(/[^A-Za-z0-9_-]/g, '_')}-nota-digital.png`;
  const file = typeof File === 'function' ? new File([blob], name, { type: 'image/png' }) : null;
  let canShareFiles = false;
  try {
    canShareFiles = !!file
      && typeof navigator !== 'undefined'
      && typeof navigator.share === 'function'
      && typeof navigator.canShare === 'function'
      && navigator.canShare({ files: [file] });
  } catch { canShareFiles = false; }

  if (canShareFiles) {
    try {
      await navigator.share({
        files: [file],
        title: `Nota ${order?.ticket_no || ''}`,
        text: `Nota digital ${order?.ticket_no || ''} dari ${profile?.store_name || 'konter'}`
      });
      return { mode: 'share' };
    } catch (e) {
      if (e && e.name === 'AbortError') return { mode: 'cancelled' };
      // fallback ke download di bawah
    }
  }
  triggerDownloadBlob(blob, name);
  return { mode: 'download', filename: name };
}

/** HTML kartu nota digital untuk pratinjau di modal (canvas barcode diisi app.js). */
export function digitalNotaPreviewHtml(order, profile) {
  const p = profile || {};
  const o = order || {};
  const theme = getNotaTheme(p);
  const cost = Number(o.cost) || 0;
  const dp = Number(o.dp_amount) || 0;
  const sisa = Math.max(0, cost - dp);
  const statusClass = { MASUK: 'badge-blue', PROSES: 'badge-amber', SELESAI: 'badge-green', DIAMBIL: 'badge-slate', BATAL: 'badge-red' }[o.status] || 'badge-slate';
  const headerStyle = `background:linear-gradient(135deg, ${theme.base}, ${theme.gradTo}); color:${theme.text};`;
  const subStyle = `color:${theme.subText};`;
  const accentStyle = `border-color:${theme.accentBorder};`;
  return `
    <div class="digital-nota-card" style="--nota-accent:${theme.base}; --nota-accent-soft:${theme.accentSoft}; --nota-accent-border:${theme.accentBorder}; --nota-accent-text:${theme.accentText};">
      <div class="digital-nota-header" style="${headerStyle}">
        <div class="min-w-0">
          <div class="digital-store" style="color:${theme.text};">${escapeHtml(p.store_name || 'KONTER SAYA')}</div>
          <div class="digital-sub" style="${subStyle}">${escapeHtml(p.address || '-')}</div>
          <div class="digital-sub" style="${subStyle}">WA: ${escapeHtml(p.phone || '-')}</div>
        </div>
        <div class="digital-tag" style="color:${theme.subText};">NOTA<br>DIGITAL</div>
      </div>
      <div class="digital-body">
        <div class="digital-row"><span>No. Nota</span><strong>${escapeHtml(o.ticket_no || '-')}</strong></div>
        <div class="digital-row"><span>Tanggal</span><span>${escapeHtml(formatDate(o.created_at))}</span></div>
        <div class="digital-row"><span>Status</span><span class="badge ${statusClass}">${escapeHtml(o.status || '-')}</span></div>
        <div class="digital-rule" style="${accentStyle}"></div>
        <div class="digital-row"><span>Nama</span><strong>${escapeHtml(o.customer_name || '-')}</strong></div>
        <div class="digital-row"><span>No. HP</span><span>${escapeHtml(o.customer_phone || '-')}</span></div>
        <div class="digital-row"><span>Perangkat</span><strong>${escapeHtml(o.device_model || '-')}</strong></div>
        ${o.imei ? `<div class="digital-row"><span>IMEI</span><span>${escapeHtml(o.imei)}</span></div>` : ''}
        ${o.passcode ? `<div class="digital-row"><span>Sandi/Pola</span><span>${escapeHtml(o.passcode)}</span></div>` : ''}
        <div class="digital-rule" style="${accentStyle}"></div>
        <div class="digital-label" style="color:${theme.accentText};">KELUHAN</div>
        <div class="digital-issue">${escapeHtml(o.issue_desc || '-')}</div>
        ${o.repair_note ? `<div class="digital-label mt-2" style="color:${theme.accentText};">CATATAN TEKNISI</div><div class="digital-issue">${escapeHtml(o.repair_note)}</div>` : ''}
        <div class="digital-totals">
          <div style="border-color:${theme.accentBorder}; background:${theme.accentSoft};"><span>Total Biaya</span><strong style="color:${theme.accentText};">${escapeHtml(formatRupiah(cost))}</strong></div>
          <div><span>DP / Bayar</span><strong>${escapeHtml(formatRupiah(dp))}</strong></div>
          <div class="${sisa > 0 ? 'digital-sisa' : 'digital-lunas'}"><span>Sisa</span><strong>${escapeHtml(formatRupiah(sisa))}</strong></div>
        </div>
        ${o.picked_up_at ? `<div class="digital-pickup">Diambil ${escapeHtml(formatDate(o.picked_up_at))}${o.picked_up_by ? ' · ' + escapeHtml(o.picked_up_by) : ''}</div>` : ''}
        <div class="digital-footer">${escapeHtml(p.receipt_footer || 'Terima kasih.')}</div>
        <div class="digital-barcode-wrap" style="${accentStyle}">
          <div class="digital-barcode-title" style="color:${theme.accentText};">SCAN UNTUK CEK NOTA</div>
          <canvas id="digital-barcode" class="digital-barcode" aria-label="Barcode ${escapeHtml(o.ticket_no || '')}"></canvas>
          <div class="digital-barcode-text">${escapeHtml(o.ticket_no || '-')}</div>
        </div>
      </div>
    </div>`;
}

/**
 * Return receipt as safe HTML for on-screen preview.
 */
export function receiptPreviewHtml(order, profile) {
  const text = buildReceiptText(order, profile);
  return `<pre class="receipt-preview">${escapeHtml(text)}</pre>`;
}

export function getLineWidth() { return LINE_WIDTH; }
export { formatRupiah, formatDate };
