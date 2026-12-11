import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BASE_URL = process.env.DHANIS_BASE_URL || 'http://localhost/dhanis-pro';

function hexToRgb(hex) {
  const clean = hex.replace('#', '').trim();
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16)
  ];
}

function relLum([r, g, b]) {
  const conv = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * conv(r) + 0.7152 * conv(g) + 0.0722 * conv(b);
}

function contrastRatio(hex1, hex2) {
  const l1 = relLum(hexToRgb(hex1));
  const l2 = relLum(hexToRgb(hex2));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function walkFiles(dir, exts, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['.git', 'node_modules', 'backups', 'logs', 'storage', 'anti-slop', 'dist'].includes(entry.name)) continue;
      walkFiles(full, exts, out);
    } else if (exts.includes(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

async function main() {
  console.log('=== CSP, Security Headers, Design System, Agent-Readiness & Hygiene Suite ===');

  // 1. Live HTTP CSP, COOP, CORP & Security headers + Pre-rendered LCP Hero
  const homeRes = await fetch(`${BASE_URL}/`);
  assert.equal(homeRes.status, 200, 'Home page must return 200');
  const csp = homeRes.headers.get('content-security-policy') || '';
  assert.ok(csp.includes("script-src 'self'"), `CSP must enforce script-src 'self', got: ${csp}`);
  assert.ok(!csp.includes("script-src 'self' 'unsafe-inline'"), 'CSP script-src must NOT include unsafe-inline');
  assert.equal(homeRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(homeRes.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.equal(homeRes.headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups');
  assert.equal(homeRes.headers.get('cross-origin-resource-policy'), 'same-origin');
  const homeHtml = await homeRes.text();
  assert.ok(homeHtml.includes('./js/theme-init.js'), 'index.html must load external js/theme-init.js');
  assert.ok(!homeHtml.includes('savedPrefs = JSON.parse'), 'index.html must not contain inline theme script');
  assert.ok(homeHtml.includes('href="./llms.txt"'), 'index.html must advertise llms.txt');
  assert.ok(homeHtml.includes('<h1 id="hero-heading"'), 'index.html must pre-render semantic LCP hero shell inside <main>');
  assert.ok(homeHtml.includes('id="right-side-nav"') && homeHtml.includes('id="right-nav-ai-link"') && homeHtml.includes('id="right-nav-wa-link"'), 'index.html must include right-side quick nav for Dhanis AI Agent and WhatsApp');
  assert.ok(homeHtml.includes('hero-slide-1.webp') && homeHtml.includes('fetchpriority="high"'), 'index.html must pre-render hero LCP image with fetchpriority="high"');
  console.log('[PASS] CSP, COOP/CORP headers & pre-rendered LCP hero verified on live Apache');

  // 2. Public llms.txt & Custom Branded 404 Page
  const llmsRes = await fetch(`${BASE_URL}/llms.txt`);
  assert.equal(llmsRes.status, 200, 'llms.txt must return 200 OK');
  const llmsBody = await llmsRes.text();
  assert.ok(llmsBody.includes('Dhanis Production') && llmsBody.includes('/api/v1/products'), 'llms.txt must summarize Dhanis Production and public endpoints');

  const notFoundRes = await fetch(`${BASE_URL}/halaman-yang-tidak-ada-cek-404`);
  assert.equal(notFoundRes.status, 404, 'Unknown path must return HTTP 404');
  const notFoundBody = await notFoundRes.text();
  assert.ok(notFoundBody.includes('HTTP 404 | HALAMAN TIDAK DITEMUKAN'), 'Apache 404 must render custom branded 404.html');
  console.log('[PASS] Public llms.txt (200) & custom branded 404.html (404) verified live');

  // 3. Sensitive paths must return 403 Forbidden
  const blockedPaths = [
    '/.env',
    '/.impeccable/design.json',
    '/.agents/rules/dhanis-pro-environment.md',
    '/DESIGN.md',
    '/AGENTS.md',
    '/PRODUCT.md',
    '/api/bootstrap.php',
    '/api/ai_service.php',
    '/api/operations_service.php',
    '/storage/',
    '/storage/uploads/payments/.gitkeep',
    '/backups/',
    '/dist/',
    '/tests/api-e2e.mjs',
    '/scripts/backup-database.ps1',
    '/database/schema.sql'
  ];
  for (const p of blockedPaths) {
    const r = await fetch(`${BASE_URL}${p}`);
    assert.ok(r.status === 403 || r.status === 404, `Path ${p} must be blocked (403/404), got ${r.status}`);
    if (p !== '/backups/' && p !== '/dist/') {
      assert.equal(r.status, 403, `Existing sensitive path ${p} must return 403 Forbidden, got ${r.status}`);
    }
  }
  assert.ok(!fs.existsSync(path.join(ROOT, 'backend')), 'Empty backend/ directory must be removed');
  console.log('[PASS] Sensitive paths & internal docs blocked (403) on live Apache');

  // 4. Governance & Design System files present and valid
  for (const doc of ['DESIGN.md', 'PRODUCT.md', 'AGENTS.md', 'llms.txt', '404.html', '.impeccable/design.json']) {
    const fullPath = path.join(ROOT, doc);
    assert.ok(fs.existsSync(fullPath), `Missing required project file: ${doc}`);
    const txt = fs.readFileSync(fullPath, 'utf8');
    assert.ok(!txt.includes('\u2014'), `Found forbidden em-dash in ${doc}`);
  }
  const sidecar = JSON.parse(fs.readFileSync(path.join(ROOT, '.impeccable/design.json'), 'utf8'));
  assert.equal(sidecar.schemaVersion, 2, 'Sidecar must use schemaVersion 2');
  assert.ok(Array.isArray(sidecar.components) && sidecar.components.length >= 5, 'Sidecar must include >= 5 components');
  console.log('[PASS] DESIGN.md, PRODUCT.md, AGENTS.md, llms.txt, 404.html & .impeccable/design.json validated');

  // 5. Responsive WebP variants check
  for (const sub of ['portfolio', 'blog']) {
    const dir = path.join(ROOT, 'assets', 'images', sub);
    const jpgs = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg'));
    assert.ok(jpgs.length > 0, `Expected JPG files in assets/images/${sub}`);
    for (const jpg of jpgs) {
      const stem = jpg.slice(0, -4);
      for (const w of [480, 960]) {
        const webpPath = path.join(dir, `${stem}-${w}w.webp`);
        assert.ok(fs.existsSync(webpPath), `Missing WebP variant: ${webpPath}`);
        assert.ok(fs.statSync(webpPath).size > 500, `WebP variant too small: ${webpPath}`);
      }
    }
  }
  console.log('[PASS] All 36 responsive WebP variants (-480w, -960w) verified');

  // 6. Manifest, JSON-LD reviewCount factual consistency, sitemap.xml, robots.txt
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.ok(manifest.name && Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  const ldMatch = homeHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'JSON-LD script missing in index.html');
  const ld = JSON.parse(ldMatch[1]);
  assert.equal(ld['@type'], 'LocalBusiness');
  assert.equal(ld.aggregateRating.ratingValue, '4.8');
  assert.equal(ld.aggregateRating.reviewCount, '12', 'JSON-LD reviewCount must match verified 12 Google reviews');
  assert.ok(ld.url.startsWith('https://'));
  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes('https://www.soundsystemjogja.id/') && !sitemap.includes('#'));
  console.log('[PASS] Manifest, JSON-LD (4.8 / 12 verified reviews), and sitemap.xml validated');

  // 7. CSS brace balance & WCAG AA Light/Dark contrast matrix
  for (const cssFile of ['styles/tokens.css', 'styles/components.css']) {
    const css = fs.readFileSync(path.join(ROOT, cssFile), 'utf8');
    const opens = (css.match(/\{/g) || []).length;
    const closes = (css.match(/\}/g) || []).length;
    assert.equal(opens, closes, `Unbalanced braces in ${cssFile}: {=${opens}, }=${closes}`);
  }
  const compCss = fs.readFileSync(path.join(ROOT, 'styles/components.css'), 'utf8');
  assert.ok(!compCss.includes('hero-live-dot') && !compCss.includes('pulse-ring'), 'Pulsing hero status dot slop must stay removed');
  assert.ok(!compCss.includes('border-left: 3px') && !compCss.includes('border-left: 4px'), 'One-sided accent border bars must stay removed');
  assert.ok(!compCss.includes('.equip-visual-overlay') && !compCss.includes('.portfolio-bento'), 'Photo overlay stamps and bento grid mosaics must stay removed');
  assert.ok(!compCss.includes('.reveal-on-scroll') && !compCss.includes('marquee-scroll-left'), 'Scroll opacity fade traps and infinite logo marquees must stay removed');
  assert.ok(!compCss.includes('.stage-display-accent') && !compCss.includes('.floating-fab'), 'Single-word accent H1 highlight and floating overlay pills must stay removed');
  assert.ok(!compCss.includes('.obsidian-chapter') && !compCss.includes('.estimator-total-box') && !compCss.includes('2DD4BF') && !compCss.includes('--color-obsidian'), 'Dark neon-cyan estimator box and broken obsidian vars must stay removed');
  assert.ok(!compCss.includes('linear-gradient') && !compCss.includes('radial-gradient') && !compCss.includes('conic-gradient') && !compCss.includes('backdrop-filter') && !compCss.includes('color-mix('), 'AI-slop CSS gradients and frosted glass blurs must stay removed');
  assert.ok(!homeHtml.includes('fonts.googleapis.com'), 'index.html must use self-hosted local .woff2 fonts without third-party Google Fonts blocking');

  const requiredPairs = [
    ['Light primary on bg', '#171614', '#F6F5F1'],
    ['Light muted on white', '#524F4A', '#FFFFFF'],
    ['Light muted on stone', '#524F4A', '#ECEAE4'],
    ['Light ink primary btn', '#FFFFFF', '#171614'],
    ['Light crimson solid btn', '#FFFFFF', '#A31F24'],
    ['Light crimson on white', '#A31F24', '#FFFFFF'],
    ['Light crimson on stone', '#A31F24', '#ECEAE4'],
    ['Light crimson on tint', '#86161B', '#FBF0F0'],
    ['Dark primary on bg', '#FFFFFF', '#121110'],
    ['Dark light primary btn', '#121110', '#F4F3EF'],
    ['Dark solid crimson tab', '#FFFFFF', '#B82329'],
    ['Dark crimson hover btn', '#FFFFFF', '#D03037'],
    ['Dark white ink/link on surface', '#FFFFFF', '#181715'],
    ['Dark white on tint', '#FFFFFF', '#381719'],
    ['Footer white text & links on warm carbon', '#FFFFFF', '#161514'],
    ['Light WA icon on white', '#146C36', '#FFFFFF'],
    ['Dark WA icon on surface', '#4ADE80', '#181715']
  ];
  for (const [label, fg, bg] of requiredPairs) {
    const ratio = contrastRatio(fg, bg);
    assert.ok(ratio >= 4.5, `${label} (${fg} on ${bg}) contrast below 4.5:1: ${ratio.toFixed(2)}:1`);
  }
  console.log('[PASS] CSS braces balanced, anti-slop rules enforced & all WCAG AA contrast pairs verified');

  // 8. Zero em-dash, zero dead placeholder social links, zero prototype labels & portal separation checks
  const adminRes = await fetch(`${BASE_URL}/admin/`);
  assert.equal(adminRes.status, 200, 'Internal portal /admin/ must return 200 OK');
  const adminCsp = adminRes.headers.get('content-security-policy') || '';
  assert.ok(adminCsp.includes("script-src 'self'"), 'Internal portal /admin/ must enforce script-src self');
  const adminHtml = await adminRes.text();
  assert.ok(adminHtml.includes('noindex, nofollow') && adminHtml.includes('Masuk Tim Internal'), '/admin/index.html must include noindex meta and internal login UI');
  const robotsTxt = fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8');
  assert.ok(robotsTxt.includes('Disallow: /admin/'), 'robots.txt must disallow /admin/');
  for (const oldInternalView of ['admin.js', 'staff.js', 'owner.js']) {
    assert.ok(!fs.existsSync(path.join(ROOT, 'js', 'views', oldInternalView)), `Public js/views/${oldInternalView} must be moved out to admin/views/`);
    assert.ok(fs.existsSync(path.join(ROOT, 'admin', 'views', oldInternalView)), `Missing admin/views/${oldInternalView}`);
  }
  const publicAppJs = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
  assert.ok(!publicAppJs.includes('admin-dashboard') && !publicAppJs.includes('hydrateInternalWorkspace'), 'Public js/app.js must not import or register internal admin code');

  const sourceFiles = [
    ...walkFiles(path.join(ROOT, 'js'), ['.js']),
    ...walkFiles(path.join(ROOT, 'admin'), ['.js', '.html']),
    ...walkFiles(path.join(ROOT, 'api'), ['.php']),
    ...walkFiles(path.join(ROOT, 'styles'), ['.css']),
    path.join(ROOT, 'index.html'),
    path.join(ROOT, '404.html')
  ];
  for (const sf of sourceFiles) {
    const content = fs.readFileSync(sf, 'utf8');
    assert.ok(!content.includes('\u2014'), `Found forbidden em-dash in ${sf}`);
    assert.ok(!content.includes('[DATA SIMULASI PROTOTIPE]'), `Found leftover prototype label in ${sf}`);
    assert.ok(!content.includes('https://tiktok.com/'), `Found dead placeholder tiktok link in ${sf}`);
    assert.ok(!content.includes('https://x.com/'), `Found dead placeholder X link in ${sf}`);
    assert.ok(!content.includes('https://youtube.com/'), `Found dead placeholder YouTube link in ${sf}`);
  }
  const dataJs = fs.readFileSync(path.join(ROOT, 'js/data.js'), 'utf8');
  assert.ok(!dataJs.includes('export const INITIAL_STATE'), 'INITIAL_STATE must be removed from js/data.js');
  const utilsJs = fs.readFileSync(path.join(ROOT, 'js/core/utils.js'), 'utf8');
  assert.ok(!utilsJs.includes("pathname.includes('/dhanis-pro')"), 'hasLocalPhpApi() must work on root production domain too');
  const prodEnv = fs.readFileSync(path.join(ROOT, '.env.production.example'), 'utf8');
  assert.ok(prodEnv.includes('APP_ENV=production') && prodEnv.includes('APP_DEBUG=false'), '.env.production.example must enforce production safe defaults');
  console.log(`[PASS] Portal /admin/ isolation, zero em-dash, and hygiene checks verified across ${sourceFiles.length} files`);
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
