# Dhanis Pro Workspace Rules (Google Antigravity)

1. **Workspace Root:** `C:\Users\Acer\.gemini\antigravity\scratch\dhanis-pro-prototype`. Keep edits scoped to this workspace unless the user explicitly approves external XAMPP/system changes.
2. **Authoritative Guides:** Follow root `AGENTS.md` for engineering and QA workflows, `DESIGN.md` for visual tokens and UI guardrails, and `PRODUCT.md` for verified Dhanis Production facts and business rules (BR-001 to BR-025).
3. **Safety & Permissions:** Never run unrestricted execution modes or auto-approve destructive shell commands. Ask explicit approval before modifying Windows PATH, Windows Services, `C:\xampp` configs, firewall rules, or unrelated databases (`symphonima_db`, `mysql`, `phpmyadmin`).
4. **Secrets & `.env` Protection:** Never commit `.env`, database passwords, or `GEMINI_API_KEY` / `AI_API_KEY` values to Git, frontend JS (`js/`), or markdown documentation. Use `.env.example` or `.env.production.example` as schema templates.
5. **Architecture Alignment:** Frontend is a Vanilla ES Modules PWA (`index.html`, `404.html`, `llms.txt`, `styles/`, `js/`, `assets/`, `sw.js`) under strict CSP (`script-src 'self'`). Backend targets Apache 2.4 + PHP 8.2 + MariaDB 10.4 (`dhanis_pro`, `utf8mb4_unicode_ci`).
6. **UI, Security & Verification Gate:** Keep tap targets `>= 44px`, verified WCAG AA contrast in Light & Dark modes, zero em-dashes, zero horizontal overflow across mobile (`360px`/`375px`) and desktop, no `phpinfo.php` in web root, and run `powershell -ExecutionPolicy Bypass -File tests\run-all.ps1` after changes.
