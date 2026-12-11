import {
  COMPANY_INFO,
  HQ_GALLERY,
  TRUST_STATS,
  QUALITY_STANDARDS,
  PORTFOLIO_ITEMS,
  GOOGLE_REVIEWS_META
} from '../data.js';
import { esc, renderResponsiveImg, standardIconSvg } from '../core/utils.js';

export function renderAbout() {
  const communityFeedIds = ['PF-01', 'PF-04', 'PF-05', 'PF-06', 'PF-08', 'PF-09'];
  const communityItems = communityFeedIds
    .map((id) => PORTFOLIO_ITEMS.find((p) => p.id === id))
    .filter(Boolean);
  const mainHq = HQ_GALLERY[0];
  const subHq = HQ_GALLERY.slice(1);

  return `
    <section class="editorial-section about-hero-grid" aria-labelledby="about-heading">
      <div>
        <h1 id="about-heading" style="margin-bottom:14px;">Tentang ${esc(COMPANY_INFO.brandName)}</h1>
        <p class="hero-lead" style="margin-bottom:14px;">
          Berbasis di Bantul, Yogyakarta sejak ${COMPANY_INFO.sinceYear}, Dhanis Production menyediakan layanan penyewaan sound system, tata cahaya panggung, layar LED videotron, genset silent, alat musik backline, dan rigging panggung lengkap dengan sound engineer dan kru lapangan.
        </p>
        <p style="font-size:0.95rem;color:var(--color-text-secondary);margin-bottom:20px;">
          Seluruh unit dirawat, diuji coba, dan dimuat ke flight case langsung dari workshop kami di ${esc(COMPANY_INFO.address)}. Kami melayani kebutuhan konser, resepsi pernikahan, acara kampus, dan kegiatan instansi di ${esc(COMPANY_INFO.serviceArea)}.
        </p>
        <div class="stage-cta-row" style="margin-bottom:0;">
          <button type="button" class="btn btn-primary btn-lg" data-nav="catalog">Lihat Katalog Alat</button>
          <a class="btn btn-secondary btn-lg" href="${esc(COMPANY_INFO.whatsappUrl)}" target="_blank" rel="noopener noreferrer">WhatsApp 24 Jam</a>
        </div>
      </div>

      <div class="about-hq-gallery">
        ${
          mainHq
            ? `
          <button type="button" class="hq-photo-tile about-hq-main-tile" data-lightbox-hq="0" aria-label="Perbesar foto: ${esc(mainHq.caption)}">
            <span class="hq-photo-frame">
              <img src="${esc(mainHq.src)}" alt="${esc(mainHq.alt)}" width="800" height="540" loading="eager" decoding="async">
            </span>
            <span class="hq-photo-label">${esc(mainHq.caption)}</span>
          </button>`
            : ''
        }
        <div class="about-hq-subgrid">
          ${subHq
            .map(
              (hq, idx) => `
            <button type="button" class="hq-photo-tile" data-lightbox-hq="${idx + 1}" aria-label="Perbesar foto: ${esc(hq.caption)}">
              <span class="hq-photo-frame">
                <img src="${esc(hq.src)}" alt="${esc(hq.alt)}" width="400" height="280" loading="lazy" decoding="async">
              </span>
              <span class="hq-photo-label">${esc(hq.caption)}</span>
            </button>`
            )
            .join('')}
        </div>
      </div>
    </section>

    <section class="editorial-section" aria-labelledby="about-stats-heading">
      <div class="page-header" style="margin-bottom:20px;border-bottom:none;padding-bottom:0;">
        <div>
          <h2 id="about-stats-heading">Statistik Pengalaman &amp; Kapasitas</h2>
          <p class="page-desc">Rekam jejak operasional lapangan di Yogyakarta dan Jawa Tengah sejak tahun ${COMPANY_INFO.sinceYear}.</p>
        </div>
      </div>
      <dl class="about-stats-ledger">
        ${TRUST_STATS.map(
          (st) => `
          <div class="about-stat-cell">
            <span class="about-stat-tick" aria-hidden="true"></span>
            <dt class="about-stat-label">${esc(st.label)}</dt>
            <dd class="about-stat-value">${esc(st.isDecimal ? Number(st.target).toFixed(1) : Number(st.target).toLocaleString('id-ID'))}${esc(st.suffix)}</dd>
          </div>`
        ).join('')}
      </dl>
    </section>

    <section class="editorial-section" aria-labelledby="about-adv-heading">
      <div class="page-header" style="margin-bottom:20px;border-bottom:none;padding-bottom:0;">
        <div>
          <h2 id="about-adv-heading">Keunggulan Layanan &amp; Standar Lapangan</h2>
          <p class="page-desc">Prosedur kerja rutin mulai dari pengecekan unit di gudang hingga pengawalan acara oleh teknisi kami.</p>
        </div>
      </div>
      <div class="about-advantages-ledger">
        ${QUALITY_STANDARDS.map(
          (std) => `
          <article class="about-advantage-row">
            <span class="standard-icon-mark" aria-hidden="true">${standardIconSvg(std.icon)}</span>
            <div>
              <h3 style="font-size:1.05rem;margin-bottom:4px;">${esc(std.title)}</h3>
              <p style="font-size:0.9rem;color:var(--color-text-secondary);margin:0;">${esc(std.desc)}</p>
            </div>
          </article>`
        ).join('')}
      </div>
      <div class="about-ops-strip">
        <div>
          <strong>Konsultasi 24 Jam</strong>
          <span>${esc(COMPANY_INFO.availabilityNote)}</span>
        </div>
        <div>
          <strong>Kebijakan DP &amp; Pelunasan</strong>
          <span>${esc(COMPANY_INFO.dpPolicy)}</span>
        </div>
        <div>
          <strong>Survei &amp; Cek Unit Langsung</strong>
          <span>Panitia acara dipersilakan mengecek fisik alat di workshop Bantul sebelum acara.</span>
        </div>
      </div>
    </section>

    <section class="editorial-section instagram-editorial" aria-labelledby="about-ig-heading">
      <div class="instagram-head">
        <div class="instagram-identity">
          <span class="instagram-icon-badge" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <rect x="2" y="2" width="20" height="20" rx="5" ry="5"/>
              <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/>
              <line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/>
            </svg>
          </span>
          <div>
            <h2 id="about-ig-heading" style="margin:0 0 4px;">Komunitas Instagram ${esc(COMPANY_INFO.brandHandle)}</h2>
            <p style="margin:0;font-size:0.9rem;color:var(--color-text-secondary);">
              <strong>${esc(COMPANY_INFO.instagramFollowers)} Pengikut</strong> &middot; Dokumentasi setting panggung konser, resepsi wedding, dan acara terbaru di Yogyakarta.
            </p>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;">
          <a class="btn btn-primary" href="https://www.instagram.com/soundsystemjogja.id/" target="_blank" rel="noopener noreferrer">Ikuti @soundsystemjogja.id</a>
          <button type="button" class="equip-zoom-link" data-nav="portfolio">Lihat portofolio lengkap</button>
        </div>
      </div>

      <div class="instagram-grid">
        ${communityItems
          .map(
            (pf) => `
          <button type="button" class="instagram-tile" data-lightbox-pf="${esc(pf.id)}" aria-label="Lihat dokumentasi ${esc(pf.title)}">
            <span class="instagram-tile-frame">
              ${renderResponsiveImg(pf.src, `${pf.title}: ${pf.subtitle}`, {
                className: 'instagram-tile-img',
                width: 480,
                height: 360
              })}
            </span>
            <span class="instagram-tile-label">${esc(pf.categoryLabel)}</span>
          </button>`
          )
          .join('')}
      </div>

      <div class="instagram-foot">
        <span>Rating Google Maps: <strong style="color:var(--color-text-primary);">${GOOGLE_REVIEWS_META.score.toFixed(1)}/5.0</strong> (${GOOGLE_REVIEWS_META.totalCount} ulasan terverifikasi)</span>
        <a class="reviews-inline-link" href="${esc(COMPANY_INFO.mapsUrl)}" target="_blank" rel="noopener noreferrer">Lokasi Workshop Bantul di Google Maps</a>
      </div>
    </section>
  `;
}
