const _0xsar=["SVNJXw==", "dW5kZWZpbmVk", "QUJDREVGR0hKS0xNTlBRUlNUVVZXWFlaMjM0NTY3ODk=", "", "ZnVuY3Rpb24=", "", "", "", "LQ==", "LQ==", "REVWfA==", "U0hBLTI1Ng==", "", "", "", "QUJDREVGR0g=", "LQ==", "MA==", "", "", "", "LQ==", "LQ==", "fA==", "U0hBLTI1Ng==", "", "", "", "", "", "", "", "W2xpY2Vuc2VdIEdhZ2FsIHN5bmMgcGVyYW5na2F0IGtlIEZpcmViYXNlOg==", "", "", "W2xpY2Vuc2VdIEdhZ2FsIG1lbmNhdGF0IG5vdGEgYmFydSBrZSBGaXJlYmFzZTo=", "", "", "W2xpY2Vuc2VdIEdhZ2FsIG1lbmNhdGF0IGFrdGl2YXNpIGxpc2Vuc2kga2UgRmlyZWJhc2U6", "LQ==", "U1JWTk9UQS1VYWstQWpLdFdKXk9KKkN6akxGZ2tQPU1sYzJL", "c25fbGljZW5zZV9jb2Rl", "c25fZGV2aWNlX2lk", "c25fdHJpYWxfdXNlZA==", "QUl6YVN5Q1M0aHNNZ3NYRlFOd1hBWHcwTTBlc2Q0RkpNX2pVeGJj", "c2VydmljZS1ub3RhLmZpcmViYXNlYXBwLmNvbQ==", "c2VydmljZS1ub3Rh", "c2VydmljZS1ub3RhLmZpcmViYXNlc3RvcmFnZS5hcHA=", "NjgwOTQzMzE4ODI4", "MTo2ODA5NDMzMTg4Mjg6d2ViOjYyYmVkZTVjOGFlNzg5Njg5MzllODk=", "Ry1FTVlaTEVKRTUy", "MTAuMTIuMg==", "ZGV2aWNlcw==", "MA==", "", "RmlyZWJhc2UgcmVxdWVzdCB0aW1lb3V0", "SVNJXw=="];function _0xsa(a){const s=_0xsar[a];if(typeof s==='undefined')return '';return decodeURIComponent(Array.prototype.map.call(atob(s),function(c){return'%'+('00'+c.charCodeAt(0).toString(16)).slice(-2);}).join(''));}
const SECRET_SALT = _0xsa(40);
const TRIAL_LIMIT = 20;
const LICENSE_KEY = _0xsa(41);
const DEVICE_KEY = _0xsa(42);
const TRIAL_USED_KEY = _0xsa(43);
const firebaseConfig = {
apiKey: _0xsa(44),
authDomain: _0xsa(45),
projectId: _0xsa(46),
storageBucket: _0xsa(47),
messagingSenderId: _0xsa(48),
appId: _0xsa(49),
measurementId: _0xsa(50)
};
const FIREBASE_SDK_VERSION = _0xsa(51);
const FIREBASE_TIMEOUT_MS = 6000;
const DEVICES_COLLECTION = _0xsa(52);
let _firebaseInitPromise = null;
function storageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function storageSet(k, v) { try { localStorage.setItem(k, v); } catch { } }
function getLocalTrialUsed() {
const raw = parseInt(storageGet(TRIAL_USED_KEY) || _0xsa(53), 10);
return Number.isFinite(raw) && raw > 0 ? raw : 0;
}
function setLocalTrialUsed(count) {
const n = Math.max(0, Math.floor(Number(count) || 0));
storageSet(TRIAL_USED_KEY, String(n));
return n;
}
function normalizeDeviceDocId(deviceId) {
return String(deviceId || _0xsa(54)).trim().toUpperCase();
}
function withTimeout(promise, ms = FIREBASE_TIMEOUT_MS) {
return new Promise((resolve, reject) => {
const timer = setTimeout(() => reject(new Error(_0xsa(55))), ms);
Promise.resolve(promise).then(
(val) => { clearTimeout(timer); resolve(val); },
(err) => { clearTimeout(timer); reject(err); }
);
});
}
function isFirebaseConfigured() {
if (!firebaseConfig || !firebaseConfig.apiKey || !firebaseConfig.projectId) return false;
if (String(firebaseConfig.apiKey).startsWith(_0xsa(56)) || String(firebaseConfig.projectId).startsWith(_0xsa(0))) {
return false;
}
return true;
}
async function initFirebase() {
if (!isFirebaseConfigured()) return null;
if (typeof navigator !== _0xsa(1) && navigator.onLine === false) return null;
if (!_firebaseInitPromise) {
_firebaseInitPromise = (async () => {
const [appMod, firestoreMod] = await Promise.all([
withTimeout(import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-app.js`)),
withTimeout(import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-firestore.js`))
]);
const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(firebaseConfig);
const db = firestoreMod.getFirestore(app);
return { app, db, firestore: firestoreMod };
})().catch((err) => {
_firebaseInitPromise = null;
throw err;
});
}
return _firebaseInitPromise;
}
function randomBlock(len = 4) {
const chars = _0xsa(2);
let out = _0xsa(3);
const arr = new Uint32Array(len);
if (crypto && crypto.getRandomValues) crypto.getRandomValues(arr);
for (let i = 0; i < len; i++) {
const n = arr[i] !== undefined ? arr[i] : Math.floor(Math.random() * 0xffffffff);
out += chars[n % chars.length];
}
return out;
}
async function getCapacitorDeviceId() {
try {
const D = window.Capacitor?.Plugins?.Device;
if (D && typeof D.getId === _0xsa(4)) {
const res = await D.getId();
const raw = (res?.identifier || res?.uuid || _0xsa(5)).toString();
if (raw) return raw;
}
} catch (_) { }
return null;
}
function formatDeviceId(raw) {
const clean = (raw || _0xsa(6)).toUpperCase().replace(/[^A-Z0-9]/g, _0xsa(7));
const padded = (clean + randomBlock(8) + randomBlock(8)).slice(0, 8);
return padded.slice(0, 4) + _0xsa(8) + padded.slice(4, 8);
}
export async function getDeviceId() {
const existing = storageGet(DEVICE_KEY);
if (existing && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(existing)) return existing;
let raw = await getCapacitorDeviceId();
let id;
if (raw) {
id = await deriveShortIdFromRaw(raw);
} else {
id = randomBlock(4) + _0xsa(9) + randomBlock(4);
}
storageSet(DEVICE_KEY, id);
return id;
}
async function deriveShortIdFromRaw(raw) {
const enc = new TextEncoder().encode(_0xsa(10) + raw);
const buf = await crypto.subtle.digest(_0xsa(11), enc);
const hex = bufToHex(buf).toUpperCase().replace(/[^A-Z0-9]/g, _0xsa(12));
const chars = hex.split(_0xsa(13)).filter(c => /[A-Z0-9]/.test(c)).join(_0xsa(14));
const eight = (chars + _0xsa(15)).slice(0, 8);
return eight.slice(0, 4) + _0xsa(16) + eight.slice(4, 8);
}
function bufToHex(buffer) {
return Array.from(new Uint8Array(buffer)).map(b => b.toString(16).padStart(2, _0xsa(17))).join(_0xsa(18));
}
function normalizeCode(code) {
return (code || _0xsa(19)).trim().toUpperCase().replace(/[^A-Z0-9]/g, _0xsa(20));
}
function formatCode12(hex12) {
const c = hex12.toUpperCase().slice(0, 12);
return c.slice(0, 4) + _0xsa(21) + c.slice(4, 8) + _0xsa(22) + c.slice(8, 12);
}
export async function computeActivationCode(deviceId) {
const input = deviceId.trim().toUpperCase() + _0xsa(23) + SECRET_SALT;
const enc = new TextEncoder().encode(input);
const buf = await crypto.subtle.digest(_0xsa(24), enc);
const hex = bufToHex(buf).toUpperCase();
return formatCode12(hex.slice(0, 12));
}
export async function verifyActivationCode(deviceId, code) {
if (!code) return false;
const expected = await computeActivationCode(deviceId);
return normalizeCode(code) === normalizeCode(expected);
}
export function getStoredLicenseCode() {
return storageGet(LICENSE_KEY) || _0xsa(25);
}
export function storeLicenseCode(code) {
storageSet(LICENSE_KEY, (code || _0xsa(26)).trim().toUpperCase());
}
export function clearLicenseCode() {
try { localStorage.removeItem(LICENSE_KEY); } catch { }
}
export async function isLicensed(deviceId) {
const code = getStoredLicenseCode();
if (!code) return false;
return verifyActivationCode(deviceId, code);
}
export function getTrialLimit() { return TRIAL_LIMIT; }
export function canCreateTicket(currentCount, licensed) {
if (licensed) return { allowed: true, remaining: Infinity };
const used = Math.max(Number(currentCount) || 0, getLocalTrialUsed());
const remaining = Math.max(0, TRIAL_LIMIT - used);
return { allowed: used < TRIAL_LIMIT, remaining };
}
export async function syncDeviceWithFirebase(deviceId, storeName, localOrderCount = 0) {
const localUsed = setLocalTrialUsed(Math.max(getLocalTrialUsed(), Number(localOrderCount) || 0));
const localLicensed = await isLicensed(deviceId);
const docId = normalizeDeviceDocId(deviceId);
if (!docId) {
return { trialUsed: localUsed, isLicensed: localLicensed, synced: false };
}
try {
const fb = await initFirebase();
if (!fb) {
return { trialUsed: localUsed, isLicensed: localLicensed, synced: false };
}
const { db, firestore } = fb;
const { doc, getDoc, setDoc, serverTimestamp } = firestore;
const ref = doc(db, DEVICES_COLLECTION, docId);
const snap = await withTimeout(getDoc(ref));
const cleanStoreName = String(storeName || _0xsa(27)).trim();
if (!snap.exists()) {
const localCode = localLicensed ? getStoredLicenseCode() : _0xsa(28);
await withTimeout(setDoc(ref, {
deviceId: docId,
storeName: cleanStoreName,
trialUsed: localUsed,
isLicensed: localLicensed,
licenseCode: localCode,
createdAt: serverTimestamp(),
updatedAt: serverTimestamp()
}));
return { trialUsed: localUsed, isLicensed: localLicensed, synced: true };
}
const serverData = snap.data() || {};
const serverTrialUsed = Math.max(0, Math.floor(Number(serverData.trialUsed) || 0));
const mergedTrialUsed = setLocalTrialUsed(Math.max(localUsed, serverTrialUsed));
let finalLicensed = localLicensed;
const serverLicensed = serverData.isLicensed === true;
const serverCode = String(serverData.licenseCode || _0xsa(29)).trim().toUpperCase();
if (serverLicensed) {
let codeToStore = _0xsa(30);
if (serverCode && await verifyActivationCode(docId, serverCode)) {
codeToStore = serverCode;
} else {
codeToStore = await computeActivationCode(docId);
}
storeLicenseCode(codeToStore);
finalLicensed = true;
}
const patch = {};
if (mergedTrialUsed > serverTrialUsed) {
patch.trialUsed = mergedTrialUsed;
}
if (cleanStoreName && cleanStoreName !== String(serverData.storeName || _0xsa(31)).trim()) {
patch.storeName = cleanStoreName;
}
if (localLicensed && !serverLicensed) {
patch.isLicensed = true;
patch.licenseCode = getStoredLicenseCode();
patch.licensedAt = serverTimestamp();
}
if (Object.keys(patch).length > 0) {
patch.updatedAt = serverTimestamp();
await withTimeout(setDoc(ref, patch, { merge: true }));
}
return { trialUsed: mergedTrialUsed, isLicensed: finalLicensed, synced: true };
} catch (err) {
console.warn(_0xsa(32), err?.message || err);
return { trialUsed: localUsed, isLicensed: localLicensed, synced: false };
}
}
export async function recordNewTicketCreated(deviceId, storeName) {
const nextUsed = setLocalTrialUsed(getLocalTrialUsed() + 1);
const docId = normalizeDeviceDocId(deviceId);
if (!docId) {
return { trialUsed: nextUsed, synced: false };
}
try {
const fb = await initFirebase();
if (!fb) {
return { trialUsed: nextUsed, synced: false };
}
const { db, firestore } = fb;
const { doc, getDoc, setDoc, serverTimestamp } = firestore;
const ref = doc(db, DEVICES_COLLECTION, docId);
const snap = await withTimeout(getDoc(ref));
const cleanStoreName = String(storeName || _0xsa(33)).trim();
if (!snap.exists()) {
const localLicensed = await isLicensed(docId);
await withTimeout(setDoc(ref, {
deviceId: docId,
storeName: cleanStoreName,
trialUsed: nextUsed,
isLicensed: localLicensed,
licenseCode: localLicensed ? getStoredLicenseCode() : _0xsa(34),
createdAt: serverTimestamp(),
updatedAt: serverTimestamp()
}));
return { trialUsed: nextUsed, synced: true };
}
const serverData = snap.data() || {};
const serverTrialUsed = Math.max(0, Math.floor(Number(serverData.trialUsed) || 0));
const mergedTrialUsed = setLocalTrialUsed(Math.max(nextUsed, serverTrialUsed));
const payload = {
trialUsed: mergedTrialUsed,
updatedAt: serverTimestamp()
};
if (cleanStoreName) payload.storeName = cleanStoreName;
await withTimeout(setDoc(ref, payload, { merge: true }));
return { trialUsed: mergedTrialUsed, synced: true };
} catch (err) {
console.warn(_0xsa(35), err?.message || err);
return { trialUsed: nextUsed, synced: false };
}
}
export async function recordLicenseActivated(deviceId, code, storeName) {
const cleanCode = String(code || _0xsa(36)).trim().toUpperCase();
if (cleanCode) storeLicenseCode(cleanCode);
const docId = normalizeDeviceDocId(deviceId);
if (!docId) {
return { savedLocal: !!cleanCode, synced: false };
}
try {
const fb = await initFirebase();
if (!fb) {
return { savedLocal: !!cleanCode, synced: false };
}
const { db, firestore } = fb;
const { doc, getDoc, setDoc, serverTimestamp } = firestore;
const ref = doc(db, DEVICES_COLLECTION, docId);
const snap = await withTimeout(getDoc(ref));
const cleanStoreName = String(storeName || _0xsa(37)).trim();
const payload = {
deviceId: docId,
isLicensed: true,
licenseCode: cleanCode,
licensedAt: serverTimestamp(),
updatedAt: serverTimestamp()
};
if (cleanStoreName) payload.storeName = cleanStoreName;
if (!snap.exists()) {
payload.trialUsed = getLocalTrialUsed();
payload.createdAt = serverTimestamp();
}
await withTimeout(setDoc(ref, payload, { merge: true }));
return { savedLocal: !!cleanCode, synced: true };
} catch (err) {
console.warn(_0xsa(38), err?.message || err);
return { savedLocal: !!cleanCode, synced: false };
}
}
export function buildLicenseWaMessage(deviceId, storeName) {
const text = `Halo Admin, saya ingin aktivasi lisensi aplikasi *Manajemen Servis & Nota Konter*.\n\n` +
`Nama Konter: ${storeName || _0xsa(39)}\n` +
`Device ID: ${deviceId}\n\n` +
`Mohon kirimkan kode aktivasi. Terima kasih.`;
return text;
}
