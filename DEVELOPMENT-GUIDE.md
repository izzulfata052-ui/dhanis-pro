# Panduan Pengembangan Harian (Google Antigravity + XAMPP)

Panduan ini menjelaskan alur kerja standar tim Kelompok 6 saat mengembangkan **Dhanis Pro** di Windows 11.

---

## 1. Membuka Proyek di Google Antigravity

1. Buka **Google Antigravity IDE / Antigravity 2.0**.
2. Pilih **Open Folder / Add Project** dan arahkan ke:
   `C:\Users\Acer\.gemini\antigravity\scratch\dhanis-pro-prototype`
3. Konfirmasi **Workspace Trust** hanya untuk folder proyek ini (jangan memberi akses tidak terbatas ke direktori pribadi di luar workspace).
4. Pastikan kebijakan eksekusi AI Agent menggunakan mode aman yang meminta konfirmasi untuk perintah terminal sensitif (`request-review`), bukan mode tanpa batas.
5. Antigravity otomatis membaca aturan kerja proyek di `.agents/rules/dhanis-pro-environment.md`.

---

## 2. Alur Kerja Harian Frontend & Backend

### A. Mengembangkan Frontend (`index.html`, `styles/`, `js/`)
1. Jalankan script audit awal bila baru menyalakan laptop:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\check-environment.ps1
   ```
2. Nyalakan server pratinjau frontend lokal:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\start-project.ps1
   ```
3. Buka `http://127.0.0.1:4173/` di Chrome atau Edge. Gunakan `Ctrl + F5` setelah mengubah file agar Service Worker (`sw.js`) tidak menayangkan cache lama.
4. Uji perubahan pada viewport `375x812` (mobile) dan `1280x800` (desktop), pastikan `0` console error.

### B. Menjalankan XAMPP (Apache + MariaDB + phpMyAdmin)
1. Buka `C:\xampp\xampp-control.exe`.
2. Klik **Start** pada **Apache** dan **MySQL** (MariaDB).
3. Verifikasi layanan:
   - Apache: `http://localhost/`
   - phpMyAdmin: `http://localhost/phpmyadmin`
   - Tes koneksi database via PHP PDO proyek:
     ```powershell
     powershell -ExecutionPolicy Bypass -File .\scripts\test-database.ps1
     ```
4. Setelah selesai coding, klik **Stop** pada MySQL lalu Apache di XAMPP Control Panel sebelum mematikan laptop (menjaga kebersihan tabel InnoDB).

---

## 3. Pengelolaan Environment Variables & Secrets

1. Salin `.env.example` menjadi `.env`:
   ```powershell
   Copy-Item .\env.example .env # atau Copy-Item .\.env.example .\.env
   ```
   Perintah tepat:
   ```powershell
   Copy-Item .\.env.example .\.env
   ```
2. Isi variabel lokal di `.env` (`DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_DATABASE=dhanis_pro`, kredensial DB lokal, dan `AI_API_KEY` server-side bila backend AI sudah aktif).
3. **Larangan Keras:** Jangan memanggil `AI_API_KEY` langsung dari kode browser (`js/*.js`) dan jangan pernah menghapus `.env` dari `.gitignore`.

---

## 4. Manajemen Dependensi & Version Control (Git)

- **Git:** Sebelum melakukan commit pertama, atur identitas Git developer terlebih dahulu (`git config --global user.name` dan `git config --global user.email`), lalu jalankan `git init` di root proyek setelah disetujui.
- **PHP (Bila backend memakai Laravel/PHP + Composer):** Setelah Composer terpasang, gunakan `composer install` mengikuti `composer.lock` (hindari `composer update` otomatis tanpa tinjauan).
- **Node.js (Bila frontend ditingkatkan ke Vite/npm):** Gunakan `npm ci` mengikuti `package-lock.json`.
- **Python (Bila backend AI memakai FastAPI/Uvicorn):** Buat virtual environment lokal proyek (`python -m venv .venv`) dan aktifkan sebelum `pip install -r requirements.txt` agar package global tetap bersih.
