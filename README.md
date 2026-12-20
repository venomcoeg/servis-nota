# Manajemen Servis & Nota Konter (Offline-First)

Aplikasi web ringan untuk manajemen servis HP/elektronik dan cetak nota thermal 58mm.  
Dibuat dengan **HTML + Tailwind CSS (CDN) + Vanilla JavaScript (ES Modules)**, penyimpanan **IndexedDB** (offline 100%), dan siap dibungkus menjadi APK dengan **Capacitor**.

## Fitur
- **Dashboard**: omzet hari ini, unit aktif, filter status, pencarian nota.
- **Nota Servis**: tambah/edit/hapus, nomor nota otomatis (`SRV-YYYYMMDD-XXX`).
- **Status cepat**: MASUK / PROSES / SELESAI / DIAMBIL / BATAL.
- **Kirim WhatsApp**: template pesan rapi (auto konversi `08` → `628`).
- **Cetak Nota Thermal 58mm**: formatter 32 karakter/baris (ESC/POS) + pratinjau + Bluetooth SPP via plugin Capacitor + fallback Print Browser.
- **Pengaturan Konter**: profil toko, footer garansi, MAC printer, test print.
- **Backup & Restore**: export/import database JSON.
- **Lisensi Offline**: trial 20 nota, Device ID (`XXXX-XXXX`), aktivasi SHA-256.
- **Nota Digital**: kartu struk modern + barcode Code128 (dibuat offline dari `ticket_no`), unduh PNG / share gambar via Web Share API.
- **Sudah Diambil & Pelunasan Cepat**: tandai nota diambil (waktu + nama pengambil), checklist di Dashboard/Detail, riwayat pengambilan untuk klaim garansi.
- **Scan QR/Barcode**: cek status nota via kamera (`BarcodeDetector`) atau input/tempel nomor nota; hasil **SUDAH DIAMBIL** / **BELUM DIAMBIL** langsung dari IndexedDB.

## Struktur File
```text
.
├── index.html    # UI utama (mobile-first)
├── app.js        # Logika UI, navigasi, WA, backup/restore
├── db.js         # Helper IndexedDB (store_profile, service_orders)
├── printer.js    # Formatter nota 58mm (32 char) + Bluetooth/print fallback
├── license.js    # Trial 20 nota + Device ID + verifikasi SHA-256
├── keygen.html   # Tool offline generate kode aktivasi (untuk admin)
├── icon.png      # Ikon aplikasi + favicon web (1024x1024, ring putih tipis)
├── vendor/       # capacitor.js + bluetoothserial.js (plugin Bluetooth untuk APK)
├── resources/    # Sumber ikon untuk @capacitor/assets (icon-only / foreground / background / splash)
└── README.md
```

## Cara Menjalankan (Lokal)
Karena menggunakan ES Modules, jalankan lewat web server lokal (bukan buka `file://` langsung).

Contoh:
```bash
# Python
python -m http.server 8080

# atau Node (npx)
npx serve .
```
Lalu buka `http://localhost:8080`.

## Cara Bungkus ke APK (Capacitor)
1. Siapkan project Node dan Capacitor:
   ```bash
   npm init -y
   npm install @capacitor/core @capacitor/cli
   npx cap init "Servis Nota Konter" "com.konter.servisnota" --web-dir=www
   ```
2. Salin file aplikasi (`index.html`, `app.js`, `db.js`, `printer.js`, `license.js`) ke folder `www/`.
3. Tambahkan platform Android:
   ```bash
   npm install @capacitor/android
   npx cap add android
   npx cap copy android
   ```
4. (Opsional, untuk cetak Bluetooth SPP) pasang plugin:
   ```bash
   npm install @e-is/capacitor-bluetooth-serial@cap8
   npx cap sync android
   ```
   - Versi community lama `@capacitor-community/bluetooth-serial` saat ini tidak tersedia di registry npm; pakai fork `@e-is/capacitor-bluetooth-serial` (API `connect({address})`, `write({value})`, `disconnect({address})`).
   - File `vendor/capacitor.js` + `vendor/bluetoothserial.js` sudah disertakan agar plugin terdaftar di webview.
   - Pairing printer dilakukan dari pengaturan Bluetooth Android.
   - Untuk fitur **Scan QR/Barcode**, pastikan `android/app/src/main/AndroidManifest.xml` berisi:
     ```xml
     <uses-permission android:name="android.permission.CAMERA" />
     ```
     Izin diminta saat tombol **Scan** ditekan. Jika kamera/BarcodeDetector tidak tersedia, modal menyediakan input manual/tempel nomor nota.
5. Buka di Android Studio:
   ```bash
   npx cap open android
   ```

## Catatan Printer Bluetooth
- Implementasi di `printer.js` mencoba memanggil plugin Bluetooth Serial secara kompatibel (beberapa varian API).
- Jika plugin/MAC belum tersedia atau koneksi gagal, aplikasi otomatis menyediakan fallback **Print Browser**.
- Format nota dibuat **32 karakter per baris** untuk thermal 58mm.

## Lisensi Offline (Penting)
- Trial: maksimal **20 nota**.
- Device ID: 8 karakter (`XXXX-XXXX`), disimpan lokal (persisten). Di APK akan mencoba ambil dari Capacitor Device API.
- Kode aktivasi: `SHA-256(deviceId + "|" + SECRET_SALT)` ambil 12 hex pertama (uppercase) format `XXXX-XXXX-XXXX`.

### Sebelum Distribusi (WAJIB)
1. Ganti `SECRET_SALT` di:
   - `license.js`
   - `keygen.html`
   (harus sama persis)
2. Ganti nomor WA admin lisensi di `app.js`:
   - cari konstanta `ADMIN_WA_LICENSE` (format `628...`, contoh `6281234567890`)
   - jika masih placeholder, tombol "Beli via WA" akan nonaktif otomatis (mencegah link salah)

## Format Backup
Export menghasilkan file `.json` berisi:
- `profile` (pengaturan konter)
- `orders` (daftar nota servis)

Import akan **mengganti seluruh data** saat ini dengan isi backup (ada konfirmasi).

## Ikon Aplikasi (Android + Web)
Ikon sudah dipasang langsung di:
- `android/app/src/main/res/mipmap-*/ic_launcher.png` + `ic_launcher_round.png` (legacy)
- `android/app/src/main/res/mipmap-*/ic_launcher_foreground.png` (adaptive, full-frame, ring putih tipis)
- `android/app/src/main/res/values/ic_launcher_background.xml` → `#0f1f40`
- `android/app/src/main/res/drawable/ic_launcher_background.xml` → solid `#0f1f40` (tanpa grid putih)

Web: `<link rel="icon">`, `<link rel="apple-touch-icon">`, dan ikon kecil di header memakai `icon.png`.

Sumber ikon ada di folder `resources/`. Untuk regenerate memakai `@capacitor/assets`:
```bash
npm install --save-dev @capacitor/assets
npx @capacitor/assets generate --android
```
Struktur yang dipakai:
```text
resources/
├── icon-only.png        # 1024x1024 — logo + ring putih tipis (legacy)
├── icon-foreground.png  # 1024x1024 — foreground adaptive
├── icon-background.png  # 1024x1024 — solid #0f1f40
└── splash.png           # 1024x1024 — opsional
```
Catatan: `@capacitor/assets` akan menimpa drawable/mipmap yang di-generate; jalankan perintah itu hanya jika ingin memperbarui ikon dari `resources/`.
