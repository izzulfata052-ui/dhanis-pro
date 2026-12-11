#!/usr/bin/env python3
"""
Dhanis Pro -> FigCraft Desktop Realtime Editable Layer Sync Daemon.

Watches web source files & assets (index.html, DESIGN.md, PRODUCT.md,
styles/**/*.css, js/**/*.js, assets/**/*) and compiles every live screen from
Chrome DevTools Protocol directly into editable, structured FigCraft layers
(sections, cards, buttons, badges, inputs, text nodes, cropped photos, icons)
across 3 FigCraft pages:
  - 01 - Live Website (Desktop Light) [Opening Page, 10 screens + Token Status]
  - 02 - Live Website (Desktop Dark)  [6 screens]
  - 03 - Live Website (Mobile 390)    [9 true-mobile 390px screens, Light & Dark]
while preserving the original 9 mobile wireframes safely under
"Archive - Wireframe Awal".
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
WORKSPACE_PARENT = PROJECT_ROOT.parent
FIGCRAFT_DIR = WORKSPACE_PARENT / "dhanis-pro-figcraft"
DOC_PATH = FIGCRAFT_DIR / "dhanis-pro-mobile-prototype.figcraft"
CAPTURE_DIR = FIGCRAFT_DIR / "live-captures"
ASSET_CACHE_DIR = CAPTURE_DIR / "assets-cache"
LOG_DIR = PROJECT_ROOT / "logs"
LOG_FILE = LOG_DIR / "figcraft-live-sync.log"

FIGCRAFT_HOST = os.environ.get("FIGCRAFT_HOST", "127.0.0.1")
FIGCRAFT_PORT = int(os.environ.get("FIGCRAFT_PORT", "7979"))

NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

ARCHIVE_PAGE_OLD_NAME = "Page 1"
ARCHIVE_PAGE_NAME = "Archive - Wireframe Awal"
LEGACY_LIVE_PAGE_NAME = "Live Web Sync (Auto)"
TOKEN_FRAME_NAME = "00 - Live Design Tokens & Status"
COLLECTION_NAME = "Dhanis Pro Tokens"

TOKEN_KEYS = [
    "bg",
    "surface",
    "surface-subtle",
    "primary",
    "accent",
    "accent-hover",
    "accent-subtle",
    "text-primary",
    "text-secondary",
    "border",
    "border-strong",
    "success",
    "warning",
    "error",
]

LIVE_PAGE_SPECS = [
    {
        "name": "01 - Live Website (Desktop Light)",
        "background": "#ECEAE4",
        "is_opening": True,
        "has_status_frame": True,
        "y_start": 460,
        "x_gap": 1560,
        "screens": [
            {"frame_name": "01 - Beranda (Home)", "hash": "#home", "width": 1440, "base_height": 900, "mobile": False, "theme": "light"},
            {"frame_name": "02 - Katalog Peralatan", "hash": "#catalog", "width": 1440, "base_height": 900, "mobile": False, "theme": "light"},
            {"frame_name": "03 - Detail Produk (SS-LA-40K)", "hash": "#product-detail", "width": 1440, "base_height": 900, "mobile": False, "theme": "light"},
            {"frame_name": "04 - Dhanis AI Agent", "hash": "#ai-customer", "width": 1440, "base_height": 900, "mobile": False, "theme": "light"},
            {"frame_name": "05 - Form Permintaan Sewa", "hash": "#rental-request", "width": 1440, "base_height": 900, "mobile": False, "theme": "light"},
            {"frame_name": "06 - Lacak & Pesanan Saya", "hash": "#my-orders", "width": 1440, "base_height": 900, "mobile": False, "theme": "light"},
            {"frame_name": "07 - Blog & Panduan Teknis", "hash": "#blog", "width": 1440, "base_height": 900, "mobile": False, "theme": "light"},
            {"frame_name": "08 - Portofolio Event", "hash": "#portfolio", "width": 1440, "base_height": 900, "mobile": False, "theme": "light"},
            {"frame_name": "09 - Tentang Kami", "hash": "#about", "width": 1440, "base_height": 900, "mobile": False, "theme": "light"},
            {"frame_name": "10 - Masuk Akun", "hash": "#login", "width": 1440, "base_height": 900, "mobile": False, "theme": "light"},
        ],
    },
    {
        "name": "02 - Live Website (Desktop Dark)",
        "background": "#0D0D0C",
        "is_opening": False,
        "has_status_frame": False,
        "y_start": 0,
        "x_gap": 1560,
        "screens": [
            {"frame_name": "01 - Beranda (Dark)", "hash": "#home", "width": 1440, "base_height": 900, "mobile": False, "theme": "dark"},
            {"frame_name": "02 - Katalog Peralatan (Dark)", "hash": "#catalog", "width": 1440, "base_height": 900, "mobile": False, "theme": "dark"},
            {"frame_name": "03 - Detail Produk (Dark)", "hash": "#product-detail", "width": 1440, "base_height": 900, "mobile": False, "theme": "dark"},
            {"frame_name": "04 - Dhanis AI Agent (Dark)", "hash": "#ai-customer", "width": 1440, "base_height": 900, "mobile": False, "theme": "dark"},
            {"frame_name": "05 - Blog & Panduan (Dark)", "hash": "#blog", "width": 1440, "base_height": 900, "mobile": False, "theme": "dark"},
            {"frame_name": "06 - Tentang Kami (Dark)", "hash": "#about", "width": 1440, "base_height": 900, "mobile": False, "theme": "dark"},
        ],
    },
    {
        "name": "03 - Live Website (Mobile 390)",
        "background": "#ECEAE4",
        "is_opening": False,
        "has_status_frame": False,
        "y_start": 0,
        "x_gap": 470,
        "screens": [
            {"frame_name": "01 - Beranda (Mobile Light)", "hash": "#home", "width": 390, "base_height": 844, "mobile": True, "theme": "light"},
            {"frame_name": "02 - Beranda (Mobile Dark)", "hash": "#home", "width": 390, "base_height": 844, "mobile": True, "theme": "dark"},
            {"frame_name": "03 - Katalog (Mobile)", "hash": "#catalog", "width": 390, "base_height": 844, "mobile": True, "theme": "light"},
            {"frame_name": "04 - Detail Produk (Mobile)", "hash": "#product-detail", "width": 390, "base_height": 844, "mobile": True, "theme": "light"},
            {"frame_name": "05 - Dhanis AI (Mobile)", "hash": "#ai-customer", "width": 390, "base_height": 844, "mobile": True, "theme": "light"},
            {"frame_name": "06 - Form Sewa (Mobile)", "hash": "#rental-request", "width": 390, "base_height": 844, "mobile": True, "theme": "light"},
            {"frame_name": "07 - Pesanan Saya (Mobile)", "hash": "#my-orders", "width": 390, "base_height": 844, "mobile": True, "theme": "light"},
            {"frame_name": "08 - Blog (Mobile)", "hash": "#blog", "width": 390, "base_height": 844, "mobile": True, "theme": "light"},
            {"frame_name": "09 - Tentang Kami (Mobile)", "hash": "#about", "width": 390, "base_height": 844, "mobile": True, "theme": "light"},
        ],
    },
]


DOM_EXTRACTOR_JS = r"""
(async (screenWidth, defaultBg) => {
  const MAX_DEPTH = 18;
  const MAX_NODES = 2000;
  let nodeBudget = 0;

  const parseRgba = (raw) => {
    if (!raw || raw === 'none' || raw === 'transparent') return null;
    const m = raw.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)/i);
    if (!m) return null;
    const r = Math.max(0, Math.min(255, Math.round(parseFloat(m[1]))));
    const g = Math.max(0, Math.min(255, Math.round(parseFloat(m[2]))));
    const b = Math.max(0, Math.min(255, Math.round(parseFloat(m[3]))));
    let a = 1;
    if (m[4] !== undefined) {
      a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    }
    if (!isFinite(a) || a <= 0.01) return null;
    const hex2 = (n) => n.toString(16).padStart(2, '0').toUpperCase();
    if (a >= 0.995) return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
    return `#${hex2(r)}${hex2(g)}${hex2(b)}${hex2(Math.round(a * 255))}`;
  };

  const truncName = (s, maxLen = 36) => {
    const clean = (s || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    return clean.length > maxLen ? clean.slice(0, maxLen - 1) + '…' : clean;
  };

  const rasterizeSvgToDataUrl = (svgEl, colorHex, w, h) => new Promise((resolve) => {
    try {
      const rw = Math.max(1, Math.round(w));
      const rh = Math.max(1, Math.round(h));
      const clone = svgEl.cloneNode(true);
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      clone.setAttribute('width', String(rw));
      clone.setAttribute('height', String(rh));
      if (!clone.getAttribute('viewBox')) {
        clone.setAttribute('viewBox', `0 0 ${rw} ${rh}`);
      }
      const resolvedColor = (colorHex && colorHex.length >= 7) ? colorHex.slice(0, 7) : '#171614';
      clone.style.color = resolvedColor;

      let xml = new XMLSerializer().serializeToString(clone);
      xml = xml.replace(/currentColor/gi, resolvedColor);

      const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const im = new Image();
      const timer = setTimeout(() => { URL.revokeObjectURL(blobUrl); resolve(null); }, 1200);
      im.onload = () => {
        clearTimeout(timer);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = rw * 2;
          canvas.height = rh * 2;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(im, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(blobUrl);
          resolve(canvas.toDataURL('image/png'));
        } catch (_) {
          URL.revokeObjectURL(blobUrl);
          resolve(null);
        }
      };
      im.onerror = () => { clearTimeout(timer); URL.revokeObjectURL(blobUrl); resolve(null); };
      im.src = blobUrl;
    } catch (_) {
      resolve(null);
    }
  });

  const rasterizeImgSvgToDataUrl = (imgEl, w, h) => new Promise((resolve) => {
    try {
      const rw = Math.max(2, Math.round(w * 2));
      const rh = Math.max(2, Math.round(h * 2));
      const canvas = document.createElement('canvas');
      canvas.width = rw;
      canvas.height = rh;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(imgEl, 0, 0, rw, rh);
      resolve(canvas.toDataURL('image/png'));
    } catch (_) {
      resolve(null);
    }
  });

  const isVisibleEl = (el, cs, rect) => {
    if (!el || !cs || !rect) return false;
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const op = parseFloat(cs.opacity || '1');
    if (!isFinite(op) || op < 0.02) return false;
    if (rect.width < 0.8 || rect.height < 0.8) return false;
    const id = el.id || '';
    if (id === 'app-preloader' || id === 'modal-backdrop' || id === 'drawer-backdrop' || id === 'toast-region') return false;
    if (el.classList.contains('sr-only')) return false;
    if (el.classList.contains('hero-bg-slide') && !el.classList.contains('is-active')) return false;
    return true;
  };

  const isClippedOut = (rect, clipRect) => {
    if (!clipRect) return false;
    return (
      rect.right <= clipRect.left + 0.5 ||
      rect.left >= clipRect.right - 0.5 ||
      rect.bottom <= clipRect.top + 0.5 ||
      rect.top >= clipRect.bottom - 0.5
    );
  };

  const clampRadii = (cs, w, h) => {
    const raw = [
      parseFloat(cs.borderTopLeftRadius) || 0,
      parseFloat(cs.borderTopRightRadius) || 0,
      parseFloat(cs.borderBottomRightRadius) || 0,
      parseFloat(cs.borderBottomLeftRadius) || 0,
    ];
    const maxR = Math.max(0, Math.min(w, h) / 2);
    const clamped = raw.map((v) => Math.round(Math.min(maxR, Math.max(0, v)) * 10) / 10);
    if (clamped.every((v) => v <= 0.1)) return null;
    if (clamped.every((v) => Math.abs(v - clamped[0]) < 0.2)) return clamped[0];
    return clamped;
  };

  const extractBorders = (cs) => {
    const sides = [
      { key: 'strokeTopWeight', w: parseFloat(cs.borderTopWidth) || 0, s: cs.borderTopStyle, c: parseRgba(cs.borderTopColor) },
      { key: 'strokeRightWeight', w: parseFloat(cs.borderRightWidth) || 0, s: cs.borderRightStyle, c: parseRgba(cs.borderRightColor) },
      { key: 'strokeBottomWeight', w: parseFloat(cs.borderBottomWidth) || 0, s: cs.borderBottomStyle, c: parseRgba(cs.borderBottomColor) },
      { key: 'strokeLeftWeight', w: parseFloat(cs.borderLeftWidth) || 0, s: cs.borderLeftStyle, c: parseRgba(cs.borderLeftColor) },
    ];
    const active = sides.filter((x) => x.w >= 0.4 && x.s !== 'none' && x.c);
    if (!active.length) return {};
    const strokeCol = active[0].c;
    const weights = sides.map((x) => (x.s !== 'none' && x.c && x.w >= 0.4) ? Math.round(x.w * 100) / 100 : 0);
    const out = { stroke: strokeCol, strokeAlign: 'inside' };
    if (weights.every((v) => Math.abs(v - weights[0]) < 0.05)) {
      out.strokeWeight = weights[0];
    } else {
      sides.forEach((x, idx) => { out[x.key] = weights[idx]; });
    }
    return out;
  };

  const semanticName = (el) => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'header') return 'Header / Top Navigation';
    if (tag === 'footer') return 'Footer / Dhanis Production';
    if (tag === 'nav' && el.classList.contains('mobile-bottom-nav')) return 'Nav / Mobile Bottom Bar';
    if (tag === 'nav' && el.classList.contains('right-side-nav')) return 'Nav / Floating Quick Bar';
    if (tag === 'section') {
      const h = el.querySelector('h1, h2, h3');
      const lbl = truncName(h ? h.innerText : (el.getAttribute('aria-labelledby') || el.id || 'Section'));
      return `Section / ${lbl || 'Block'}`;
    }
    if (tag === 'article' || el.classList.contains('card')) {
      const h = el.querySelector('h3, h2, .equip-meta-bar');
      const lbl = truncName(h ? h.innerText : (el.innerText || 'Card'));
      return `Card / ${lbl || 'Item'}`;
    }
    if (tag === 'button' || el.classList.contains('btn')) {
      const lbl = truncName(el.innerText || el.getAttribute('aria-label') || 'Action');
      return `Button / ${lbl || 'Action'}`;
    }
    if (tag === 'input' || tag === 'select' || tag === 'textarea') {
      const lbl = truncName(el.placeholder || el.getAttribute('aria-label') || el.id || tag);
      return `Input / ${lbl}`;
    }
    if (el.classList.contains('hero-media-stage')) return 'Hero / Stage Carousel';
    if (el.classList.contains('estimator-box')) return 'Widget / Estimator Biaya';
    if (el.classList.contains('brand-ribbon-viewport')) return 'Ribbon / Merek & Rekanan';
    if (el.classList.contains('hq-map-card')) return 'Card / Peta Gudang Bantul';
    if (el.classList.contains('badge')) return `Badge / ${truncName(el.innerText, 24)}`;
    return truncName(el.id || (typeof el.className === 'string' ? el.className.split(/\s+/)[0] : '') || tag, 30) || tag;
  };

  const isSemanticContainer = (el) => {
    const tag = el.tagName.toLowerCase();
    if (['header', 'section', 'article', 'footer', 'nav', 'button', 'a', 'details'].includes(tag)) {
      if (tag === 'a' && !el.classList.contains('btn') && !el.classList.contains('right-nav-btn') && !el.classList.contains('footer-social-pill')) {
        return false;
      }
      return true;
    }
    return (
      el.classList.contains('card') ||
      el.classList.contains('hero-split') ||
      el.classList.contains('estimator-box') ||
      el.classList.contains('brand-ribbon-viewport') ||
      el.classList.contains('hq-map-card') ||
      el.classList.contains('review-summary-card') ||
      el.classList.contains('review-card') ||
      el.classList.contains('flow-step-row') ||
      el.classList.contains('faq-item') ||
      el.classList.contains('standard-row-item') ||
      el.classList.contains('badge') ||
      el.classList.contains('brand-logo-chip') ||
      el.classList.contains('quick-chip') ||
      el.classList.contains('tab-btn') ||
      el.classList.contains('hero-media-stage')
    );
  };

  const makeTextNodeFromRect = (textStr, r, parentRect, cs, namePrefix = 'Text') => {
    const clean = (textStr || '').replace(/\s+/g, ' ').trim();
    if (!clean || r.width < 1 || r.height < 1) return null;
    if (nodeBudget >= MAX_NODES) return null;
    nodeBudget += 1;

    const rawSize = parseFloat(cs.fontSize) || 14;
    const scale = rawSize >= 17 ? 0.85 : 0.89;
    const fSize = Math.max(9, Math.round(rawSize * scale * 10) / 10);
    let rawWeight = parseInt(cs.fontWeight, 10);
    if (!isFinite(rawWeight)) rawWeight = cs.fontWeight === 'bold' ? 700 : 400;
    const fWeight = Math.min(800, Math.max(400, Math.round(rawWeight / 100) * 100));

    let lhNum = parseFloat(cs.lineHeight);
    if (!isFinite(lhNum) || cs.lineHeight === 'normal') {
      lhNum = Math.round(fSize * 1.36);
    } else {
      lhNum = Math.round(lhNum * (rawSize >= 17 ? 0.96 : 0.98));
    }
    const isSingleLine = r.height <= Math.max(lhNum, rawSize * 1.35) * 1.48;
    const align = ['center', 'right', 'justify'].includes(cs.textAlign)
      ? (cs.textAlign === 'justify' ? 'justified' : cs.textAlign)
      : 'left';

    let x = Math.round((r.left - parentRect.left) * 10) / 10;
    const y = Math.round((r.top - parentRect.top) * 10) / 10;
    let w = Math.ceil(r.width) + (isSingleLine ? 6 : 12);
    const h = Math.ceil(r.height) + (isSingleLine ? 2 : 4);
    let autoResize = isSingleLine ? 'widthAndHeight' : 'height';

    if (isSingleLine && align === 'right') {
      w = Math.ceil(r.width) + 20;
      x = Math.round(((r.right - parentRect.left) - w) * 10) / 10;
      autoResize = 'none';
    } else if (isSingleLine && align === 'center') {
      w = Math.ceil(r.width) + 20;
      x = Math.round((((r.left + r.right) / 2 - parentRect.left) - w / 2) * 10) / 10;
      autoResize = 'none';
    }

    const props = {
      fontFamily: 'Inter',
      fontWeight: fWeight,
      fontSize: fSize,
      lineHeight: Math.round(lhNum),
      fill: parseRgba(cs.color) || '#171614',
      textAlign: align,
      textAutoResize: autoResize,
    };

    const tTrans = cs.textTransform;
    if (tTrans === 'uppercase') props.textCase = 'upper';
    else if (tTrans === 'lowercase') props.textCase = 'lower';
    else if (tTrans === 'capitalize') props.textCase = 'title';

    const ls = parseFloat(cs.letterSpacing);
    if (isFinite(ls) && Math.abs(ls) >= 0.2) {
      props.letterSpacing = Math.round(ls * 10) / 10;
    } else if (rawSize >= 17) {
      props.letterSpacing = -0.35;
    }

    if ((cs.textDecorationLine || '').includes('underline')) {
      props.textDecoration = 'underline';
    }

    const op = parseFloat(cs.opacity || '1');
    if (isFinite(op) && op < 0.99) props.opacity = Math.round(op * 100) / 100;

    return {
      type: 'text',
      name: `${namePrefix} / ${truncName(clean, 34)}`,
      x,
      y,
      width: Math.max(8, w),
      height: Math.max(12, h),
      characters: clean,
      select: false,
      props,
    };
  };

  const canConsolidatePureText = (el) => {
    const kids = Array.from(el.children);
    if (!kids.length) return (el.innerText || '').trim().length > 0;
    const parentColor = getComputedStyle(el).color;
    for (const k of kids) {
      const ktag = k.tagName.toLowerCase();
      const isPlainInlineLink =
        ktag === 'a' &&
        !k.classList.contains('btn') &&
        !k.classList.contains('footer-social-pill') &&
        !k.classList.contains('right-nav-item') &&
        !k.classList.contains('equip-zoom-link');
      if (!isPlainInlineLink && !['span', 'strong', 'b', 'em', 'i', 'small', 'code', 'mark', 'br'].includes(ktag)) return false;
      const kcs = getComputedStyle(k);
      if (kcs.display === 'block' || kcs.display === 'flex' || kcs.display === 'grid') return false;
      if (parseRgba(kcs.backgroundColor)) return false;
      if ((parseFloat(kcs.borderTopWidth) || 0) > 0 || (parseFloat(kcs.borderBottomWidth) || 0) > 0) return false;
      if (!isPlainInlineLink && kcs.color !== parentColor) return false;
      if (!canConsolidatePureText(k)) return false;
    }
    return (el.innerText || '').trim().length > 0;
  };

  const rootRect = { left: 0, top: 0, right: screenWidth, bottom: document.documentElement.scrollHeight };

  const walk = async (node, parentRect, depth, clipRect) => {
    if (nodeBudget >= MAX_NODES || depth > MAX_DEPTH) return [];

    if (node.nodeType === Node.TEXT_NODE) {
      const txt = (node.nodeValue || '').replace(/\s+/g, ' ').trim();
      if (!txt) return [];
      const parentEl = node.parentElement;
      if (!parentEl) return [];
      const pcs = getComputedStyle(parentEl);
      if (pcs.display === 'none' || pcs.visibility === 'hidden') return [];
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (isClippedOut(r, clipRect)) return [];
      const tnode = makeTextNodeFromRect(txt, r, parentRect, pcs);
      return tnode ? [tnode] : [];
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return [];
    const el = node;
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    if (!isVisibleEl(el, cs, rect) || isClippedOut(rect, clipRect)) return [];

    const tag = el.tagName.toLowerCase();

    // Handle <img>
    if (tag === 'img') {
      if (nodeBudget >= MAX_NODES) return [];
      nodeBudget += 1;
      const x = Math.round((rect.left - parentRect.left) * 10) / 10;
      const y = Math.round((rect.top - parentRect.top) * 10) / 10;
      const w = Math.max(2, Math.round(rect.width * 10) / 10);
      const h = Math.max(2, Math.round(rect.height * 10) / 10);
      const radius = clampRadii(cs, w, h);
      const borders = extractBorders(cs);
      const props = { fill: null, ...borders };
      if (radius !== null) props.cornerRadius = radius;
      const op = parseFloat(cs.opacity || '1');
      if (isFinite(op) && op < 0.99) props.opacity = Math.round(op * 100) / 100;

      const src = el.currentSrc || el.getAttribute('src') || '';
      let dataUrl = null;
      if (/\.svg(\?|$)/i.test(src)) {
        dataUrl = await rasterizeImgSvgToDataUrl(el, w, h);
      }
      return [{
        type: 'rectangle',
        name: `Image / ${truncName(el.alt || src.split('/').pop() || 'Photo', 34)}`,
        x, y, width: w, height: h,
        select: false,
        props,
        _img: {
          src,
          mode: cs.objectFit === 'contain' ? 'fit' : 'fill',
          dataUrl,
        },
      }];
    }

    // Handle inline <svg>
    if (tag === 'svg') {
      if (nodeBudget >= MAX_NODES) return [];
      const x = Math.round((rect.left - parentRect.left) * 10) / 10;
      const y = Math.round((rect.top - parentRect.top) * 10) / 10;
      const w = Math.max(2, Math.round(rect.width * 10) / 10);
      const h = Math.max(2, Math.round(rect.height * 10) / 10);
      const iconData = await rasterizeSvgToDataUrl(el, parseRgba(cs.color) || '#171614', w, h);
      if (!iconData) return [];
      nodeBudget += 1;
      const label = truncName(el.getAttribute('aria-label') || el.closest('[aria-label]')?.getAttribute('aria-label') || 'Vector', 28);
      return [{
        type: 'rectangle',
        name: `Icon / ${label}`,
        x, y, width: w, height: h,
        select: false,
        props: { fill: null },
        _img: { src: '', mode: 'fit', dataUrl: iconData },
      }];
    }

    // Handle form controls <input>, <select>, <textarea>
    if (tag === 'input' || tag === 'select' || tag === 'textarea') {
      if (nodeBudget >= MAX_NODES) return [];
      nodeBudget += 1;
      const x = Math.round((rect.left - parentRect.left) * 10) / 10;
      const y = Math.round((rect.top - parentRect.top) * 10) / 10;
      const w = Math.max(8, Math.round(rect.width * 10) / 10);
      const h = Math.max(8, Math.round(rect.height * 10) / 10);
      const fill = parseRgba(cs.backgroundColor) || '#FFFFFF';
      const borders = extractBorders(cs);
      const radius = clampRadii(cs, w, h);
      const props = { fill, ...borders };
      if (radius !== null) props.cornerRadius = radius;

      let valText = '';
      let isPlaceholder = false;
      if (tag === 'select') {
        const opt = el.options && el.selectedIndex >= 0 ? el.options[el.selectedIndex] : null;
        valText = opt ? opt.text : '';
      } else {
        if (el.value && el.value.trim()) valText = el.value.trim();
        else if (el.placeholder) { valText = el.placeholder; isPlaceholder = true; }
      }

      const children = [];
      if (valText && el.type !== 'checkbox' && el.type !== 'radio') {
        const pl = Math.max(8, parseFloat(cs.paddingLeft) || 12);
        const fSize = Math.max(11, Math.round(parseFloat(cs.fontSize) || 14));
        const txColor = isPlaceholder ? '#736E66' : (parseRgba(cs.color) || '#171614');
        const ty = tag === 'textarea' ? (parseFloat(cs.paddingTop) || 10) : Math.max(4, Math.round((h - fSize * 1.35) / 2));
        if (nodeBudget < MAX_NODES) {
          nodeBudget += 1;
          children.push({
            type: 'text',
            name: `Value / ${truncName(valText, 30)}`,
            x: Math.round(pl),
            y: ty,
            width: Math.max(20, Math.round(w - pl - 12)),
            height: Math.round(fSize * 1.4),
            characters: valText,
            select: false,
            props: {
              fontFamily: 'Inter',
              fontWeight: 400,
              fontSize: fSize,
              lineHeight: Math.round(fSize * 1.35),
              fill: txColor,
              textAutoResize: 'height',
            },
          });
        }
      }
      return [{
        type: 'frame',
        name: semanticName(el),
        x, y, width: w, height: h,
        select: false,
        props: { ...props, clip: true },
        children,
      }];
    }

    const fill = parseRgba(cs.backgroundColor);
    const borders = extractBorders(cs);
    const radius = clampRadii(cs, rect.width, rect.height);
    const isClipped = (cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.overflowY === 'hidden' || cs.overflowY === 'clip');
    const nextClip = isClipped
      ? (clipRect ? {
          left: Math.max(clipRect.left, rect.left),
          top: Math.max(clipRect.top, rect.top),
          right: Math.min(clipRect.right, rect.right),
          bottom: Math.min(clipRect.bottom, rect.bottom),
        } : rect)
      : clipRect;

    const hasBoxVisual = Boolean(fill || borders.stroke || radius !== null || isClipped);
    const keepFrame = hasBoxVisual || isSemanticContainer(el);

    // Leaf pure text element without visual box wrapper -> consolidate cleanly into single text node
    if (!hasBoxVisual && !isSemanticContainer(el) && canConsolidatePureText(el)) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const tr = range.getBoundingClientRect();
      if (!isClippedOut(tr, clipRect)) {
        const tn = makeTextNodeFromRect(el.innerText, tr, parentRect, cs);
        if (tn) return [tn];
      }
    }

    // Visual wrapper or container
    const frameX = Math.round((rect.left - parentRect.left) * 10) / 10;
    const frameY = Math.round((rect.top - parentRect.top) * 10) / 10;
    const frameW = Math.max(1, Math.round(rect.width * 10) / 10);
    const frameH = Math.max(1, Math.round(rect.height * 10) / 10);

    if (keepFrame) {
      if (nodeBudget >= MAX_NODES) return [];
      nodeBudget += 1;

      const children = [];
      if (canConsolidatePureText(el)) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const tr = range.getBoundingClientRect();
        const tn = makeTextNodeFromRect(el.innerText, tr, rect, cs);
        if (tn) children.push(tn);
      } else {
        for (const childNode of Array.from(el.childNodes)) {
          if (nodeBudget >= MAX_NODES) break;
          const built = await walk(childNode, rect, depth + 1, nextClip);
          for (const b of built) children.push(b);
        }
      }

      // Skip purely empty invisible boxes that neither draw visuals nor have children
      if (!fill && !borders.stroke && !children.length) {
        return [];
      }

      const props = { fill: null, ...borders };
      if (fill) props.fill = fill;
      else props.fill = null;
      if (radius !== null) props.cornerRadius = radius;
      if (isClipped) props.clip = true;
      const op = parseFloat(cs.opacity || '1');
      if (isFinite(op) && op < 0.99) props.opacity = Math.round(op * 100) / 100;

      // Visual leaf divider/pill without children -> rectangle is cleaner & lighter than frame
      if (!children.length && (fill || borders.stroke)) {
        return [{
          type: 'rectangle',
          name: semanticName(el),
          x: frameX,
          y: frameY,
          width: frameW,
          height: frameH,
          select: false,
          props,
        }];
      }

      return [{
        type: 'frame',
        name: semanticName(el),
        x: frameX,
        y: frameY,
        width: frameW,
        height: frameH,
        select: false,
        props,
        children,
      }];
    }

    // Transparent non-semantic wrapper -> prune & hoist children directly into parent
    const hoisted = [];
    for (const childNode of Array.from(el.childNodes)) {
      if (nodeBudget >= MAX_NODES) break;
      const built = await walk(childNode, parentRect, depth + 1, nextClip);
      for (const b of built) hoisted.push(b);
    }
    return hoisted;
  };

  const hdr = document.querySelector('header.app-header');
  const shellEl = document.getElementById('app-shell') || document.getElementById('main-content');
  const ftr = document.querySelector('footer.app-footer');
  const rnav = document.querySelector('.right-side-nav');
  const bnav = document.getElementById('mobile-bottom-nav');

  const safeWalk = async (el) => (el && nodeBudget < MAX_NODES) ? await walk(el, rootRect, 0, rootRect) : [];
  // Extract chrome (Header, Footer, Navs) first so budget pressure never clips Footer/Header
  const hdrNodes = await safeWalk(hdr);
  const ftrNodes = await safeWalk(ftr);
  const rnavNodes = await safeWalk(rnav);
  const bnavNodes = await safeWalk(bnav);
  const shellNodes = await safeWalk(shellEl);

  const topChildren = [...hdrNodes, ...shellNodes, ...ftrNodes, ...rnavNodes, ...bnavNodes];

  const bodyBg = parseRgba(getComputedStyle(document.body).backgroundColor) || defaultBg;
  return {
    width: screenWidth,
    height: Math.max(844, Math.ceil(document.documentElement.scrollHeight)),
    background: bodyBg,
    children: topChildren,
  };
})
"""


def log_msg(message: str) -> None:
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    line = f"[{stamp}] {message}"
    try:
        with LOG_FILE.open("a", encoding="utf-8") as fh:
            fh.write(line + "\n")
    except OSError:
        pass
    print(line, flush=True)


def find_existing_path(env_key: str, candidates: list[str]) -> str | None:
    env_val = os.environ.get(env_key)
    if env_val and os.path.exists(env_val):
        return env_val
    for cand in candidates:
        expanded = os.path.expandvars(cand)
        if os.path.exists(expanded):
            return expanded
    return None


def resolve_figcraft_cli() -> str:
    found = find_existing_path(
        "FIGCRAFT_CLI_PATH",
        [
            r"C:\Program Files\FigCraft\figcraft-cli.exe",
            r"C:\Program Files\ArtCraft\FigCraft\figcraft-cli.exe",
            r"%LOCALAPPDATA%\Programs\FigCraft\figcraft-cli.exe",
        ],
    )
    if not found:
        raise FileNotFoundError("figcraft-cli.exe tidak ditemukan pada sistem.")
    return found


def resolve_browser_exe() -> str:
    found = find_existing_path(
        "DHANIS_CHROME_PATH",
        [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        ],
    )
    if not found:
        raise FileNotFoundError("Chrome/Edge tidak ditemukan untuk ekstraksi DOM live.")
    return found


def is_port_open(host: str = FIGCRAFT_HOST, port: int = FIGCRAFT_PORT, timeout: float = 0.25) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(timeout)
        try:
            sock.connect((host, port))
            return True
        except OSError:
            return False


def fetch_json_no_proxy(url: str, timeout: float = 3.0):
    with NO_PROXY_OPENER.open(url, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def resolve_base_url() -> str:
    candidates = [
        os.environ.get("DHANIS_BASE_URL", "").strip(),
        "http://localhost/dhanis-pro/",
        "http://127.0.0.1:4173/",
    ]
    for url in candidates:
        if not url:
            continue
        norm = url if url.endswith("/") else url + "/"
        try:
            with NO_PROXY_OPENER.open(norm, timeout=2.0) as resp:
                if 200 <= resp.status < 400:
                    return norm
        except (urllib.error.URLError, TimeoutError, ValueError):
            continue
    return "http://localhost/dhanis-pro/"


def parse_tokens_css() -> dict[str, dict[str, str]]:
    tokens_file = PROJECT_ROOT / "styles" / "tokens.css"
    raw = tokens_file.read_text(encoding="utf-8")

    def extract_block(pattern: str) -> dict[str, str]:
        m = re.search(pattern, raw, flags=re.DOTALL)
        if not m:
            return {}
        body = m.group(1)
        out: dict[str, str] = {}
        for var_match in re.finditer(r"--color-([a-z0-9-]+)\s*:\s*(#[0-9A-Fa-f]{6})", body):
            out[var_match.group(1)] = var_match.group(2).upper()
        return out

    light = extract_block(r":root\s*\{(.*?)\n\}")
    dark = extract_block(r'\[data-theme="dark"\]\s*\{(.*?)\n\}')
    return {"light": light, "dark": dark}


def parse_site_metadata() -> dict[str, str]:
    index_raw = (PROJECT_ROOT / "index.html").read_text(encoding="utf-8")
    ver_match = re.search(r"components\.css\?v=([A-Za-z0-9_-]+)", index_raw)
    version = ver_match.group(1) if ver_match else dt.datetime.now().strftime("%Y%m%d%H%M")

    data_raw = (PROJECT_ROOT / "js" / "data.js").read_text(encoding="utf-8")
    score_match = re.search(r"score:\s*([0-9.]+)", data_raw)
    count_match = re.search(r"totalCount:\s*([0-9]+)", data_raw)
    rating_str = f"{score_match.group(1)}/5 ({count_match.group(1)} ulasan)" if score_match and count_match else "4.8/5 (12 ulasan)"
    return {"version": version, "rating": rating_str}


class CdpClient:
    """Minimal RFC-6455 WebSocket client for Chrome DevTools Protocol (pure stdlib)."""

    def __init__(self, ws_url: str, timeout: float = 35.0) -> None:
        parsed = urllib.parse.urlparse(ws_url)
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or (443 if parsed.scheme == "wss" else 80)
        path = parsed.path or "/"
        if parsed.query:
            path += f"?{parsed.query}"

        self.sock = socket.create_connection((host, port), timeout=timeout)
        self.sock.settimeout(timeout)
        self.buf = bytearray()
        self.next_id = 1

        sec_key = base64.b64encode(os.urandom(16)).decode("ascii")
        handshake = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {sec_key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(handshake.encode("ascii"))

        raw_hdr = bytearray()
        while b"\r\n\r\n" not in raw_hdr:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise ConnectionError("Handshake WebSocket CDP terputus.")
            raw_hdr.extend(chunk)

        sep_idx = raw_hdr.index(b"\r\n\r\n")
        header_text = raw_hdr[:sep_idx].decode("latin1")
        leftover = raw_hdr[sep_idx + 4 :]
        if leftover:
            self.buf.extend(leftover)

        status_line = header_text.splitlines()[0] if header_text else ""
        if "101" not in status_line:
            raise ConnectionError(f"Handshake WebSocket CDP gagal: {status_line}")

    def _recv_exact(self, n: int) -> bytes:
        while len(self.buf) < n:
            chunk = self.sock.recv(max(4096, n - len(self.buf)))
            if not chunk:
                raise ConnectionError("Koneksi WebSocket CDP ditutup saat membaca data.")
            self.buf.extend(chunk)
        out = bytes(self.buf[:n])
        del self.buf[:n]
        return out

    def _send_frame(self, opcode: int, payload: bytes) -> None:
        header = bytearray([0x80 | (opcode & 0x0F)])
        length = len(payload)
        mask_key = os.urandom(4)
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", length))
        header.extend(mask_key)
        masked = bytes(b ^ mask_key[i & 3] for i, b in enumerate(payload))
        self.sock.sendall(bytes(header) + masked)

    def _recv_message(self) -> str:
        fragments: list[bytes] = []
        while True:
            b1, b2 = self._recv_exact(2)
            fin = (b1 & 0x80) != 0
            opcode = b1 & 0x0F
            masked = (b2 & 0x80) != 0
            length = b2 & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._recv_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._recv_exact(8))[0]
            mask_key = self._recv_exact(4) if masked else b""
            payload = self._recv_exact(length)
            if masked:
                payload = bytes(b ^ mask_key[i & 3] for i, b in enumerate(payload))

            if opcode == 0x8:
                raise ConnectionError("WebSocket CDP ditutup oleh browser.")
            if opcode == 0x9:
                self._send_frame(0xA, payload)
                continue
            if opcode == 0xA:
                continue

            if opcode in (0x1, 0x2, 0x0):
                fragments.append(payload)
                if fin:
                    return b"".join(fragments).decode("utf-8", errors="replace")

    def call(self, method: str, params: dict | None = None, timeout: float = 35.0) -> dict:
        self.sock.settimeout(timeout)
        cid = self.next_id
        self.next_id += 1
        req = json.dumps({"id": cid, "method": method, "params": params or {}}, separators=(",", ":"))
        self._send_frame(0x1, req.encode("utf-8"))

        deadline = time.monotonic() + timeout
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError(f"Timeout menunggu respons CDP untuk {method}")
            self.sock.settimeout(remaining)
            msg = json.loads(self._recv_message())
            if msg.get("id") != cid:
                continue
            if "error" in msg:
                raise RuntimeError(f"CDP error pada {method}: {msg['error']}")
            return msg.get("result", {})

    def close(self) -> None:
        try:
            self._send_frame(0x8, b"")
        except Exception:
            pass
        try:
            self.sock.close()
        except Exception:
            pass


def resolve_local_image_asset(img_meta: dict) -> tuple[str, str] | None:
    ASSET_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    mode = str(img_meta.get("mode") or "fill")
    data_url = img_meta.get("dataUrl")
    if isinstance(data_url, str) and data_url.startswith("data:image/png;base64,"):
        b64 = data_url.split(",", 1)[1]
        raw = base64.b64decode(b64)
        digest = hashlib.sha1(raw).hexdigest()[:16]
        cache_path = ASSET_CACHE_DIR / f"vec_{digest}.png"
        if not cache_path.exists():
            cache_path.write_bytes(raw)
        return str(cache_path), mode

    src = str(img_meta.get("src") or "").strip()
    if not src:
        return None
    if src.startswith("data:"):
        return None

    parsed = urllib.parse.urlparse(src)
    path_str = urllib.parse.unquote(parsed.path or src)
    idx = path_str.find("/assets/")
    if idx >= 0:
        rel = path_str[idx + 1 :]
    else:
        rel = path_str.lstrip("./").lstrip("/")
        if rel.startswith("dhanis-pro/"):
            rel = rel[len("dhanis-pro/") :]

    local_path = (PROJECT_ROOT / rel).resolve()
    if local_path.exists() and local_path.is_file() and local_path.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"):
        return str(local_path), mode
    return None


def extract_all_live_dom_trees(base_url: str, version: str) -> dict[str, list[dict]]:
    chrome_exe = resolve_browser_exe()
    ASSET_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    profile_dir = tempfile.mkdtemp(prefix="dhanis_dom_")
    no_window = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    proc = None
    cdp = None

    try:
        proc = subprocess.Popen(
            [
                chrome_exe,
                "--headless=new",
                "--disable-gpu",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-extensions",
                "--disable-background-networking",
                "--hide-scrollbars",
                "--remote-debugging-port=0",
                "--remote-allow-origins=*",
                f"--user-data-dir={profile_dir}",
                "about:blank",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=no_window,
        )

        port_file = Path(profile_dir) / "DevToolsActivePort"
        port = None
        for _ in range(80):
            if port_file.exists():
                try:
                    lines = port_file.read_text(encoding="utf-8", errors="ignore").strip().splitlines()
                    if lines and lines[0].isdigit():
                        port = int(lines[0])
                        break
                except OSError:
                    pass
            time.sleep(0.1)
        if not port:
            raise RuntimeError("Gagal membaca DevToolsActivePort dari Chrome headless.")

        ws_url = None
        for _ in range(30):
            try:
                targets = fetch_json_no_proxy(f"http://127.0.0.1:{port}/json/list", timeout=2.0)
                for target in targets:
                    if target.get("type") == "page" and target.get("webSocketDebuggerUrl"):
                        ws_url = target["webSocketDebuggerUrl"]
                        break
                if ws_url:
                    break
            except Exception:
                pass
            time.sleep(0.1)
        if not ws_url:
            raise RuntimeError("Target page WebSocket CDP tidak ditemukan.")

        cdp = CdpClient(ws_url, timeout=45.0)
        cdp.call("Page.enable")
        cdp.call("Runtime.enable")
        cdp.call("DOM.enable")

        cdp.call("Page.navigate", {"url": base_url})
        cdp.call(
            "Runtime.evaluate",
            {
                "expression": (
                    "new Promise((resolve) => {"
                    "  const start = Date.now();"
                    "  const tick = () => {"
                    "    if (document.readyState === 'complete' || Date.now() - start > 6000) return resolve(true);"
                    "    setTimeout(tick, 60);"
                    "  }; tick();"
                    "})"
                ),
                "awaitPromise": True,
                "returnByValue": True,
            },
        )

        stamp_base = int(time.time() * 1000)
        results_by_page: dict[str, list[dict]] = {}
        screen_seq = 0

        for page_spec in LIVE_PAGE_SPECS:
            page_name = str(page_spec["name"])
            default_bg = "#121110" if "Dark" in page_name else "#F6F5F1"
            x_cursor = 0
            y_start = int(page_spec["y_start"])
            x_gap = int(page_spec["x_gap"])
            page_results: list[dict] = []

            for screen in page_spec["screens"]:
                screen_seq += 1
                w = int(screen["width"])
                base_h = int(screen["base_height"])
                is_mobile = bool(screen["mobile"])
                theme = str(screen["theme"])
                click_sel = str(screen.get("click_selector") or "")
                target_url = f"{base_url}?v={version}_{stamp_base}&seq={screen_seq}&nopreloader=1{screen['hash']}"
                settle_ms = 750 if screen["hash"] == "#home" else 280

                cdp.call(
                    "Emulation.setDeviceMetricsOverride",
                    {
                        "width": w,
                        "height": base_h,
                        "deviceScaleFactor": 1,
                        "mobile": is_mobile,
                        "screenWidth": w,
                        "screenHeight": base_h,
                    },
                )
                cdp.call(
                    "Runtime.evaluate",
                    {
                        "expression": (
                            f"localStorage.setItem('dhanis_pro_prefs_v1', JSON.stringify({{theme: '{theme}'}}));"
                            f"document.documentElement.setAttribute('data-theme', '{theme}');"
                            "window.__dhanisNavPending = true;"
                        ),
                        "returnByValue": True,
                    },
                )
                cdp.call("Page.navigate", {"url": target_url})

                click_js = json.dumps(click_sel)
                theme_js = json.dumps(theme)
                prep_expr = f"""
                (async () => {{
                  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
                  const waitUntil = async (fn, maxMs) => {{
                    const t0 = Date.now();
                    while (Date.now() - t0 < maxMs) {{
                      try {{ if (fn()) return true; }} catch (_) {{}}
                      await sleep(50);
                    }}
                    return false;
                  }};

                  await waitUntil(() => {{
                    const m = document.getElementById('main-content');
                    return window.__dhanisNavPending !== true && document.readyState === 'complete' && m && m.innerText.trim().length > 40;
                  }}, 8000);

                  document.documentElement.setAttribute('data-theme', {theme_js});

                  const clickSel = {click_js};
                  if (clickSel) {{
                    const found = await waitUntil(() => document.querySelector(clickSel), 3000);
                    if (found) {{
                      const btn = document.querySelector(clickSel);
                      if (btn) btn.click();
                      await waitUntil(() => window.location.hash === '#product-detail', 2500);
                      await sleep(350);
                    }}
                  }}

                  if (document.fonts && document.fonts.ready) {{
                    await Promise.race([document.fonts.ready, sleep(2500)]);
                  }}

                  const imgs = Array.from(document.querySelectorAll('img'));
                  for (const img of imgs) {{
                    img.loading = 'eager';
                    img.decoding = 'sync';
                    const rawSrc = img.getAttribute('src');
                    if (rawSrc && (!img.complete || img.naturalWidth === 0)) {{
                      img.setAttribute('src', rawSrc);
                    }}
                  }}

                  await Promise.race([
                    Promise.allSettled(
                      imgs.map(async (img) => {{
                        if (!img.complete || img.naturalWidth === 0) {{
                          await new Promise((res) => {{
                            const done = () => res();
                            img.addEventListener('load', done, {{ once: true }});
                            img.addEventListener('error', done, {{ once: true }});
                            setTimeout(done, 3000);
                          }});
                        }}
                        if (img.decode) {{
                          try {{ await img.decode(); }} catch (_) {{}}
                        }}
                      }})
                    ),
                    sleep(4000)
                  ]);

                  await sleep({settle_ms});
                  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

                  const fullH = Math.min(
                    24000,
                    Math.max({base_h}, Math.ceil(document.documentElement.scrollHeight || document.body.scrollHeight || {base_h}))
                  );

                  const hdr = document.querySelector('header.app-header');
                  if (hdr) hdr.style.position = 'relative';
                  const rnav = document.querySelector('.right-side-nav');
                  if (rnav) {{
                    rnav.style.position = 'absolute';
                    rnav.style.top = '420px';
                    rnav.style.transform = 'none';
                  }}
                  const bnav = document.getElementById('mobile-bottom-nav');
                  if (bnav && getComputedStyle(bnav).display !== 'none') {{
                    bnav.style.position = 'absolute';
                    bnav.style.top = Math.max(0, fullH - bnav.offsetHeight) + 'px';
                    bnav.style.bottom = 'auto';
                  }}
                  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                  return fullH;
                }})()
                """
                prep_res = cdp.call(
                    "Runtime.evaluate",
                    {"expression": prep_expr, "awaitPromise": True, "returnByValue": True},
                    timeout=30.0,
                )
                full_h = int((prep_res.get("result") or {}).get("value") or base_h)

                extract_call = f"({DOM_EXTRACTOR_JS})({w}, {json.dumps('#121110' if theme == 'dark' else '#F6F5F1')})"
                tree_res = cdp.call(
                    "Runtime.evaluate",
                    {"expression": extract_call, "awaitPromise": True, "returnByValue": True},
                    timeout=45.0,
                )
                tree = (tree_res.get("result") or {}).get("value")
                if not isinstance(tree, dict) or not tree.get("children"):
                    raise RuntimeError(f"Ekstraksi DOM menghasilkan pohon kosong untuk {target_url}")

                page_results.append(
                    {
                        "frame_name": screen["frame_name"],
                        "x": x_cursor,
                        "y": y_start,
                        "width": w,
                        "height": max(full_h, int(tree.get("height") or full_h)),
                        "background": str(tree.get("background") or default_bg),
                        "children": tree["children"],
                    }
                )
                x_cursor += x_gap

            results_by_page[page_name] = page_results

        return results_by_page
    finally:
        if cdp is not None:
            cdp.close()
        if proc is not None:
            try:
                proc.terminate()
                proc.wait(timeout=4)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
        shutil.rmtree(profile_dir, ignore_errors=True)


class FigCraftMcpSession:
    def __init__(self, cli_path: str, attach_live: bool) -> None:
        args = [cli_path, "mcp"]
        if attach_live:
            args.extend(["--attach", str(FIGCRAFT_PORT)])
        else:
            args.extend(
                [
                    "--automation-read-root",
                    str(WORKSPACE_PARENT),
                    "--automation-write-root",
                    str(FIGCRAFT_DIR),
                ]
            )
        self.proc = subprocess.Popen(
            args,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            bufsize=1,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        self.req_id = 1
        self.doc_id: object = None
        self._rpc(
            "initialize",
            {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": {"name": "dhanis-pro-editable-sync", "version": "3.0.0"},
            },
        )

    def _rpc(self, method: str, params: dict) -> dict:
        cid = self.req_id
        self.req_id += 1
        payload = json.dumps({"jsonrpc": "2.0", "id": cid, "method": method, "params": params}, separators=(",", ":"))
        assert self.proc.stdin is not None and self.proc.stdout is not None
        self.proc.stdin.write(payload + "\n")
        self.proc.stdin.flush()
        while True:
            line = self.proc.stdout.readline()
            if not line:
                err_txt = self.proc.stderr.read() if self.proc.stderr else ""
                raise ConnectionError(f"FigCraft MCP stream berakhir tak terduga: {err_txt.strip()}")
            try:
                msg = json.loads(line)
            except json.JSONDecodeError:
                continue
            if msg.get("id") != cid:
                continue
            if "error" in msg:
                raise RuntimeError(f"MCP error pada {method}: {msg['error']}")
            return msg.get("result", {})

    def call_tool(self, name: str, arguments: dict | None = None):
        args = dict(arguments or {})
        if self.doc_id is not None and "document" not in args:
            if name not in ("open_file", "list_commands", "inspect_ui", "pointer", "key", "type_text"):
                args["document"] = self.doc_id
        res = self._rpc("tools/call", {"name": name, "arguments": args})
        content = res.get("content", [])
        text = content[0].get("text", "") if content else ""
        if res.get("isError"):
            raise RuntimeError(f"Tool '{name}' gagal: {text}")
        if not text:
            return None
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            return text

    def run_cmd(self, command: str, params: dict | None = None):
        return self.call_tool("run_command", {"command": command, "params": params or {}})

    def run_batch(self, commands: list[dict], label: str = "Sync"):
        return self.call_tool("batch", {"commands": commands, "onError": "continue", "label": label})

    def open_or_attach_doc(self, doc_path: Path) -> None:
        docs = self.run_cmd("doc.list")
        target_name = doc_path.stem.lower()
        target_norm = os.path.normcase(str(doc_path.resolve()))
        if isinstance(docs, list):
            for d in docs:
                d_path = d.get("path") or ""
                d_name = (d.get("name") or "").lower()
                if (d_path and os.path.normcase(os.path.abspath(d_path)) == target_norm) or d_name == target_name:
                    self.doc_id = d["id"]
                    try:
                        self.run_cmd("doc.switch", {"id": self.doc_id})
                    except Exception:
                        pass
                    return
        opened = self.call_tool("open_file", {"path": str(doc_path)})
        if isinstance(opened, dict):
            doc_obj = opened.get("document")
            if isinstance(doc_obj, dict) and "id" in doc_obj:
                self.doc_id = doc_obj["id"]
                return
            if isinstance(doc_obj, (int, str)):
                self.doc_id = doc_obj
                return
            if "id" in opened:
                self.doc_id = opened["id"]
                return
        docs = self.run_cmd("doc.list")
        if isinstance(docs, list):
            for d in docs:
                d_path = d.get("path") or ""
                d_name = (d.get("name") or "").lower()
                if (d_path and os.path.normcase(os.path.abspath(d_path)) == target_norm) or d_name == target_name:
                    self.doc_id = d["id"]
                    return
            if docs:
                self.doc_id = docs[0]["id"]

    def close(self) -> None:
        try:
            if self.proc.stdin:
                self.proc.stdin.close()
            self.proc.wait(timeout=3)
        except Exception:
            self.proc.terminate()


def sync_variables(session: FigCraftMcpSession, tokens: dict[str, dict[str, str]]) -> int:
    raw = session.run_cmd("variable.list")
    collections = []
    variables = []
    if isinstance(raw, dict):
        collections = raw.get("collections") or []
        variables = raw.get("variables") or []
    elif isinstance(raw, list):
        variables = raw

    col_id = None
    col_modes: dict[str, object] = {}
    for c in collections:
        if c.get("name") == COLLECTION_NAME:
            col_id = c.get("id")
            for m in c.get("modes") or []:
                if isinstance(m, dict) and m.get("name"):
                    col_modes[m["name"]] = m.get("id", m["name"])
            break

    if col_id is None:
        res = session.run_cmd("variable.createCollection", {"name": COLLECTION_NAME, "modes": ["Light", "Dark"]})
        if isinstance(res, dict):
            col_id = res.get("id") or res.get("collection")
        raw = session.run_cmd("variable.list")
        if isinstance(raw, dict):
            for c in raw.get("collections") or []:
                if c.get("name") == COLLECTION_NAME:
                    col_id = c.get("id")
                    for m in c.get("modes") or []:
                        if isinstance(m, dict) and m.get("name"):
                            col_modes[m["name"]] = m.get("id", m["name"])
                    break

    existing_vars = {
        v.get("name"): v
        for v in variables
        if v.get("name") and (col_id is None or v.get("collection") == col_id or v.get("collectionId") == col_id)
    }

    synced_count = 0
    for key in TOKEN_KEYS:
        light_hex = tokens["light"].get(key)
        dark_hex = tokens["dark"].get(key) or light_hex
        if not light_hex:
            continue
        var_name = f"color/{key}"
        if var_name in existing_vars:
            vid = existing_vars[var_name]["id"]
            session.run_cmd("variable.set", {"variable": vid, "mode": col_modes.get("Light", "Light"), "value": light_hex})
            session.run_cmd("variable.set", {"variable": vid, "mode": col_modes.get("Dark", "Dark"), "value": dark_hex})
        else:
            session.run_cmd(
                "variable.create",
                {
                    "collection": col_id,
                    "name": var_name,
                    "type": "color",
                    "values": {"Light": light_hex, "Dark": dark_hex},
                    "description": f"Synced from styles/tokens.css (--color-{key})",
                },
            )
        synced_count += 1
    return synced_count


def sync_token_status_frame(
    session: FigCraftMcpSession,
    page_id: int,
    existing_frames: dict[str, dict],
    tokens: dict[str, dict[str, str]],
    meta: dict[str, str],
) -> None:
    stamp = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S WIB")
    status_line = f"Versi Build: ?v={meta['version']}   |   Rating: {meta['rating']}   |   Editable Layer Sync Terakhir: {stamp}"
    swatch_keys = [
        ("bg", "Studio Paper"),
        ("surface", "Surface"),
        ("primary", "Charcoal Ink"),
        ("accent", "Stage Crimson"),
        ("text-secondary", "Muted Stone"),
        ("success", "Verified Green"),
    ]

    if TOKEN_FRAME_NAME in existing_frames:
        frame = existing_frames[TOKEN_FRAME_NAME]
        detail = session.call_tool("get_node", {"id": frame["id"], "depth": 3})
        for child in (detail or {}).get("children") or []:
            cname = child.get("name", "")
            if cname == "sync-status-line":
                session.run_cmd("node.set", {"ids": [child["id"]], "characters": status_line})
            elif cname.startswith("swatch-light-"):
                key = cname.replace("swatch-light-", "")
                hex_col = tokens["light"].get(key)
                if hex_col:
                    session.run_cmd("node.set", {"ids": [child["id"]], "fill": hex_col})
            elif cname.startswith("swatch-dark-"):
                key = cname.replace("swatch-dark-", "")
                hex_col = tokens["dark"].get(key)
                if hex_col:
                    session.run_cmd("node.set", {"ids": [child["id"]], "fill": hex_col})
        return

    children = [
        {
            "type": "text",
            "name": "sync-heading",
            "x": 40,
            "y": 32,
            "width": 1240,
            "height": 38,
            "characters": "Dhanis Pro: Live Editable Layer System & Design Tokens",
            "props": {"fontFamily": "Inter", "fontWeight": 700, "fontSize": 28, "fill": "#171614"},
        },
        {
            "type": "text",
            "name": "sync-status-line",
            "x": 40,
            "y": 78,
            "width": 1340,
            "height": 26,
            "characters": status_line,
            "props": {"fontFamily": "Inter", "fontWeight": 500, "fontSize": 15, "fill": "#524F4A"},
        },
    ]

    x_cursor = 40
    for key, label in swatch_keys:
        l_hex = tokens["light"].get(key, "#FFFFFF")
        d_hex = tokens["dark"].get(key, l_hex)
        children.extend(
            [
                {
                    "type": "rectangle",
                    "name": f"swatch-light-{key}",
                    "x": x_cursor,
                    "y": 140,
                    "width": 196,
                    "height": 76,
                    "props": {"fill": l_hex, "stroke": "#D9D6CE", "strokeWeight": 1, "cornerRadius": 8},
                },
                {
                    "type": "rectangle",
                    "name": f"swatch-dark-{key}",
                    "x": x_cursor,
                    "y": 224,
                    "width": 196,
                    "height": 48,
                    "props": {"fill": d_hex, "stroke": "#32302C", "strokeWeight": 1, "cornerRadius": 6},
                },
                {
                    "type": "text",
                    "name": f"swatch-label-{key}",
                    "x": x_cursor,
                    "y": 284,
                    "width": 196,
                    "height": 48,
                    "characters": f"{label}\nLight {l_hex} | Dark {d_hex}",
                    "props": {"fontFamily": "Inter", "fontWeight": 600, "fontSize": 12, "fill": "#171614"},
                },
            ]
        )
        x_cursor += 224

    session.run_cmd(
        "node.create",
        {
            "type": "frame",
            "parent": page_id,
            "name": TOKEN_FRAME_NAME,
            "x": 0,
            "y": 0,
            "width": 1440,
            "height": 380,
            "select": False,
            "props": {"fill": "#FFFFFF", "stroke": "#D9D6CE", "strokeWeight": 1, "cornerRadius": 12},
            "children": children,
        },
    )


def clean_spec_tree(raw_node: dict) -> tuple[dict, dict | None]:
    """Strip internal `_img` metadata and return clean FigCraft `node.create` spec + image binding tree."""
    cleaned = {}
    for k, v in raw_node.items():
        if k == "_img" or k == "children":
            continue
        cleaned[k] = v

    img_meta = raw_node.get("_img")
    resolved_img = resolve_local_image_asset(img_meta) if isinstance(img_meta, dict) else None

    child_bindings = []
    if "children" in raw_node and isinstance(raw_node["children"], list):
        clean_children = []
        for ch in raw_node["children"]:
            c_clean, c_bind = clean_spec_tree(ch)
            clean_children.append(c_clean)
            child_bindings.append(c_bind)
        cleaned["children"] = clean_children

    binding = {"img": resolved_img, "children": child_bindings}
    return cleaned, binding


def count_nodes(node: dict) -> int:
    total = 1
    for ch in node.get("children") or []:
        total += count_nodes(ch)
    return total


def collect_image_targets(created_tree: dict, binding_tree: dict, out_list: list[tuple[int, str, str]]) -> None:
    if not isinstance(created_tree, dict) or not isinstance(binding_tree, dict):
        return
    nid = created_tree.get("id")
    img_info = binding_tree.get("img")
    if nid is not None and img_info is not None:
        img_path, mode = img_info
        out_list.append((int(nid), img_path, mode))

    c_nodes = created_tree.get("children") or []
    b_nodes = binding_tree.get("children") or []
    for c_node, b_node in zip(c_nodes, b_nodes):
        collect_image_targets(c_node, b_node, out_list)


def sync_editable_screen_frame(
    session: FigCraftMcpSession,
    page_id: int,
    old_frames: list[dict],
    screen_data: dict,
) -> int:
    fname = str(screen_data["frame_name"])
    w = int(screen_data["width"])
    h = int(screen_data["height"])
    x = int(screen_data["x"])
    y = int(screen_data["y"])
    bg = str(screen_data["background"])

    clean_top_children = []
    top_bindings = []
    total_nodes = 1
    for ch in screen_data["children"]:
        c_clean, c_bind = clean_spec_tree(ch)
        clean_top_children.append(c_clean)
        top_bindings.append(c_bind)
        total_nodes += count_nodes(c_clean)

    image_placements: list[tuple[int, str, str]] = []

    def create_node_chunked(parent_id: int, spec_node: dict, bind_node: dict) -> dict:
        if count_nodes(spec_node) <= 250 or not spec_node.get("children"):
            payload = dict(spec_node)
            payload["parent"] = parent_id
            payload["select"] = False
            created_sub = session.run_cmd("node.create", payload)
            collect_image_targets(created_sub, bind_node, image_placements)
            return created_sub

        shell_payload = {k: v for k, v in spec_node.items() if k != "children"}
        shell_payload["parent"] = parent_id
        shell_payload["select"] = False
        shell_created = session.run_cmd("node.create", shell_payload)
        shell_id = int(shell_created["id"])
        for sc, sb in zip(spec_node.get("children") or [], bind_node.get("children") or []):
            create_node_chunked(shell_id, sc, sb)
        return shell_created

    if total_nodes <= 250:
        created = session.run_cmd(
            "node.create",
            {
                "type": "frame",
                "parent": page_id,
                "name": fname,
                "x": x,
                "y": y,
                "width": w,
                "height": h,
                "select": False,
                "props": {"fill": bg, "stroke": "#D9D6CE", "strokeWeight": 1, "clip": True},
                "children": clean_top_children,
            },
        )
        new_frame_id = int(created["id"])
        for c_node, b_node in zip(created.get("children") or [], top_bindings):
            collect_image_targets(c_node, b_node, image_placements)
    else:
        root_created = session.run_cmd(
            "node.create",
            {
                "type": "frame",
                "parent": page_id,
                "name": fname,
                "x": x,
                "y": y,
                "width": w,
                "height": h,
                "select": False,
                "props": {"fill": bg, "stroke": "#D9D6CE", "strokeWeight": 1, "clip": True},
            },
        )
        new_frame_id = int(root_created["id"])
        for c_clean, b_node in zip(clean_top_children, top_bindings):
            create_node_chunked(new_frame_id, c_clean, b_node)

    for idx in range(0, len(image_placements), 40):
        chunk = image_placements[idx : idx + 40]
        cmds = [
            {"command": "image.place", "params": {"path": p, "target": nid, "mode": mode}}
            for nid, p, mode in chunk
        ]
        session.run_batch(cmds, label=f"Place images {fname}")

    old_ids = [int(f["id"]) for f in old_frames if f.get("id") is not None and int(f["id"]) != new_frame_id]
    if old_ids:
        session.run_cmd("edit.delete", {"ids": old_ids})

    return total_nodes


def ensure_pages_and_sync(
    session: FigCraftMcpSession,
    dom_by_page: dict[str, list[dict]],
    tokens: dict[str, dict[str, str]],
    meta: dict[str, str],
) -> tuple[int, int, int]:
    pages = session.run_cmd("page.list") or []
    prev_active_id = None
    by_name: dict[str, int] = {}

    for p in pages:
        if isinstance(p, dict) and p.get("name") and "id" in p:
            pid = int(p["id"])
            by_name[p["name"]] = pid
            if p.get("active"):
                prev_active_id = pid

    primary_live_name = str(LIVE_PAGE_SPECS[0]["name"])
    if LEGACY_LIVE_PAGE_NAME in by_name and primary_live_name not in by_name:
        legacy_id = by_name.pop(LEGACY_LIVE_PAGE_NAME)
        session.run_cmd("page.rename", {"id": legacy_id, "name": primary_live_name})
        by_name[primary_live_name] = legacy_id

    if ARCHIVE_PAGE_OLD_NAME in by_name and ARCHIVE_PAGE_NAME not in by_name:
        arc_id = by_name.pop(ARCHIVE_PAGE_OLD_NAME)
        session.run_cmd("page.rename", {"id": arc_id, "name": ARCHIVE_PAGE_NAME})
        by_name[ARCHIVE_PAGE_NAME] = arc_id

    live_page_ids: dict[str, int] = {}
    for idx, spec in enumerate(LIVE_PAGE_SPECS):
        pname = str(spec["name"])
        if pname in by_name:
            pid = by_name[pname]
        else:
            created = session.run_cmd("page.add", {"name": pname})
            if isinstance(created, dict) and "id" in created:
                pid = int(created["id"])
            else:
                refreshed = session.run_cmd("page.list") or []
                found = next((int(p["id"]) for p in refreshed if p.get("name") == pname), None)
                if found is None:
                    raise RuntimeError(f"Gagal membuat halaman FigCraft: {pname}")
                pid = found
            by_name[pname] = pid

        session.run_cmd("page.move", {"id": pid, "index": idx})
        session.run_cmd("page.setBackground", {"id": pid, "color": str(spec["background"])})
        if spec["is_opening"]:
            session.run_cmd("page.setOpening", {"id": pid})
        live_page_ids[pname] = pid

    if ARCHIVE_PAGE_NAME in by_name:
        session.run_cmd("page.move", {"id": by_name[ARCHIVE_PAGE_NAME], "index": len(LIVE_PAGE_SPECS)})

    total_screens = 0
    total_layers = 0
    for spec in LIVE_PAGE_SPECS:
        pname = str(spec["name"])
        pid = live_page_ids[pname]
        session.run_cmd("page.select", {"id": pid})

        page_tree = session.call_tool("get_node", {"id": pid, "depth": 1, "outline": True}) or {}
        by_frame_name: dict[str, list[dict]] = {}
        stale_ids: list[int] = []
        valid_names = {str(s["frame_name"]) for s in spec["screens"]}
        if spec["has_status_frame"]:
            valid_names.add(TOKEN_FRAME_NAME)

        for child in page_tree.get("children") or []:
            if not isinstance(child, dict):
                continue
            cname = str(child.get("name") or "")
            cid = child.get("id")
            if cname in valid_names:
                by_frame_name.setdefault(cname, []).append(child)
            elif cid is not None:
                stale_ids.append(int(cid))

        if stale_ids:
            session.run_cmd("edit.delete", {"ids": stale_ids})

        if spec["has_status_frame"]:
            status_existing = {TOKEN_FRAME_NAME: by_frame_name[TOKEN_FRAME_NAME][0]} if TOKEN_FRAME_NAME in by_frame_name else {}
            sync_token_status_frame(session, pid, status_existing, tokens, meta)
            if len(by_frame_name.get(TOKEN_FRAME_NAME, [])) > 1:
                dup_ids = [int(x["id"]) for x in by_frame_name[TOKEN_FRAME_NAME][1:]]
                session.run_cmd("edit.delete", {"ids": dup_ids})

        for screen_data in dom_by_page[pname]:
            fname = str(screen_data["frame_name"])
            node_cnt = sync_editable_screen_frame(session, pid, by_frame_name.get(fname, []), screen_data)
            total_layers += node_cnt
            total_screens += 1

    if prev_active_id in set(live_page_ids.values()):
        session.run_cmd("page.select", {"id": prev_active_id})
    else:
        session.run_cmd("page.select", {"id": live_page_ids[primary_live_name]})
        try:
            session.run_cmd("view.zoomFit", {})
        except Exception:
            pass

    return len(LIVE_PAGE_SPECS), total_screens, total_layers


def run_sync(trigger_reason: str) -> None:
    if not DOC_PATH.exists():
        raise FileNotFoundError(f"File FigCraft tidak ditemukan: {DOC_PATH}")

    cli_path = resolve_figcraft_cli()
    base_url = resolve_base_url()
    tokens = parse_tokens_css()
    meta = parse_site_metadata()

    log_msg(f"Mulai sinkronisasi editable layers ({trigger_reason}) | URL: {base_url} | Build: ?v={meta['version']}")
    dom_by_page = extract_all_live_dom_trees(base_url, meta["version"])

    attach_live = is_port_open(FIGCRAFT_HOST, FIGCRAFT_PORT)
    mode_label = f"live Desktop 127.0.0.1:{FIGCRAFT_PORT}" if attach_live else "headless CLI"
    session = FigCraftMcpSession(cli_path, attach_live=attach_live)
    try:
        session.open_or_attach_doc(DOC_PATH)
        var_count = sync_variables(session, tokens)
        page_count, screen_count, layer_count = ensure_pages_and_sync(session, dom_by_page, tokens, meta)
        session.call_tool("save_file", {"path": str(DOC_PATH)})
        log_msg(
            f"SYNC_OK ({mode_label}) | {var_count} tokens, {page_count} halaman live, "
            f"{screen_count} layar, {layer_count} layer editable disimpan ke {DOC_PATH.name}"
        )
    finally:
        session.close()


def collect_watched_mtimes() -> dict[str, float]:
    watched: dict[str, float] = {}
    targets = [
        PROJECT_ROOT / "index.html",
        PROJECT_ROOT / "DESIGN.md",
        PROJECT_ROOT / "PRODUCT.md",
    ]
    for f in targets:
        if f.exists():
            watched[str(f)] = f.stat().st_mtime

    watch_rules = [
        ("styles", {".css"}),
        ("js", {".js"}),
        ("assets", {".png", ".jpg", ".jpeg", ".webp", ".svg"}),
    ]
    for sub, exts in watch_rules:
        base = PROJECT_ROOT / sub
        if base.exists():
            for p in base.rglob("*"):
                if p.is_file() and p.suffix.lower() in exts:
                    watched[str(p)] = p.stat().st_mtime
    return watched


def watch_loop() -> None:
    log_msg(f"Watcher realtime editable-layers aktif memantau {PROJECT_ROOT} (interval 0.5s, debounce 1.0s)...")
    try:
        run_sync("initial-watch-sync")
    except Exception as exc:
        log_msg(f"SYNC_ERROR (initial): {exc}")

    prev = collect_watched_mtimes()
    pending_changes: set[str] = set()
    last_change_ts = 0.0

    while True:
        time.sleep(0.5)
        curr = collect_watched_mtimes()
        changed = [
            os.path.relpath(k, PROJECT_ROOT)
            for k, m in curr.items()
            if prev.get(k) != m
        ] + [
            os.path.relpath(k, PROJECT_ROOT)
            for k in prev
            if k not in curr
        ]
        prev = curr
        now = time.monotonic()

        if changed:
            pending_changes.update(changed)
            last_change_ts = now
            continue

        if pending_changes and (now - last_change_ts) >= 1.0:
            summary = ", ".join(sorted(pending_changes)[:4])
            if len(pending_changes) > 4:
                summary += f" (+{len(pending_changes) - 4} lainnya)"
            pending_changes.clear()
            try:
                run_sync(f"file-updated: {summary}")
            except Exception as exc:
                log_msg(f"SYNC_ERROR ({summary}): {exc}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Realtime FigCraft Editable Layer Auto-Sync untuk Dhanis Pro")
    parser.add_argument("--once", action="store_true", help="Jalankan satu kali sinkronisasi lalu keluar")
    parser.add_argument("--watch", action="store_true", help="Jalankan sinkronisasi otomatis secara realtime")
    args = parser.parse_args()

    if args.watch or not args.once:
        watch_loop()
        return 0

    run_sync("manual-once")
    return 0


if __name__ == "__main__":
    sys.exit(main())
