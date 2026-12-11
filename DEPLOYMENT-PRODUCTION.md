# Panduan Persiapan Deploy Server Produksi Dhanis Pro (`https://www.soundsystemjogja.id/`)

Dokumen ini berisi langkah terstruktur untuk memindahkan **Dhanis Pro** dari lingkungan pengembangan lokal XAMPP ke server produksi HTTPS pada domain `https://www.soundsystemjogja.id/`.

---

## 1. Prasyarat Server Produksi

- **Web Server:** Apache `2.4+` dengan modul `mod_rewrite`, `mod_headers`, dan `mod_deflate` aktif (`AllowOverride All` pada VirtualHost/DocumentRoot). *(Catatan: bila memakai Nginx, konversi aturan `.htaccess` di bagian routing `/api/v1/*` dan blokir folder sensitif ke `location` Nginx).*
- **PHP Runtime:** PHP `8.2+` dengan ekstensi `pdo_mysql`, `mysqli`, `curl`, `openssl`, `mbstring`, `fileinfo`, `intl`, `gd`, `zip`, `json`.
- **Database:** MariaDB `10.4+` / MySQL `8.0+` (`utf8mb4` / `utf8mb4_unicode_ci`).
- **SSL/TLS & Domain:** Sertifikat HTTPS aktif (Let's Encrypt / Cloudflare SSL Full Strict) untuk `soundsystemjogja.id` dan `www.soundsystemjogja.id`.

---

## 2. Pengemasan Bundle Produksi Bersih

Jalankan perintah berikut di komputer lokal untuk memvalidasi kode dan mengemas ZIP bersih tanpa `.env`, `.git`, file uji, maupun data sementara:

```powershell
powershell -ExecutionPolicy Bypass -File "C:\Users\Acer\.gemini\antigravity\scratch\dhanis-pro-prototype\scripts\prepare-production.ps1"
```

Hasil bundle akan dibuat di `dist/dhanis-pro-production-<timestamp>.zip` beserta checksum `.sha256`.

---

## 3. Unggah File & Konfigurasi Izin di Server

1. Ekstrak isi `dhanis-pro-production-<timestamp>.zip` ke DocumentRoot domain (`public_html` atau `/var/www/soundsystemjogja.id`).
2. Pastikan direktori upload bukti pembayaran dapat ditulis oleh proses PHP/web server dan terisolasi dari eksekusi HTTP langsung:
   ```bash
   mkdir -p storage/uploads/payments logs backups
   chmod 750 storage storage/uploads storage/uploads/payments backups logs
   ```
3. Salin `.env.production.example` menjadi `.env`, isi kredensial DB produksi (bukan `root` kosong) dan `GEMINI_API_KEY` valid, lalu kunci izin file:
   ```bash
   cp .env.production.example .env
   nano .env
   chmod 600 .env
   ```
   > **Keamanan:** `api/bootstrap.php` akan otomatis menolak berjalan jika `APP_ENV=production` masih memakai `DB_USERNAME=root` tanpa kata sandi, dan `api/index.php` selalu menonaktifkan pesan detail exception ketika `APP_ENV=production`.

---

## 4. Inisialisasi Database MariaDB Produksi & Akun Awal

1. Buat database dan user khusus hak terbatas di MariaDB/MySQL produksi:
   ```sql
   CREATE DATABASE dhanis_pro CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'dhanis_app_user'@'localhost' IDENTIFIED BY '<GANTI_PASSWORD_DB_KUAT>';
   GRANT SELECT, INSERT, UPDATE, DELETE, LOCK TABLES ON dhanis_pro.* TO 'dhanis_app_user'@'localhost';
   FLUSH PRIVILEGES;
   ```
2. Impor skema, migrasi operasional, dan katalog dasar:
   ```bash
   mysql -u dhanis_app_user -p dhanis_pro < database/schema.sql
   mysql -u dhanis_app_user -p dhanis_pro < database/migrations/002_operational_and_rate_limits.sql
   mysql -u dhanis_app_user -p dhanis_pro < database/seed.sql
   ```
3. **Wajib** buat kata sandi unik yang kuat untuk akun `Owner`, `Admin`, `Staff`, dan akun uji `Customer` via environment variables (min. 12 karakter, `seed-auth-users.php` menolak kata sandi lemah saat `APP_ENV=production`):
   ```bash
   export SEED_OWNER_PASSWORD='<PASSWORD_OWNER_KUAT_MIN_12>'
   export SEED_ADMIN_PASSWORD='<PASSWORD_ADMIN_KUAT_MIN_12>'
   export SEED_STAFF_PASSWORD='<PASSWORD_STAFF_KUAT_MIN_12>'
   export SEED_CUSTOMER_PASSWORD='<PASSWORD_CUSTOMER_KUAT_MIN_12>'
   php scripts/seed-auth-users.php --reset-passwords
   unset SEED_OWNER_PASSWORD SEED_ADMIN_PASSWORD SEED_STAFF_PASSWORD SEED_CUSTOMER_PASSWORD
   ```
   *(Atau bersihkan data booking/quotation contoh di tabel operasional bila Anda ingin database produksi mulai dari 0 transaksi sambil mempertahankan tabel `roles`, `equipment_categories`, `equipment`, dan `users`.)*

---

## 5. Aktivasi HTTPS, Redirect & HSTS

File `.htaccess` di root proyek sudah menyiapkan aturan otomatis:
- **HTTPS 301 Redirect:** Otomatis mengarahkan traffic `http://` pada domain selain `localhost`/`127.0.0.1` menuju `https://` (mendukung TLS langsung dan header proxy `X-Forwarded-Proto`).
- **HSTS (`Strict-Transport-Security`):** Aktif otomatis saat Apache melayani koneksi `HTTPS`.
- **Cookie Sesi `DHANIS_SESSID`:** `api/bootstrap.php` otomatis menyalakan flag `Secure=true`, `HttpOnly=true`, `SameSite=Lax` saat mendeteksi HTTPS (langsung maupun via Cloudflare/reverse proxy).

---

## 6. Checklist Verifikasi Pasca-Deploy (`https://www.soundsystemjogja.id/`)

1. Buka `https://www.soundsystemjogja.id/api/v1/health` -> pastikan HTTP `200`, `"status": "ok"`, `"ai_llm_configured": true`.
2. Buka `http://www.soundsystemjogja.id/` -> pastikan otomatis redirect `301` ke `https://www.soundsystemjogja.id/`.
3. Buka `https://www.soundsystemjogja.id/.env`, `.../storage/`, dan `.../api/operations_service.php` -> pastikan seluruhnya mengembalikan **HTTP `403 Forbidden`**.
4. Login sebagai `owner` dan `admin` -> pastikan cookie `DHANIS_SESSID` berstatus `Secure` + `HttpOnly`, lalu uji streaming `Dhanis AI` (`POST /api/v1/ai/stream`) dan pengajuan booking + upload bukti bayar.
5. Jadwalkan backup harian MariaDB via `cron` (`mysqldump --single-transaction dhanis_pro | gzip > backups/dhanis_pro_$(date +%F).sql.gz`) dengan retensi terkelola di luar DocumentRoot publik.
