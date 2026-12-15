# Deployment GitHub + Vercel (Frontend Statis)

Dokumen ini menjelaskan integrasi repositori **Dhanis Pro** ke GitHub dan Vercel.

## Pembagian Peran

| Lapisan | Hosting | Keterangan |
| --- | --- | --- |
| Frontend (HTML/CSS/JS/PWA) | **Vercel** | Demo statis, cepat, dan otomatis deploy dari GitHub. |
| REST API PHP 8.2 | **Apache/XAMPP** atau hosting produksi | Tidak dapat berjalan native di Vercel. |
| Database MariaDB | **MariaDB lokal/produksi** | Tidak disertakan ke Vercel. |

Di domain Vercel (`*.vercel.app`), `hasLocalPhpApi()` mengembalikan `false`, sehingga aplikasi memakai data katalog lokal dan menonaktifkan login/registrasi yang memerlukan backend. Semua fitur backend tetap berfungsi saat dibuka melalui Apache.

## 1. GitHub

Repositori: `https://github.com/izzulfata052-ui/dhanis-pro` (private, remote `origin`). Repo lama disimpan sebagai remote `legacy` (`dhanis-pro-prototype`).

```bash
git add -A
git commit -m "chore: inisialisasi Dhanis Pro dan konfigurasi deploy Vercel"
git push -u origin main
```

Berkas rahasia seperti `.env`, `storage/uploads/payments/*`, `dist/`, dan `backups/` sudah dikecualikan oleh `.gitignore`.

## 2. Vercel

### Opsi A: Deploy dari CLI (preview/claim)

```bash
npx vercel@latest login
npx vercel@latest link
npx vercel@latest deploy
npx vercel@latest deploy --prod
```

Untuk deploy sementara tanpa login:

```bash
npx vercel@latest deploy --temporary
```

URL yang muncul dapat diklaim ke akun Vercel setelah login.

### Opsi B: Integrasi Git (disarankan untuk auto-deploy)

1. Buka [vercel.com/new](https://vercel.com/new) lalu import repo GitHub `dhanis-pro`.
2. Framework Preset: **Other**. Build Command dan Output Directory dibiarkan kosong.
3. Root Directory: `.` (root repo).
4. Klik **Deploy**. Setiap `git push` ke `main` akan memicu deployment baru.

### Berkas Konfigurasi

- `vercel.json` menyamakan header keamanan Apache: CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP, HSTS, serta aturan cache.
- `.vercelignore` memastikan `api/`, `database/`, `scripts/`, `tests/`, `storage/`, dokumentasi internal, dan berkas `.env` **tidak pernah diunggah** ke Vercel. Tanpa berkas ini, source PHP dan SQL berisiko tersaji sebagai file statis.
- `404.html` di root otomatis dipakai Vercel sebagai halaman 404.

## 3. Verifikasi Setelah Deploy

```bash
curl -I https://<domain-vercel>/
curl -I https://<domain-vercel>/assets/images/logo/dhanis-production-logo.png
curl -I https://<domain-vercel>/api/v1/health
```

Hasil yang diharapkan:

- `/` mengembalikan `200` dengan header CSP dan `Cache-Control: no-cache`.
- Aset di `/assets/` mengembalikan `200` dengan `Cache-Control: public, max-age=604800`.
- `/api/v1/health` mengembalikan `404` (bukan source PHP), karena backend tidak disertakan.

## 4. Catatan

- Vercel **bukan** pengganti hosting produksi `soundsystemjogja.id` selama API masih PHP + MariaDB.
- Jangan menaruh `GEMINI_API_KEY` atau kredensial database di environment Vercel untuk frontend statis; kunci tersebut hanya boleh berada di server PHP.
- Jika nanti Vercel dihubungkan ke domain kustom dan backend dipindahkan, perbarui `hasLocalPhpApi()` dan `connect-src` pada CSP.
- Setiap perubahan `styles/*.css`, `js/theme-init.js`, atau `js/app.js` tetap wajib menaikkan `?v=` dan `CACHE_NAME` sesuai `AGENTS.md`.
