# Checklist Verifikasi Lingkungan & Troubleshooting

---

## 1. Ringkasan Hasil Uji Terverifikasi (3 Desember 2026)

| Uji | Ekspektasi | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- |
| Audit Sistem (`scripts/check-environment.ps1`) | Seluruh tool & port terbaca akurat | `git`, `node`, `npm`, `python`, `pip`, `agy`, `php 8.2.12`, `composer 2.11.3` semua `Ready`; port `80`, `443`, `3306`, `4173` aktif | **PASS** |
| PHP Config & Ekstensi | `Asia/Jakarta`, 11 ekstensi aktif, 0 warning | `PHP_VERSION=8.2.12`, `PHP_TZ=Asia/Jakarta`, seluruh 11 ekstensi `ON`, 0 warning | **PASS** |
| Apache Config & Alias | `httpd.exe -t` `Syntax OK` & HTTP 200 | `Syntax OK`; `http://localhost/`, `http://localhost/phpmyadmin/`, dan `http://localhost/dhanis-pro/` -> HTTP `200` | **PASS** |
| MariaDB & `scripts/test-database.ps1` | Terhubung, `dhanis_pro` ada, 19 tabel, `utf8mb4` | `DB_CONNECTED=OK`, `10.4.32-MariaDB`, `dhanis_pro`, `TABLE_COUNT=19`, `utf8mb4_unicode_ci` (`exit=0`) | **PASS** |
| PHP REST API (`/api/v1/*`) | `health`, `categories`, `products`, `availability`, `bookings` HTTP 200 | Semua 5 grup endpoint HTTP `200`; `availability` BR-005 mengembalikan `total=2, booked=1, available=1` | **PASS** |
| Keamanan `.htaccess` & `.gitignore` | File sensitif diblokir HTTP 403 & `.env` diabaikan Git | 6 target sensitif (`.env`, `.git/HEAD`, `schema.sql`, `test-database.ps1`, `.agents/...`) -> HTTP `403`; `git check-ignore .env` cocok | **PASS** |
| Lint Kode Sumber | 0 syntax error PHP & JS | `php -l` (`bootstrap.php`, `index.php`) OK; `node --check` (`app.js`) OK | **PASS** |

---

## 2. Daftar Periksa Kesiapan Developer

- [x] PHP `8.2.12` (`Asia/Jakarta`, `gd`, `intl`, `zip`, `openssl`, `pdo_mysql`, `mysqli`), Composer `2.11.3`, dan `mysql` masuk User PATH.
- [x] Apache Alias `http://localhost/dhanis-pro/` dan `.htaccess` proteksi lokal aktif (`Require local`, `Options -Indexes`).
- [x] MariaDB `dhanis_pro` (`utf8mb4_unicode_ci`) berisi 19 tabel PRD + seed awal terverifikasi.
- [x] Backend PHP REST API (`/api/v1/health`, `/categories`, `/products`, `/inventory/availability`, `/bookings`) aktif dan terhubung ke MariaDB.
- [x] Repositori Git lokal (`.git`) aktif dengan `.env` dilindungi `.gitignore`.
- [ ] Tindakan manual di antarmuka desktop Anda: buka `C:\Users\Acer\.gemini\antigravity\scratch\dhanis-pro-prototype` sebagai **Active Workspace** di Google Antigravity, serta isi `AI_API_KEY` di `.env` jika akan menghubungkan provider LLM eksternal.

---

## 3. Catatan Troubleshooting yang Ditemukan & Diselesaikan

1. **Duplicate OpenSSL Warning di `php.ini`:** Mengaktifkan `;extension=openssl` sempat memunculkan warning `Module "openssl" is already loaded` karena `openssl` sudah dimuat pada build PHP XAMPP. Baris dikembalikan ke komentar sehingga 0 warning dan `extension_loaded('openssl')` tetap `ON`.
2. **PowerShell `$Args` Collision di `check-environment.ps1`:** Parameter fungsi `$Args` menimpa variabel otomatis `$args` sehingga memanggil `python` tanpa argumen. Diperbaiki menjadi `$ToolArgs` -> script selesai normal (`exit=0`).
3. **PowerShell Quote Stripping di `test-database.ps1`:** Pemanggilan `php -r` menanggalkan tanda kutip ganda; diubah ke pipa stdin (`$phpCode | & $XamppPhp`) -> keluar bersih `DB_CONNECTED=OK` (`exit=0`).
4. **Child Process Lifetime di Windows Job Object:** Menjalankan `httpd.exe`/`mysqld.exe` di sesi non-daemon membuat proses tertutup saat sesi shell selesai. Apache dan MariaDB dijalankan sebagai proses daemon terpisah (atau via XAMPP Control Panel) agar tetap aktif.
