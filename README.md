# Dhanis Pro (Dhanis Production / soundsystemjogja.id)

Platform web manajemen penyewaan perlengkapan event dan konsultan **Dhanis AI Agent** untuk mitra **Dhanis Production** (`https://www.soundsystemjogja.id/`), disusun untuk proyek **Mobile Computing Kelompok 6 (`ngargon nyuukk`)**.

## Ringkasan Arsitektur Saat Ini

- **Frontend Aktif:** Responsive Mobile-First Web App (Vanilla ES Modules, HTML5, CSS3, PWA Service Worker) dengan aset visual terverifikasi dari `soundsystemjogja.id`, modul katalog, portofolio, Google Maps Bantul, ulasan klien, serta simulasi 4 peran (`Customer`, `Admin`, `Staff`, `Owner`) dan Dhanis AI Agent.
- **Backend REST API & Database Aktif (XAMPP):** PHP `8.2.12` pada Apache `2.4.58` (`api/bootstrap.php`, `api/index.php`) terhubung via PDO ke MariaDB `10.4.32` (`dhanis_pro`, 19 tabel InnoDB, `utf8mb4_unicode_ci`) dengan endpoint aktif `/api/v1/health`, `/api/v1/categories`, `/api/v1/products`, `/api/v1/inventory/availability`, dan `/api/v1/bookings`.

## Mulai Cepat (Quickstart Lokal)

1. **Buka Workspace di Google Antigravity:**
   Buka direktori `C:\Users\Acer\.gemini\antigravity\scratch\dhanis-pro-prototype` sebagai project root. Aturan workspace tersedia otomatis di `.agents/rules/dhanis-pro-environment.md`.
2. **Akses Aplikasi Full-Stack (Apache + PHP API + MariaDB):**
   Pastikan Apache & MySQL berjalan di XAMPP (`C:\xampp\xampp-control.exe`), lalu buka:
   - Aplikasi Dhanis Pro: `http://localhost/dhanis-pro/`
   - API Health Check: `http://localhost/dhanis-pro/api/v1/health`
   - phpMyAdmin: `http://localhost/phpmyadmin/`
3. **Periksa Lingkungan & Koneksi Database:**
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\check-environment.ps1
   powershell -ExecutionPolicy Bypass -File .\scripts\test-database.ps1
   ```
4. **Mode Frontend Statis Alternatif (Tanpa Apache, Port `4173`):**
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\start-project.ps1
   ```
   Buka `http://127.0.0.1:4173/` (gunakan `.\scripts\stop-project.ps1` untuk menghentikan).
5. **Keamanan `.env`:** File `.env` lokal sudah dibuat dari `.env.example` dan diblokir dari Git (`.gitignore`) maupun HTTP Apache (`.htaccess` 403). Jangan pernah menaruh password produksi atau `AI_API_KEY` di repository Git maupun kode frontend.

## Struktur Direktori Utama

```text
dhanis-pro-prototype/
├── .agents/
│   └── rules/
│       └── dhanis-pro-environment.md
├── .env.example
├── .gitignore
├── index.html
├── manifest.webmanifest
├── sw.js
├── assets/
│   └── images/ (logo, hero, hq, blog, portfolio, brands, reviews)
├── styles/
│   ├── tokens.css
│   └── components.css
├── js/
│   ├── data.js
│   ├── ai-agent.js
│   └── app.js
├── scripts/
│   ├── check-environment.ps1
│   ├── test-database.ps1
│   ├── start-project.ps1
│   ├── stop-project.ps1
│   └── environment-report.ps1
├── docs/
│   └── ENVIRONMENT/
│       └── APACHE-XAMPP-CHANGES-PENDING-APPROVAL.md
├── anti-slop/
│   └── audit-001-2026-12-02.md
├── README.md
├── LOCAL-ENVIRONMENT.md
├── DEVELOPMENT-GUIDE.md
└── ENVIRONMENT-CHECKLIST.md
```

## Dokumentasi Terkait

- [LOCAL-ENVIRONMENT.md](./LOCAL-ENVIRONMENT.md) - Laporan audit sistem, keputusan arsitektur, konfigurasi Apache/PHP/MariaDB, dan info akses lokal.
- [DEVELOPMENT-GUIDE.md](./DEVELOPMENT-GUIDE.md) - Alur kerja harian Google Antigravity + XAMPP, manajemen dependensi, dan Git.
- [ENVIRONMENT-CHECKLIST.md](./ENVIRONMENT-CHECKLIST.md) - Daftar uji verifikasi dan panduan troubleshooting.
- [docs/ENVIRONMENT/APACHE-XAMPP-CHANGES-PENDING-APPROVAL.md](./docs/ENVIRONMENT/APACHE-XAMPP-CHANGES-PENDING-APPROVAL.md) - Rincian perubahan sistem/XAMPP yang menunggu persetujuan pengguna.
