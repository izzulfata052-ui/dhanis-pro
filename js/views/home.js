import {
  COMPANY_INFO,
  HERO_SLIDES,
  HQ_GALLERY,
  QUALITY_STANDARDS,
  MARQUEE_BRANDS,
  CATALOG_EQUIPMENT_BRANDS,
  GOOGLE_REVIEWS_META,
  PORTFOLIO_CATEGORIES,
  PORTFOLIO_ITEMS,
  TECHNICAL_GUIDES,
  EVENT_SEGMENTS,
  CATEGORIES,
  VERIFIED_FAQS
} from '../data.js';
import {
  esc,
  rp,
  renderStars,
  renderResponsiveImg,
  standardIconSvg
} from '../core/utils.js';
import { state } from '../core/state.js';
import { pulseSwap } from '../core/ui.js';
import { renderFlagshipProductCard, renderProductCard } from './catalog.js';

let heroSliderTimer = null;
let heroSlideIdx = 0;
let heroPaused = false;
let heroVisibilityHandler = null;

const ESTIMATOR_AUDIENCE_META = {
  small: { label: '< 150 Tamu', guests: 120, ledQty: 6 },
  medium: { label: '150 - 500 Tamu', guests: 350, ledQty: 12 },
  large: { label: '500 - 1.500 Tamu', guests: 1000, ledQty: 18 },
  xl: { label: '1.500+ Tamu', guests: 2200, ledQty: 24 }
};

export function computeEstimatorPackage() {
  const est = state.estimator;
  const days = Math.min(7, Math.max(1, Number(est.days || 1)));
  const audMeta = ESTIMATOR_AUDIENCE_META[est.audience] || ESTIMATOR_AUDIENCE_META.medium;
  const needsLineArray =
    est.audience === 'large' ||
    est.audience === 'xl' ||
    est.eventType === 'Konser / Pentas Seni' ||
    (est.venueType === 'Outdoor' && est.audience !== 'small');

  const draftItems = [];
  const pushItem = (equipmentId, qty = 1) => {
    const eq = state.equipment.find((e) => e.id === equipmentId && e.publishStatus === 'Published');
    if (!eq) return;
    draftItems.push({ equipmentId: eq.id, qty, duration: days, eq });
  };

  if (needsLineArray) {
    pushItem('line-array-system', 1);
    pushItem('digital-mixer-console', 1);
    pushItem('wireless-microphone-kit', est.audience === 'xl' ? 3 : 2);
  } else {
    pushItem('point-source-sound', 1);
    if (est.audience !== 'small' || est.eventType === 'Wedding') {
      pushItem('digital-mixer-console', 1);
    }
    pushItem('wireless-microphone-kit', est.audience === 'small' ? 1 : 2);
  }

  const addons = new Set(est.addons || []);
  if (addons.has('lighting')) pushItem('stage-lighting-rig', 1);
  if (addons.has('led')) pushItem('led-screen-videotron', audMeta.ledQty);
  if (addons.has('genset')) pushItem('silent-genset-power', 1);
  if (addons.has('backline')) pushItem('drum-backline-gear', 1);
  if (addons.has('rigging')) pushItem('stage-rigging-truss', 1);

  const subtotal = draftItems.reduce((sum, row) => sum + row.eq.unitPrice * row.qty * row.duration, 0);
  const dpMin = Math.round(subtotal * 0.3);
  const dpMax = Math.round(subtotal * 0.5);

  const waLines = draftItems
    .map((r) => `- ${r.eq.name} (x${r.qty}, ${r.duration} hari)`)
    .join('\n');
  const waText = `Halo Admin Dhanis Production, saya menghitung estimasi paket di Dhanis Pro:\nJenis Acara: ${est.eventType}\nSkala Tamu: ${audMeta.label} (${est.venueType})\nDurasi: ${days} hari\nPaket Estimasi:\n${waLines}\nEstimasi Indikatif: ${rp(subtotal)}\nMohon dibantu pengecekan ketersediaan jadwal dan Quotation resminya.`;

  return {
    days,
    audMeta,
    items: draftItems,
    subtotal,
    dpMin,
    dpMax,
    waUrl: `https://wa.me/${COMPANY_INFO.whatsapp}?text=${encodeURIComponent(waText)}`
  };
}

