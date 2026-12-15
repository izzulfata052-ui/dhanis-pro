# Deployment Full-Stack GitHub + Vercel + Neon Postgres

Dokumen ini menjelaskan arsitektur produksi **Dhanis Pro** yang berjalan penuh (Frontend Publik + Portal Internal `/admin/` + REST API + Database) di Vercel.

## Pembagian Lapisan

| Lapisan | Layanan | Keterangan |
| --- | --- | --- |
| Frontend Publik & `/admin/` | **Vercel Static + Edge CDN** | HTML/CSS/JS/PWA dengan CSP ketat dan `X-Robots-Tag: noindex, nofollow` untuk `/admin/`. |
| REST API `/api/v1/*` (Online) | **Vercel Serverless Node.js (`api/v1.mjs`)** | Mengimplementasikan auth cookie HMAC HttpOnly, CSRF, RBAC, upload magic-byte, booking, quotation, rental order, invoice, pembayaran, CMS, dan AI streaming. |
| Database (Online) | **Neon Postgres (`dhanis-pro-db`, `sin1`)** | Skema di `database/postgres_schema.sql` dan seed awal via `node scripts/seed-postgres.mjs`. |
| Lingkungan Lokal | **Apache + PHP 8.2 + MariaDB** | Tetap utuh di `api/*.php` dan `database/schema.sql` tanpa konflik. |

## URL Aktif

- **Website Publik:** `https://dhanis-pro.vercel.app/`
- **Portal Internal (Owner / Admin / Staff):** `https://dhanis-pro.vercel.app/admin/`
- **Health Check API:** `https://dhanis-pro.vercel.app/api/v1/health`
- **Repositori GitHub Private (`origin`):** `https://github.com/izzulfata052-ui/dhanis-pro` (auto-deploy aktif dari branch `main`).

## Environment Variables Vercel

- `DATABASE_URL` / `POSTGRES_URL` (otomatis disediakan integrasi Neon `dhanis-pro-db`)
- `SESSION_SECRET` (kunci HMAC cookie `DHANIS_SESSID`)
- `GEMINI_API_KEY` dan `GEMINI_MODEL` (opsional untuk streaming Dhanis AI; fallback katalog deterministik aktif jika tidak diisi)

Jangan pernah meng-commit `.env`, `.env.local`, atau menaruh kredensial ke repositori Git.

## Keamanan & Isolasi File

- `.vercelignore` mengecualikan `api/*.php`, `database/`, `scripts/`, `tests/`, `storage/`, dan `.env*` sehingga source PHP dan SQL tidak pernah diunggah ke Vercel.
- Upload foto produk, foto CMS, dan bukti transfer divalidasi magic-byte (`JPG`/`PNG`/`WebP`/`PDF`, maks 5 MB) dan disimpan di tabel `uploaded_files` (`BYTEA`). Bukti pembayaran hanya disajikan melalui endpoint `GET /api/v1/payments/:code/proof` yang memverifikasi hak akses.
- Portal `/admin/` memiliki `X-Robots-Tag: noindex, nofollow`, timeout idle 4 jam, dan verifikasi `users.is_active = 1` secara real-time di database.

## Verifikasi Setelah Push

```bash
curl -I https://dhanis-pro.vercel.app/
curl -I https://dhanis-pro.vercel.app/admin/
curl https://dhanis-pro.vercel.app/api/v1/health
curl -I https://dhanis-pro.vercel.app/api/index.php
```
