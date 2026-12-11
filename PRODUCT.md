# Product Truth: Dhanis Pro

## 1. Identity & Business Reality

- **Product Name:** Dhanis Pro
- **Operating Brand:** Dhanis Production (`https://www.soundsystemjogja.id/`)
- **Headquarter & Warehouse:** Jl. Diponegoro No.12, Babadan, Bantul, Kec. Bantul, Kabupaten Bantul, DIY 55711 (`-7.8805552, 110.3258796`)
- **Service Coverage:** Seluruh DIY (Kota Yogyakarta, Sleman, Bantul, Kulon Progo, Gunungkidul) dan Jawa Tengah sekitar (Klaten, Magelang, Purworejo, Solo)
- **Verified Contact Channels:**
  - WhatsApp & Phone (24 Jam): `(+62) 856-4276-0440` (`https://wa.me/6285642760440`)
  - Email: `dhanispro@gmail.com`
  - Instagram Resmi: `@soundsystemjogja.id` (`4.922+` pengikut)
  - Google Maps Rating: `4.8 / 5.0` (`12` ulasan terverifikasi)
- **Operating Track Record:** Berdiri sejak 2017, 10+ tahun pengalaman produksi, 1.000+ event ditangani, 20+ jenis perlengkapan.

## 2. Core Mission & Users

Dhanis Pro digitalizes end-to-end event equipment rental workflows for four distinct user roles backed by PHP 8.2 + MariaDB (`dhanis_pro`):

1. **Customer / Event Organizer (Public + Registered):** Browse real equipment specifications, check live date-based stock availability, calculate indicative package budgets, consult with the MariaDB-grounded Dhanis AI Agent (Gemini Interactions API SSE), submit multi-day rental requests, track booking codes privately, approve official quotations, upload payment proofs, and print official invoices/receipts.
2. **Admin:** Review incoming bookings, compose and send official quotations, confirm approved deals into Rental Orders (locking stock atomically), issue invoices, verify customer payments and receipts, manage the published equipment catalog, and use the internal Dhanis AI workspace.
3. **Field / Warehouse Staff:** View confirmed event schedules, check off warehouse preparation checklists, dispatch equipment, and record post-event return conditions (triggering automatic maintenance records for damaged or service-needed gear). **Hard Boundary:** Staff never see unit prices, invoices, payments, or revenue figures.
4. **Owner:** Monitor executive KPIs (verified cash-in, unpaid balances, fleet health), review immutable audit logs, export CSV transaction reports, and manage internal staff account activation.

## 3. Non-Negotiable Business Rules

- **BR-001 (RBAC & Registration):** Self-registration always assigns `customer`. Internal roles (`admin`, `staff`, `owner`) are provisioned strictly server-side; only `owner` may activate/deactivate internal accounts.
- **BR-003 (Catalog Grounding):** Public catalog views and Dhanis AI Agent strictly quote published SKU records and policies from MariaDB.
- **BR-005 (Deterministic Availability Locking):** Available units equal `total_units - maintenance_units - damaged_units - buffer_units - locked_allocations` for overlapping date ranges. Confirming a Rental Order executes inside a MariaDB transaction with `SELECT ... FOR UPDATE` row locks.
- **BR-007 (Valid Dates):** Rental start dates cannot be in the past; multi-day bookings require `end_date >= start_date`.
- **BR-008 (Strict Status Lifecycle):** `Submitted` -> `Quotation Sent` -> `Approved` -> `Confirmed` (locks stock) -> `In Progress` (dispatched) -> `Completed` (returned). Quotations never lock stock before Admin confirmation.
- **BR-014 (Commercial Terms):** Indicative catalog prices require an official Admin Quotation for final binding price and out-of-area transport fees. DP is 30% to 50% upon confirmation; final balance is settled on H-0 after installation and check sound.
- **BR-021 (Return Maintenance Coupling):** Marking returned equipment as `Perlu Servis` or `Rusak` automatically creates a `maintenance_records` entry and removes affected units from available stock.

## 4. Technical Stack & Security Invariants

- **Frontend:** Vanilla HTML5, CSS3 (`styles/tokens.css`, `styles/components.css`), Native ES Modules (`js/app.js`, `js/core/*`, `js/views/*`), PWA Service Worker (`sw.js`, excluding `/api/` and `/storage/`).
- **Backend:** Apache 2.4 + PHP 8.2 REST API (`api/index.php`, `api/bootstrap.php`, `api/operations_service.php`, `api/ai_service.php`) + MariaDB 10.4 (`20` tables, `utf8mb4_unicode_ci`).
- **Security Controls:** Strict CSP (`script-src 'self'`), `HttpOnly` + `SameSite=Lax` + HTTPS-aware `Secure` session cookies, CSRF token verification on state mutations, persistent IP rate limits in `api_rate_limits`, magic-byte validated payment proof uploads in non-public `storage/uploads/payments/`, and server-side Gemini API key isolation in `.env`.