function renderEstimatorResultInner() {
  const calc = computeEstimatorPackage();
  return `
    <div class="estimator-ledger-head">
      <h3 style="margin:0;font-size:1.05rem;">Rincian Estimasi Paket</h3>
      <span style="font-size:0.84rem;font-weight:600;color:var(--color-text-secondary);font-variant-numeric:tabular-nums;">${calc.items.length} item &middot; ${calc.days} hari</span>
    </div>
    <ul class="estimator-item-list">
      ${calc.items
        .map(
          (row) => `
        <li class="estimator-item-row">
          <div>
            <div style="font-weight:700;font-size:0.9rem;color:var(--color-text-primary);">${esc(row.eq.name)}</div>
            <div style="font-size:0.8rem;color:var(--color-text-secondary);">${row.qty} unit &times; ${row.duration} hari (${esc(row.eq.sku)})</div>
          </div>
          <span class="estimator-item-price">${rp(row.eq.unitPrice * row.qty * row.duration)}</span>
        </li>`
        )
        .join('')}
    </ul>
    <div class="estimator-total-summary">
      <div class="estimator-total-row">
        <span style="font-weight:700;font-size:0.95rem;color:var(--color-text-primary);">Perkiraan Biaya Indikatif</span>
        <span class="estimator-total-figure">${rp(calc.subtotal)}</span>
      </div>
      <p style="font-size:0.82rem;color:var(--color-text-secondary);margin:0;">
        Kisaran DP 30% sampai 50%: <strong style="color:var(--color-text-primary);font-variant-numeric:tabular-nums;">${rp(calc.dpMin)} &ndash; ${rp(calc.dpMax)}</strong>. Harga pasti beserta transport luar ring-road ditetapkan pada penawaran resmi Admin.
      </p>
    </div>
    <div class="estimator-cta-row">
      <button type="button" id="est-apply-draft-btn" class="btn btn-primary" style="flex:1;">Masukkan ke Pengajuan Sewa</button>
      <a id="est-wa-link" class="btn btn-secondary" href="${esc(calc.waUrl)}" target="_blank" rel="noopener noreferrer">Kirim via WhatsApp</a>
    </div>
  `;
}

