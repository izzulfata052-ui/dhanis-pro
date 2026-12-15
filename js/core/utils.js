export function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInlineSafeMarkdown(escapedLine) {
  return escapedLine
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/`([^`]+)`/g, '<code class="chat-md-code">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

/**
 * Safe markdown renderer for AI chat responses:
 * Always HTML-escapes the raw string first (zero XSS risk), then converts
 * inline code (`SKU`), bold (**text**), and unordered bullet lists (- / *).
 */
export function formatSafeMarkdown(rawText) {
  const escaped = esc(String(rawText ?? '').replace(/\r\n/g, '\n'));
  const lines = escaped.split('\n');
  const out = [];
  let inList = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line === '') {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      continue;
    }
    const bulletMatch = line.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      if (!inList) {
        out.push('<ul class="chat-md-list">');
        inList = true;
      }
      out.push(`<li>${formatInlineSafeMarkdown(bulletMatch[1])}</li>`);
    } else {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      out.push(`<p>${formatInlineSafeMarkdown(line)}</p>`);
    }
  }
  if (inList) out.push('</ul>');
  return `<div class="chat-md-body">${out.join('') || '<p></p>'}</div>`;
}

/**
 * Renders a responsive <picture> with 480w and 960w WebP sources for portfolio and blog JPG assets,
 * falling back cleanly to the original image path for all other formats.
 */
export function renderResponsiveImg(src, alt, opts = {}) {
  const safeSrc = String(src || '');
  const cls = opts.className ? ` class="${esc(opts.className)}"` : '';
  const width = opts.width ? ` width="${esc(opts.width)}"` : '';
  const height = opts.height ? ` height="${esc(opts.height)}"` : '';
  const loading = opts.loading !== undefined ? ` loading="${esc(opts.loading)}"` : ' loading="lazy"';
  const decoding = opts.decoding !== undefined ? ` decoding="${esc(opts.decoding)}"` : ' decoding="async"';
  const style = opts.style ? ` style="${esc(opts.style)}"` : '';
  const sizes = opts.sizes || '(max-width: 640px) 92vw, (max-width: 1024px) 46vw, 380px';

  const imgTag = `<img src="${esc(safeSrc)}" alt="${esc(alt)}"${cls}${width}${height}${loading}${decoding}${style}>`;
  if (/^\.\/assets\/images\/(portfolio|blog)\/.+\.jpg$/i.test(safeSrc)) {
    const base = safeSrc.slice(0, -4);
    const srcset = `${base}-480w.webp 480w, ${base}-960w.webp 960w`;
    return `<picture><source type="image/webp" srcset="${esc(srcset)}" sizes="${esc(sizes)}">${imgTag}</picture>`;
  }
  return imgTag;
}

export function rp(num) {
  return 'Rp ' + Number(num || 0).toLocaleString('id-ID');
}

export function nowStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function todayISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function computeEndDate(startDate, maxDuration = 1) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(startDate || ''))) return startDate;
  const days = Math.max(1, Number(maxDuration || 1));
  if (days <= 1) return startDate;
  const dt = new Date(`${startDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + (days - 1));
  return dt.toISOString().slice(0, 10);
}

export function daysBetweenInclusive(startDate, endDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(startDate || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(endDate || ''))) {
    return 1;
  }
  if (endDate < startDate) return 1;
  const s = new Date(`${startDate}T00:00:00Z`).getTime();
  const e = new Date(`${endDate}T00:00:00Z`).getTime();
  return Math.max(1, Math.min(30, Math.round((e - s) / 86400000) + 1));
}

export function statusBadge(status) {
  const map = {
    Draft: 'badge-neutral',
    Submitted: 'badge-info',
    'Under Review': 'badge-warning',
    'Quotation Sent': 'badge-info',
    Sent: 'badge-info',
    Superseded: 'badge-neutral',
    Approved: 'badge-success',
    Confirmed: 'badge-success',
    'In Progress': 'badge-warning',
    Completed: 'badge-success',
    Rejected: 'badge-error',
    Cancelled: 'badge-error',
    Unpaid: 'badge-error',
    'Partially Paid': 'badge-warning',
    Paid: 'badge-success',
    Verified: 'badge-success',
    Pending: 'badge-warning',
    Published: 'badge-success',
    'In Repair': 'badge-warning',
    Open: 'badge-warning',
    Resolved: 'badge-success',
    Aktif: 'badge-success',
    Nonaktif: 'badge-error'
  };
  const cls = map[status] || 'badge-neutral';
  return `<span class="badge ${cls}">${esc(status)}</span>`;
}

export function loadStoredJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function saveStoredJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function hasLocalPhpApi() {
  const { protocol, hostname, port } = window.location;
  if (protocol !== 'http:' && protocol !== 'https:') return false;
  // Static Node dev preview on port 4173 serves assets without a PHP/MariaDB backend.
  if (port === '4173') return false;
  // Vercel hosts the static frontend only; PHP API and MariaDB stay on Apache.
  if (hostname.endsWith('.vercel.app')) return false;
  return true;
}

export function getBasePrefix() {
  if (typeof document !== 'undefined') {
    const p = document.documentElement?.dataset?.basePrefix;
    if (p === '..' || p === '.') return p;
  }
  return '.';
}

export function assetPath(rel) {
  const clean = String(rel || '').replace(/^\.\//, '').replace(/^\//, '');
  return `${getBasePrefix()}/${clean}`;
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function socialIconSvg(id) {
  if (id === 'instagram') {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>';
  }
  if (id === 'maps') {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>';
  }
  if (id === 'email') {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>';
  }
  return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>';
}

export function standardIconSvg(id) {
  if (id === 'check') {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>';
  }
  if (id === 'crew') {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>';
  }
  if (id === 'shield') {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';
  }
  return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="1" y="3" width="15" height="13" rx="1"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>';
}

export function renderStars(score) {
  const num = Number(score || 5);
  const clamped = Math.max(0, Math.min(5, Number.isFinite(num) ? num : 5));
  const starPath = 'M10 1.4l2.47 5.01 5.53.8-4 3.9.94 5.51L10 14.01l-4.94 2.61.94-5.51-4-3.9 5.53-.8L10 1.4z';
  const filledSvg = `<svg class="review-star-svg" width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="${starPath}"/></svg>`;
  const emptySvg = `<svg class="review-star-svg review-star-empty" width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="${starPath}"/></svg>`;
  let out = '';
  for (let i = 0; i < 5; i += 1) {
    const fillPct = Math.round(Math.max(0, Math.min(1, clamped - i)) * 100);
    if (fillPct >= 100) {
      out += filledSvg;
    } else if (fillPct <= 0) {
      out += emptySvg;
    } else {
      out += `<span class="review-star-partial" aria-hidden="true">${emptySvg}<span class="review-star-fill" style="width:${fillPct}%">${filledSvg}</span></span>`;
    }
  }
  return `<span class="review-stars" role="img" aria-label="Rating ${esc(clamped.toFixed(1))} dari 5 bintang">${out}</span>`;
}
