import { GUIDE_CATEGORIES, TECHNICAL_GUIDES } from '../data.js';
import { esc, renderResponsiveImg } from '../core/utils.js';
import { state } from '../core/state.js';
import { pulseSwap } from '../core/ui.js';

function getFilteredGuides() {
  const q = state.blogQuery.trim().toLowerCase();
  return TECHNICAL_GUIDES.filter((g) => {
    const matchCat = state.blogCategory === 'all' || g.category === state.blogCategory;
    if (!matchCat) return false;
    if (!q) return true;
    const haystack = [
      g.title,
      g.summary,
      g.categoryLabel || '',
      ...(Array.isArray(g.tags) ? g.tags : []),
      ...(Array.isArray(g.highlights) ? g.highlights : [])
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

function renderBlogResultsInner(items) {
  if (items.length === 0) {
    return `
      <div class="state-box">
        <h3>Artikel panduan tidak ditemukan</h3>
        <p class="page-desc">Coba gunakan kata kunci lain seperti "sound system", "genset", "lighting", "wedding", atau tanyakan langsung ke Dhanis AI.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">
          <button type="button" class="btn btn-secondary" id="blog-reset-btn">Reset Pencarian</button>
          <button type="button" class="btn btn-primary" data-nav="ai-customer">Tanya Dhanis AI</button>
        </div>
      </div>`;
  }
  return `
    <div class="guide-grid">
      ${items
        .map(
          (g) => `
        <article class="card card-interactive guide-card">
          <div class="guide-photo-wrap">
            ${renderResponsiveImg(g.image, g.title, {
              className: 'guide-photo',
              width: 480,
              height: 300
            })}
          </div>
          <div class="guide-body">
            <div>
              <div class="guide-category-label">${esc(g.categoryLabel || 'Panduan Teknis')}</div>
              <h3 style="font-size:1.05rem;margin-bottom:6px;">${esc(g.title)}</h3>
              <p style="font-size:0.86rem;color:var(--color-text-secondary);margin:0;">${esc(g.summary)}</p>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding-top:10px;border-top:1px solid var(--color-border);">
              <button type="button" class="equip-zoom-link" data-open-guide="${esc(g.id)}">Baca panduan lengkap</button>
              <button type="button" class="btn btn-secondary" style="min-height:44px;padding:6px 12px;font-size:0.82rem;" data-guide-ask-ai="${esc(g.id)}">Tanya AI</button>
            </div>
          </div>
        </article>`
        )
        .join('')}
    </div>`;
}

export function updateBlogResultsUI() {
  const items = getFilteredGuides();
  const heading = document.getElementById('blog-results-heading');
  const body = document.getElementById('blog-results-body');
  if (heading) heading.textContent = `Daftar Artikel & Panduan Teknis (${items.length} artikel)`;
  if (body) {
    body.innerHTML = renderBlogResultsInner(items);
    pulseSwap(body);
  }
}

export function renderBlog() {
  const items = getFilteredGuides();
  return `
    <div class="page-header">
      <div>
        <h1>Blog &amp; Panduan Teknis</h1>
        <p class="page-desc">Artikel lapangan seputar perhitungan kapasitas sound system, kebutuhan daya genset silent, tata cahaya panggung, dan checklist teknis event.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-secondary" data-nav="catalog">Lihat Katalog Alat</button>
        <button type="button" class="btn btn-primary" data-nav="ai-customer">Tanya Dhanis AI</button>
      </div>
    </div>

    <div class="catalog-toolbar">
      <div class="form-group" style="margin-bottom:0;">
        <label for="blog-search" class="form-label">Cari Artikel Panduan Teknis</label>
        <input id="blog-search" type="search" class="form-control" value="${esc(state.blogQuery)}" placeholder="Contoh: Line Array, genset, check sound, wedding outdoor, lighting">
      </div>
      <div class="tabs-bar" style="margin-top:16px;margin-bottom:0;border-bottom:none;padding-bottom:0;" role="group" aria-label="Filter topik panduan teknis">
        ${GUIDE_CATEGORIES.map(
          (c) => `<button type="button" class="tab-btn" aria-pressed="${state.blogCategory === c.slug}" data-blog-cat="${esc(c.slug)}">${esc(c.label)}</button>`
        ).join('')}
      </div>
    </div>

    <section aria-labelledby="blog-results-heading">
      <h2 id="blog-results-heading" style="font-size:1.1rem;margin:0 0 14px;">Daftar Artikel &amp; Panduan Teknis (${items.length} artikel)</h2>
      <div id="blog-results-body">${renderBlogResultsInner(items)}</div>
    </section>
  `;
}