export function renderEstimatorSection() {
  const est = state.estimator;
  const addonOptions = [
    { key: 'lighting', label: 'Stage Lighting' },
    { key: 'led', label: 'LED Videotron' },
    { key: 'genset', label: 'Genset Silent' },
    { key: 'backline', label: 'Alat Musik Band' },
    { key: 'rigging', label: 'Rigging Panggung' }
  ];
  return `
    <section id="estimator-section" class="estimator-sheet" aria-labelledby="estimator-heading">
      <div class="page-header" style="margin-bottom:24px;">
        <div>
          <h2 id="estimator-heading">Hitung Perkiraan Biaya Sewa</h2>
          <p class="page-desc">Pilih jenis acara, perkiraan tamu, lokasi, dan tambahan alat untuk melihat gambaran set perlengkapan serta tarif indikatifnya.</p>
        </div>
      </div>
      <div class="estimator-grid">
        <div class="estimator-controls-col">
          <div class="grid-2">
            <div class="form-group">
              <label for="est-event-type" class="form-label">Jenis Acara</label>
              <select id="est-event-type" class="form-control">
                ${['Wedding', 'Acara Korporasi / Seminar', 'Konser / Pentas Seni', 'Pengajian / Acara Komunitas']
                  .map((opt) => `<option value="${opt}" ${est.eventType === opt ? 'selected' : ''}>${opt}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="form-group">
              <label for="est-audience" class="form-label">Kapasitas Audiens</label>
              <select id="est-audience" class="form-control">
                ${Object.entries(ESTIMATOR_AUDIENCE_META)
                  .map(([k, v]) => `<option value="${k}" ${est.audience === k ? 'selected' : ''}>${v.label}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="form-group">
              <label for="est-venue-type" class="form-label">Tipe Lokasi</label>
              <select id="est-venue-type" class="form-control">
                <option value="Outdoor" ${est.venueType === 'Outdoor' ? 'selected' : ''}>Outdoor (Lapangan / Terbuka)</option>
                <option value="Indoor" ${est.venueType === 'Indoor' ? 'selected' : ''}>Indoor (Gedung / Ballroom)</option>
              </select>
            </div>
            <div class="form-group">
              <label for="est-days" class="form-label">Durasi Acara (Hari)</label>
              <input id="est-days" type="number" min="1" max="7" class="form-control" style="font-variant-numeric:tabular-nums;" value="${esc(est.days)}">
            </div>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <div class="form-label">Perlengkapan Pendukung (Opsional)</div>
            <div class="estimator-addon-grid" role="group" aria-label="Pilih perlengkapan tambahan">
              ${addonOptions
                .map(
                  (opt) => `
                <button type="button" class="estimator-addon-chip" data-est-addon="${opt.key}" aria-pressed="${est.addons.includes(opt.key)}">${esc(opt.label)}</button>`
                )
                .join('')}
            </div>
          </div>
        </div>

        <div class="estimator-ledger-col" id="estimator-result-box" aria-live="polite">
          ${renderEstimatorResultInner()}
        </div>
      </div>
    </section>
  `;
}

export function updateEstimatorResultUI() {
  const box = document.getElementById('estimator-result-box');
  if (box) {
    box.innerHTML = renderEstimatorResultInner();
    pulseSwap(box);
  }
}

export function getGoogleMapEmbedUrl() {
  return `https://www.google.com/maps?q=${COMPANY_INFO.mapsLat},${COMPANY_INFO.mapsLng}&z=${state.mapZoom}&output=embed`;
}

export function buildGoogleMapIframeHtml(src) {
  return `<iframe id="dhanis-google-map" class="map-iframe" title="Peta Lokasi Headquarter Dhanis Production di Bantul, Yogyakarta" src="${esc(src)}" loading="eager" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe>`;
}

export function mountInteractiveMap() {
  state.mapInteractive = true;
  const mapSrc = getGoogleMapEmbedUrl();
  const wrap = document.getElementById('hq-map-frame-wrap');
  const iframe = document.getElementById('dhanis-google-map');
  if (iframe) {
    iframe.src = mapSrc;
  } else if (wrap) {
    wrap.innerHTML = buildGoogleMapIframeHtml(mapSrc);
  }
  const zoomLabel = document.getElementById('map-zoom-label');
  if (zoomLabel) {
    zoomLabel.textContent = `Bantul, DIY \u00b7 ${COMPANY_INFO.mapsLat}, ${COMPANY_INFO.mapsLng} \u00b7 Zoom ${state.mapZoom}x`;
  }
}

export function renderCustomerHome() {
  const published = state.equipment.filter((e) => e.publishStatus === 'Published');
  const flagship = published.find((e) => e.id === 'line-array-system') || published[0];
  const supportingFeatured = published.filter((e) => e.id !== flagship?.id).slice(0, 3);
  const heroNeedOptions = ['Sound System', 'Lighting', 'LED Screen', 'Genset', 'Alat Musik', 'Rigging Panggung'];
  const primaryHeroSlide = HERO_SLIDES[0];

  const pfSource = Array.isArray(state.portfolioItems) && state.portfolioItems.length > 0 ? state.portfolioItems : PORTFOLIO_ITEMS;
  const visiblePortfolio = (
    state.portfolioCategory === 'all'
      ? pfSource
      : pfSource.filter((p) => p.category === state.portfolioCategory)
  ).slice(0, 6);

  const mapSrc = getGoogleMapEmbedUrl();
  const verifiedReviews = state.clientReviews.filter((r) => r.verifiedGoogle);

  const renderBrandPill = (b, isClone = false) => `
    <button type="button" class="brand-logo-pill" data-brand-cat="${esc(b.categorySlug)}" data-brand-q="${esc(b.searchKey)}" aria-label="${esc(b.name)} (${esc(b.role)})" ${isClone ? 'tabindex="-1" aria-hidden="true"' : ''}>
      <img src="${esc(b.logo)}" alt="${isClone ? '' : esc(b.name)}" width="120" height="32" loading="eager" decoding="async">
    </button>
  `;

  return `
    <section class="hero-split" aria-labelledby="hero-heading">
      <div class="hero-split-copy">
        <h1 id="hero-heading" class="hero-title">Sewa Sound System, Lighting &amp; Panggung Jogja.</h1>
        <p class="hero-lead">
          Semua perlengkapan konser, resepsi pernikahan, acara kantor, genset silent, dan panggung rigging dikirim langsung dari gudang kami di Bantul, lengkap dengan operator dan kru lapangan hingga acara selesai.
        </p>
        <div class="stage-cta-row">
          <button type="button" class="btn btn-primary btn-lg" data-nav="catalog">Lihat Daftar Alat</button>
          <button type="button" class="btn btn-secondary btn-lg" data-nav="ai-customer">Tanya Dhanis AI</button>
        </div>
        <p class="hero-proof-line">
          Beroperasi sejak ${COMPANY_INFO.sinceYear} &middot; 1.000+ acara DIY &amp; Jateng &middot; Rating Google ${GOOGLE_REVIEWS_META.score.toFixed(1)}/5 (${GOOGLE_REVIEWS_META.totalCount} ulasan)
        </p>
      </div>

      <div class="hero-media-frame">
        <div id="hero-media-stage" class="hero-media-stage" role="button" tabindex="0" aria-label="Tampilkan foto dokumentasi berikutnya">
          <div class="hero-bg-slides" aria-hidden="true">
            ${HERO_SLIDES.map(
              (slide, idx) => `
              <img src="${esc(slide.src)}" alt="" class="hero-bg-slide${idx === 0 ? ' is-active' : ''}" width="1600" height="1066" ${idx === 0 ? 'fetchpriority="high" decoding="sync"' : 'loading="eager" decoding="async"'}>`
            ).join('')}
          </div>
        </div>
        <div class="hero-media-caption">
          <span id="hero-slide-caption">${esc(primaryHeroSlide.label)}</span>
          <span class="hero-progress-track" aria-hidden="true"><span id="hero-progress-bar" class="hero-progress-bar is-running"></span></span>
        </div>
      </div>
    </section>

    <form id="hero-quick-ai-form" class="quick-consult-band">
      <div class="stage-dock-header">
        <h2 style="font-size:1.08rem;margin:0;">Butuh Saran Paket Alat Untuk Acara Anda?</h2>
        <span style="font-size:0.84rem;color:var(--color-text-secondary);">Melayani DIY &amp; Jawa Tengah Sekitar</span>
      </div>
      <div class="stage-dock-chips" role="group" aria-label="Pilihan perlengkapan cepat">
        ${heroNeedOptions
          .map(
            (opt) => `<button type="button" class="hero-equip-chip" data-hero-need="${esc(opt)}" aria-pressed="${state.heroSelectedNeeds.includes(opt)}">${esc(opt)}</button>`
          )
          .join('')}
      </div>
      <div class="stage-dock-input-row">
        <div>
          <label for="hero-ai-prompt" class="sr-only">Detail kebutuhan acara Anda</label>
          <input id="hero-ai-prompt" type="text" class="form-control" placeholder="Contoh: wedding outdoor 500 tamu di Sleman, atau pengajian 800 orang di Bantul...">
        </div>
        <button type="submit" class="btn btn-primary btn-lg">Cari Rekomendasi</button>
      </div>
    </form>

    <section class="editorial-section category-split" aria-labelledby="cat-heading">
      <div class="category-split-lead">
        <h2 id="cat-heading" style="font-size:clamp(1.5rem, 2.5vw, 2.1rem);margin-bottom:12px;">Tujuh Kategori Perlengkapan Event</h2>
        <p class="page-desc" style="margin-bottom:20px;">
          Pilih salah satu kategori untuk memeriksa spesifikasi teknis, jangkauan daya, dan tarif sewa harian dari gudang kami di Bantul.
        </p>
        <button type="button" class="btn btn-secondary" data-nav="catalog">Lihat Semua ${published.length} Paket</button>
      </div>
      <div class="category-index-list">
        ${CATEGORIES.filter((c) => c.slug !== 'all')
          .map((c) => {
            const count = published.filter((e) => e.category === c.slug).length;
            return `
            <button type="button" class="category-index-row" data-filter-cat="${c.slug}">
              <span class="category-index-name">${esc(c.name)}</span>
              <span class="category-index-meta">${count} paket</span>
            </button>`;
          })
          .join('')}
      </div>
    </section>

    <section class="editorial-section" aria-labelledby="segments-heading">
      <div class="page-header" style="margin-bottom:20px;">
        <div>
          <h2 id="segments-heading">Paket Berdasarkan Segmen Acara</h2>
          <p class="page-desc">Pilih segmen acara untuk mengisi cepat perkiraan alat ke kalkulator estimasi atau melihat dokumentasi proyek serupa.</p>
        </div>
        <button type="button" class="btn btn-secondary" data-nav="about">Tentang Dhanis Production</button>
      </div>
      <div class="segment-grid">
        ${EVENT_SEGMENTS.map(
          (seg) => `
          <article class="card card-interactive segment-card">
            <div class="segment-photo-wrap">
              ${renderResponsiveImg(seg.image, `${seg.title}: ${seg.summary}`, {
                className: 'segment-photo',
                width: 480,
                height: 320
              })}
            </div>
            <div class="segment-body">
              <div>
                <h3 style="font-size:1.1rem;margin-bottom:4px;">${esc(seg.title)}</h3>
                <div class="segment-meta">${esc(seg.badge)}</div>
                <p style="font-size:0.86rem;color:var(--color-text-secondary);margin-bottom:12px;">${esc(seg.summary)}</p>
                <ul class="segment-spec-list">
                  ${seg.specs.map((sp) => `<li>${esc(sp)}</li>`).join('')}
                </ul>
              </div>
              <div class="segment-actions">
                <button type="button" class="btn btn-primary" style="flex:1;" data-segment-preset="${esc(seg.id)}">Hitung Estimasi Paket</button>
                <button type="button" class="equip-zoom-link" data-segment-pf="${esc(seg.portfolioCat)}">Lihat portofolio</button>
              </div>
            </div>
          </article>`
        ).join('')}
      </div>
    </section>

    ${renderEstimatorSection()}

    <section class="editorial-section" aria-labelledby="feat-heading">
      <div class="page-header" style="margin-bottom:24px;">
        <div>
          <h2 id="feat-heading">Paket Utama &amp; Perlengkapan Pilihan</h2>
          <p class="page-desc">Setiap paket sudah mencakup instalasi, kabel utama, serta soundman atau teknisi yang standby sepanjang acara.</p>
        </div>
        <button type="button" class="btn btn-secondary" data-nav="catalog">Buka Katalog Lengkap (${published.length} Paket)</button>
      </div>
      ${flagship ? renderFlagshipProductCard(flagship) : ''}
      <div class="grid-3">
        ${supportingFeatured.map((item) => renderProductCard(item)).join('')}
      </div>
    </section>

    <section class="editorial-section" aria-labelledby="portfolio-home-heading">
      <div class="page-header" style="margin-bottom:18px;">
        <div>
          <h2 id="portfolio-home-heading">Dokumentasi Acara di Lapangan</h2>
          <p class="page-desc">Rekaman kegiatan produksi yang pernah kami tangani: panggung konser, resepsi pernikahan, acara kampus, ballroom kantor, dan suplai genset.</p>
        </div>
        <button type="button" class="btn btn-secondary" data-nav="portfolio">Lihat Semua ${pfSource.length} Foto</button>
      </div>
      <div class="tabs-bar" style="margin-bottom:18px;border-bottom:none;padding-bottom:0;" role="group" aria-label="Filter kategori portofolio">
        ${PORTFOLIO_CATEGORIES.map(
          (pc) => `<button type="button" class="tab-btn" aria-pressed="${state.portfolioCategory === pc.slug}" data-pf-cat="${esc(pc.slug)}">${esc(pc.label)}</button>`
        ).join('')}
      </div>
      <div class="portfolio-grid">
        ${visiblePortfolio
          .map(
            (pf) => `
          <article class="card card-interactive portfolio-card">
            <div class="portfolio-photo-wrap">
              ${renderResponsiveImg(pf.src, `${pf.title}: ${pf.subtitle}`, {
                className: 'portfolio-photo',
                width: 480,
                height: 360
              })}
            </div>
            <div class="portfolio-body">
              <div class="equip-meta-bar" style="margin-bottom:2px;">
                <span style="font-size:0.78rem;font-weight:700;color:var(--color-text-secondary);">${esc(pf.categoryLabel)}</span>
                <button type="button" class="equip-zoom-link" data-lightbox-pf="${esc(pf.id)}" aria-label="Perbesar foto ${esc(pf.title)}">Lihat foto penuh</button>
              </div>
              <h3 style="margin:0;font-size:1rem;">${esc(pf.title)}</h3>
              <p style="margin:0;font-size:0.84rem;color:var(--color-text-secondary);">${esc(pf.subtitle)}</p>
            </div>
          </article>`
          )
          .join('')}
      </div>
    </section>

    <section class="editorial-section" aria-labelledby="std-heading">
      <div class="page-header" style="margin-bottom:24px;border-bottom:none;padding-bottom:0;">
        <div>
          <h2 id="std-heading">Cara Kerja Tim di Lapangan</h2>
          <p class="page-desc">Persiapan teknis yang rutin kami kerjakan dari gudang Bantul sampai panggung acara dimulai.</p>
        </div>
      </div>
      <div class="standards-workshop-split">
        <div class="standards-rows">
          ${QUALITY_STANDARDS.map(
            (std) => `
            <article class="standard-row-item">
              <span class="standard-icon-mark" aria-hidden="true">${standardIconSvg(std.icon)}</span>
              <div>
                <h3 style="font-size:1.02rem;margin-bottom:4px;">${esc(std.title)}</h3>
                <p style="font-size:0.88rem;color:var(--color-text-secondary);margin:0;">${esc(std.desc)}</p>
              </div>
            </article>`
          ).join('')}
        </div>
        <figure class="standards-workshop-figure">
          <div class="standards-workshop-media">
            <img src="./assets/images/hq/hq-crew.webp" alt="Kru Dhanis Production menyiapkan flight case perangkat audio di workshop Bantul sebelum berangkat ke lokasi acara" width="640" height="480" loading="eager" decoding="async">
          </div>
          <figcaption>Pengecekan kabel, mikrofon, dan flight case di workshop Jl. Diponegoro No.12, Bantul sebelum armada berangkat.</figcaption>
        </figure>
      </div>
    </section>

    <section class="editorial-section" aria-labelledby="brand-heading">
      <div class="page-header" style="margin-bottom:18px;">
        <div>
          <h2 id="brand-heading">Merek Perangkat &amp; Rekanan Acara</h2>
          <p class="page-desc">Pilih salah satu merek di bawah ini jika ingin langsung melihat unit terkait di daftar peralatan.</p>
        </div>
      </div>
      <div class="brand-ribbon-viewport" aria-label="Logo merek perangkat dan partner acara Dhanis Production">
        <div id="brand-ribbon-track" class="brand-ribbon-track">
          <div class="brand-ribbon-group">
            ${MARQUEE_BRANDS.map((b) => renderBrandPill(b, false)).join('')}
          </div>
          <div class="brand-ribbon-group brand-ribbon-clone" aria-hidden="true">
            ${MARQUEE_BRANDS.map((b) => renderBrandPill(b, true)).join('')}
          </div>
        </div>
      </div>

      <h3 style="margin-top:24px;margin-bottom:8px;font-size:0.98rem;">Daftar Merek di Katalog Unit</h3>
      <div class="brand-directory-grid">
        ${CATALOG_EQUIPMENT_BRANDS.map(
          (br) => `
          <button type="button" class="brand-chip-card" data-brand-cat="${esc(br.categorySlug)}" data-brand-q="${esc(br.searchKey)}">
            <strong>${esc(br.name)}</strong>
            <span class="brand-chip-cat">${esc(br.categoryLabel)}</span>
          </button>`
        ).join('')}
      </div>
    </section>

    <section class="editorial-section reviews-editorial" aria-labelledby="reviews-heading">
      <div class="reviews-split">
        <div class="reviews-overview">
          <div class="reviews-overview-head">
            <h2 id="reviews-heading">Ulasan Klien di Google Maps</h2>
            <p class="reviews-lead">Rekam jejak rating dari profil resmi workshop Dhanis Production di Jl. Diponegoro No. 12, Bantul.</p>
          </div>
          <div class="reviews-score-block">
            <span class="reviews-accent-rule" aria-hidden="true"></span>
            <div class="reviews-score-lockup">
              <span class="review-big-score">${GOOGLE_REVIEWS_META.score.toFixed(1)}</span>
              <span class="review-score-denom">/ 5.0</span>
            </div>
            <div class="reviews-score-meta">
              ${renderStars(GOOGLE_REVIEWS_META.score)}
              <strong>${GOOGLE_REVIEWS_META.totalCount} Ulasan Terverifikasi</strong>
              <span class="reviews-location-note">Workshop Bantul, DI Yogyakarta</span>
            </div>
          </div>
          <a class="btn btn-primary reviews-primary-cta" href="${esc(GOOGLE_REVIEWS_META.mapsUrl)}" target="_blank" rel="noopener noreferrer">Buka Profil Google Maps</a>
        </div>

        <div class="reviews-ledger-col">
          <div class="reviews-ledger-head">
            <span>Penilai Terbaru di Google Maps</span>
            <span class="reviews-ledger-count">Menampilkan ${verifiedReviews.length} dari ${GOOGLE_REVIEWS_META.totalCount} ulasan</span>
          </div>
          ${
            verifiedReviews.length > 0
              ? `<ol class="reviews-ledger">
                  ${verifiedReviews
                    .map(
                      (rev) => `
                    <li class="review-ledger-row">
                      <div class="review-row-top">
                        <div class="review-row-main">
                          ${
                            rev.avatar
                              ? `<img src="${esc(rev.avatar)}" alt="Foto profil ${esc(rev.author)}" class="review-avatar" width="44" height="44" loading="lazy" decoding="async">`
                              : `<div class="review-avatar-fallback" aria-hidden="true">${esc(rev.author.slice(0, 2).toUpperCase())}</div>`
                          }
                          <div class="review-row-identity">
                            <h3 class="review-author-name">${esc(rev.author)}</h3>
                            <p class="review-author-meta">${esc(rev.badge)} &middot; ${esc(rev.timeAgo)}</p>
                          </div>
                        </div>
                        <div class="review-row-rating">
                          ${renderStars(rev.rating)}
                          <span class="review-rating-value">${Number(rev.rating).toFixed(1)}</span>
                        </div>
                      </div>
                      ${rev.comment ? `<p class="review-row-quote">${esc(rev.comment)}</p>` : ''}
                    </li>`
                    )
                    .join('')}
                </ol>`
              : `<p class="reviews-empty-note">Ringkasan penilai belum tersedia di tampilan ini. Seluruh ${GOOGLE_REVIEWS_META.totalCount} ulasan dapat dibaca langsung di Google Maps.</p>`
          }
          <div class="reviews-ledger-foot">
            <span>${
              GOOGLE_REVIEWS_META.totalCount - verifiedReviews.length > 0
                ? `${GOOGLE_REVIEWS_META.totalCount - verifiedReviews.length} ulasan terverifikasi lainnya tersimpan di Google Maps.`
                : 'Seluruh ulasan tercatat di profil resmi Google Maps.'
            }</span>
            <a class="reviews-inline-link" href="${esc(GOOGLE_REVIEWS_META.mapsUrl)}" target="_blank" rel="noopener noreferrer">Lihat semua ${GOOGLE_REVIEWS_META.totalCount} ulasan</a>
          </div>
        </div>
      </div>
    </section>

    <section class="editorial-section hq-section" aria-labelledby="hq-heading">
      <div class="hq-header">
        <div class="hq-header-copy">
          <h2 id="hq-heading">Gudang Bantul &amp; Peta Lokasi</h2>
          <p class="hq-lead">Panitia acara dipersilakan datang ke workshop untuk mengecek langsung fisik unit dan kelengkapan kabel sebelum hari-H.</p>
        </div>
        <a class="btn btn-primary hq-primary-cta" href="${esc(COMPANY_INFO.mapsUrl)}" target="_blank" rel="noopener noreferrer">Petunjuk Arah Google Maps</a>
      </div>

      <div class="hq-maps-grid">
        <div class="hq-map-stage">
          <div id="hq-map-frame-wrap" class="map-frame-wrap">
            ${buildGoogleMapIframeHtml(mapSrc)}
          </div>
          <div class="hq-map-bar">
            <span id="map-zoom-label" class="hq-map-coords">Bantul, DIY &middot; ${COMPANY_INFO.mapsLat}, ${COMPANY_INFO.mapsLng} &middot; Zoom ${state.mapZoom}x</span>
            <div class="hq-map-controls">
              <div class="hq-zoom-group" role="group" aria-label="Pengaturan zoom peta">
                <button type="button" class="hq-zoom-btn" id="map-zoom-out" aria-label="Perkecil tampilan peta">&minus;</button>
                <button type="button" class="hq-zoom-btn" id="map-zoom-in" aria-label="Perbesar tampilan peta">+</button>
              </div>
            </div>
          </div>
        </div>

        <div class="hq-info-col">
          <dl class="hq-fact-list">
            <div class="hq-fact-item">
              <dt>Workshop</dt>
              <dd>
                <span>${esc(COMPANY_INFO.address)}</span>
                <span class="hq-fact-subnote">Beroperasi sejak ${COMPANY_INFO.sinceYear}</span>
              </dd>
            </div>
            <div class="hq-fact-item">
              <dt>Area Layanan</dt>
              <dd>${esc(COMPANY_INFO.serviceArea)}</dd>
            </div>
            <div class="hq-fact-item">
              <dt>Konsultasi</dt>
              <dd>${esc(COMPANY_INFO.availabilityNote)}</dd>
            </div>
            <div class="hq-fact-item">
              <dt>Kontak Langsung</dt>
              <dd>
                <div class="hq-contact-list">
                  <a class="hq-contact-link" href="${esc(COMPANY_INFO.whatsappUrl)}" target="_blank" rel="noopener noreferrer">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>
                    </svg>
                    <span>WhatsApp ${esc(COMPANY_INFO.phone)}</span>
                  </a>
                  <a class="hq-contact-link" href="https://www.instagram.com/soundsystemjogja.id/" target="_blank" rel="noopener noreferrer">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                      <rect x="3" y="3" width="18" height="18" rx="4"/>
                      <circle cx="12" cy="12" r="4"/>
                      <circle cx="17.5" cy="6.5" r="0.8" fill="currentColor" stroke="none"/>
                    </svg>
                    <span>Instagram @soundsystemjogja.id</span>
                  </a>
                  <a class="hq-contact-link" href="mailto:${esc(COMPANY_INFO.email)}">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                      <rect x="3" y="5" width="18" height="14" rx="2"/>
                      <polyline points="3 7 12 13 21 7"/>
                    </svg>
                    <span>${esc(COMPANY_INFO.email)}</span>
                  </a>
                </div>
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <div class="hq-photo-strip" aria-label="Foto dokumentasi workshop dan armada Bantul">
        ${HQ_GALLERY.map(
          (hq, idx) => `
          <button type="button" class="hq-photo-tile" data-lightbox-hq="${idx}" aria-label="Perbesar foto: ${esc(hq.caption)}">
            <span class="hq-photo-frame">
              <img src="${esc(hq.src)}" alt="${esc(hq.alt)}" width="480" height="300" loading="lazy" decoding="async">
            </span>
            <span class="hq-photo-label">${esc(hq.caption)}</span>
          </button>`
        ).join('')}
      </div>
    </section>

    <section class="editorial-section" aria-labelledby="guides-heading">
      <div class="page-header" style="margin-bottom:20px;">
        <div>
          <h2 id="guides-heading">Catatan Lapangan &amp; Panduan Teknis</h2>
          <p class="page-desc">Bacaan singkat soal hitungan kapasitas watt sound system, beban listrik genset, hingga persiapan cek lokasi.</p>
        </div>
        <button type="button" class="btn btn-secondary" data-nav="blog">Cari &amp; Lihat Semua Panduan</button>
      </div>
      <div class="guide-grid">
        ${TECHNICAL_GUIDES.map(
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
                <h3 style="font-size:1rem;margin-bottom:6px;">${esc(g.title)}</h3>
                <p style="font-size:0.84rem;color:var(--color-text-secondary);margin:0;">${esc(g.summary)}</p>
              </div>
              <div>
                <button type="button" class="equip-zoom-link" data-open-guide="${esc(g.id)}">Baca catatan lengkap</button>
              </div>
            </div>
          </article>`
        ).join('')}
      </div>
    </section>

    <section class="editorial-section flow-section" aria-labelledby="flow-heading">
      <div class="page-header" style="margin-bottom:24px;border-bottom:none;padding-bottom:0;">
        <div>
          <h2 id="flow-heading">Alur Sewa dari Tanya Sampai Check Sound</h2>
          <p class="page-desc">Lima tahap pemesanan dari konsultasi awal sampai check sound hari-H.</p>
        </div>
        <button type="button" class="btn btn-primary" data-nav="rental-request">Ajukan Sewa Sekarang</button>
      </div>
      <ol class="flow-timeline">
        <li class="flow-step-row">
          <span class="flow-step-tick" aria-hidden="true"></span>
          <span class="flow-step-num" aria-hidden="true">01</span>
          <h3 style="font-size:0.98rem;margin:0;">Pilih Paket atau Diskusi</h3>
          <p style="font-size:0.84rem;color:var(--color-text-secondary);margin:0;">Lihat daftar unit di katalog atau ceritakan gambaran acara Anda untuk memilih paket awal.</p>
        </li>
        <li class="flow-step-row">
          <span class="flow-step-tick" aria-hidden="true"></span>
          <span class="flow-step-num" aria-hidden="true">02</span>
          <h3 style="font-size:0.98rem;margin:0;">Isi Tanggal &amp; Lokasi</h3>
          <p style="font-size:0.84rem;color:var(--color-text-secondary);margin:0;">Kirim rencana tanggal acara, alamat venue, perkiraan hadirin, serta kondisi listrik lokasi.</p>
        </li>
        <li class="flow-step-row">
          <span class="flow-step-tick" aria-hidden="true"></span>
          <span class="flow-step-num" aria-hidden="true">03</span>
          <h3 style="font-size:0.98rem;margin:0;">Terima Penawaran Resmi</h3>
          <p style="font-size:0.84rem;color:var(--color-text-secondary);margin:0;">Admin memastikan stok tanggal tersebut aman lalu mengirim dokumen penawaran harga resmi.</p>
        </li>
        <li class="flow-step-row">
          <span class="flow-step-tick" aria-hidden="true"></span>
          <span class="flow-step-num" aria-hidden="true">04</span>
          <h3 style="font-size:0.98rem;margin:0;">Kunci Jadwal dengan DP</h3>
          <p style="font-size:0.84rem;color:var(--color-text-secondary);margin:0;">Setelah rincian disetujui, pembayaran DP 30% sampai 50% langsung mengunci unit untuk acara Anda.</p>
        </li>
        <li class="flow-step-row">
          <span class="flow-step-tick" aria-hidden="true"></span>
          <span class="flow-step-num" aria-hidden="true">05</span>
          <h3 style="font-size:0.98rem;margin:0;">Loading &amp; Pelunasan H-0</h3>
          <p style="font-size:0.84rem;color:var(--color-text-secondary);margin:0;">Kru memasang alat dan check sound sebelum tamu datang; sisa tagihan dilunasi setelah siap tampil.</p>
        </li>
      </ol>
    </section>

    <section class="faq-split" aria-labelledby="faq-heading">
      <div class="faq-split-lead">
        <h2 id="faq-heading" style="font-size:clamp(1.45rem, 2.3vw, 1.9rem);margin-bottom:10px;">Pertanyaan yang Sering Ditanyakan</h2>
        <p class="page-desc" style="margin-bottom:18px;">Informasi seputar jangkauan luar kota, survei gedung, genset, dan cara bayar.</p>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button type="button" class="btn btn-primary" data-nav="ai-customer">Tanya Dhanis AI</button>
          <a class="btn btn-secondary" href="${esc(COMPANY_INFO.whatsappUrl)}" target="_blank" rel="noopener noreferrer">WhatsApp 24 Jam</a>
        </div>
      </div>
      <div class="faq-list">
        ${VERIFIED_FAQS.map(
          (f) => `
          <details class="faq-item">
            <summary>${esc(f.q)}</summary>
            <p style="margin-top:10px;margin-bottom:0;color:var(--color-text-secondary);">${esc(f.a)}</p>
          </details>`
        ).join('')}
      </div>
    </section>
  `;
}

export function cleanupRouteEffects() {
  if (heroSliderTimer) {
    clearInterval(heroSliderTimer);
    heroSliderTimer = null;
  }
  if (heroVisibilityHandler) {
    document.removeEventListener('visibilitychange', heroVisibilityHandler);
    heroVisibilityHandler = null;
  }
}

export function stopHeroSlider() {
  cleanupRouteEffects();
}

export function initHomeMotion() {
  cleanupRouteEffects();
  heroSlideIdx = 0;
  heroPaused = false;

  const frame = document.querySelector('.hero-media-frame');
  const stage = document.getElementById('hero-media-stage');
  const slides = Array.from(document.querySelectorAll('#hero-media-stage .hero-bg-slide'));
  const captionEl = document.getElementById('hero-slide-caption');
  const progressBar = document.getElementById('hero-progress-bar');

  if (!stage || slides.length < 2) return;

  const reduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const restartProgress = () => {
    if (!progressBar) return;
    progressBar.classList.remove('is-running', 'is-paused');
    if (reduced) return;
    void progressBar.offsetWidth;
    progressBar.classList.add('is-running');
    if (heroPaused || document.hidden) {
      progressBar.classList.add('is-paused');
    }
  };

  const goToHeroSlide = (nextIdx) => {
    heroSlideIdx = ((nextIdx % slides.length) + slides.length) % slides.length;
    slides.forEach((img, idx) => {
      img.classList.toggle('is-active', idx === heroSlideIdx);
    });
    const meta = HERO_SLIDES[heroSlideIdx];
    if (captionEl && meta) {
      captionEl.textContent = meta.label;
      pulseSwap(captionEl);
    }
    restartProgress();
  };

  const startAutoCycle = () => {
    if (heroSliderTimer) {
      clearInterval(heroSliderTimer);
      heroSliderTimer = null;
    }
    if (reduced) {
      progressBar?.classList.remove('is-running');
      return;
    }
    heroSliderTimer = window.setInterval(() => {
      if (!heroPaused && !document.hidden) {
        goToHeroSlide(heroSlideIdx + 1);
      }
    }, 5200);
  };

  const advanceManually = () => {
    goToHeroSlide(heroSlideIdx + 1);
    startAutoCycle();
  };

  stage.addEventListener('click', advanceManually);
  stage.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      advanceManually();
    }
  });

  if (frame && !reduced) {
    frame.addEventListener('mouseenter', () => {
      heroPaused = true;
      progressBar?.classList.add('is-paused');
    });
    frame.addEventListener('mouseleave', () => {
      heroPaused = false;
      progressBar?.classList.remove('is-paused');
    });
  }

  heroVisibilityHandler = () => {
    const ribbonTrack = document.getElementById('brand-ribbon-track');
    if (document.hidden) {
      progressBar?.classList.add('is-paused');
      ribbonTrack?.classList.add('is-paused');
    } else {
      if (!heroPaused && !reduced) {
        progressBar?.classList.remove('is-paused');
      }
      if (!reduced) {
        ribbonTrack?.classList.remove('is-paused');
      }
    }
  };
  document.addEventListener('visibilitychange', heroVisibilityHandler);

  restartProgress();
  startAutoCycle();
}
