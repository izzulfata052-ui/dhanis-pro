---
name: Dhanis Pro
description: Sistem desain "Warm Studio Paper & Stage Crimson" (100% self-hosted fonts, WCAG AA/AAA terkalibrasi suhu warna) untuk platform penyewaan perlengkapan event Dhanis Production Yogyakarta.
colors:
  studio-ground: "#F6F5F1"
  studio-white: "#FFFFFF"
  warm-stone: "#ECEAE4"
  anchor-carbon: "#161514"
  night-carbon: "#121110"
  console-carbon: "#181715"
  elevated-carbon: "#22201D"
  obsidian-ink: "#171614"
  stage-crimson: "#A31F24"
  stage-crimson-deep: "#86161B"
  crimson-tint-light: "#FBF0F0"
  stage-crimson-dark-fill: "#B82329"
  stage-crimson-dark-hover: "#D03037"
  dark-ink-highlight: "#FFFFFF"
  dark-ink-hover: "#D6D3CD"
  crimson-tint-dark: "#381719"
  muted-stone: "#524F4A"
  ivory-ink: "#F4F3EF"
  warm-pewter: "#B9B5AE"
  hairline-light: "#D9D6CE"
  border-strong-light: "#66635D"
  hairline-dark: "#32302C"
  border-strong-dark: "#8F8A82"
  status-success-light: "#146C36"
  status-success-bg-light: "#ECFDF3"
  status-warning-light: "#8A4505"
  status-warning-bg-light: "#FFF8EB"
  status-error-light: "#B42318"
  status-error-bg-light: "#FEF3F2"
  status-info-light: "#1D3557"
  status-info-bg-light: "#EDF2F8"
  status-success-dark: "#4ADE80"
  status-success-bg-dark: "#11281B"
  status-warning-dark: "#FBBF24"
  status-warning-bg-dark: "#2B2009"
  status-error-dark: "#F87171"
  status-error-bg-dark: "#2E1517"
  status-info-dark: "#93C5FD"
  status-info-bg-dark: "#1A2742"
typography:
  display:
    fontFamily: "Familjen Grotesk, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "clamp(2.05rem, 3.9vw, 3.4rem)"
    fontWeight: 700
    lineHeight: 1.07
    letterSpacing: "-0.028em"
  headline:
    fontFamily: "Familjen Grotesk, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "clamp(1.55rem, 2.6vw, 2.2rem)"
    fontWeight: 700
    lineHeight: 1.14
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Familjen Grotesk, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "clamp(1.28rem, 1.9vw, 1.65rem)"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Source Sans 3, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "0.95rem"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
  label:
    fontFamily: "ui-monospace, SFMono-Regular, Cascadia Mono, Consolas, monospace"
    fontSize: "0.78rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "0.02em"
rounded:
  sm: "3px"
  md: "5px"
  lg: "8px"
  xl: "10px"
spacing:
  space-1: "4px"
  space-2: "8px"
  space-3: "12px"
  space-4: "16px"
  space-5: "20px"
  space-6: "24px"
  space-8: "32px"
  space-10: "40px"
  space-12: "48px"
  space-16: "64px"
components:
  button-primary:
    backgroundColor: "{colors.obsidian-ink}"
    textColor: "#FFFFFF"
    rounded: "{rounded.md}"
    padding: "10px 18px"
  button-secondary:
    backgroundColor: "{colors.studio-white}"
    textColor: "{colors.obsidian-ink}"
    rounded: "{rounded.md}"
    padding: "10px 18px"
  card-surface:
    backgroundColor: "{colors.studio-white}"
    textColor: "{colors.obsidian-ink}"
    rounded: "{rounded.lg}"
    padding: "20px"
  input-field:
    backgroundColor: "{colors.studio-white}"
    textColor: "{colors.obsidian-ink}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
  chip-selected:
    backgroundColor: "{colors.stage-crimson}"
    textColor: "#FFFFFF"
    rounded: "{rounded.md}"
    padding: "8px 14px"
---

# Design System: Dhanis Pro

## Overview

**Creative North Star: "Warm Studio Paper & Stage Crimson"**

Dhanis Pro rejects every recognizable AI-slop stereotype (dark neon-cyan cards, Bootstrap/Tailwind blue saturation across every button, eyebrow pill badges above headings, boxed filter toolbars, dashed wireframe empty states, monospace sentences, washed-out dark pastel pills, and broken external font calls). It runs on 100% self-hosted `.woff2` typography (`Familjen Grotesk` + `Source Sans 3`), temperature-unified warm limestone surfaces (`#F6F5F1`, `#FFFFFF`, `#ECEAE4` in light; `#121110`, `#181715`, `#22201D` in dark), Charcoal Obsidian primary CTAs (`#171614`), solid **Stage Crimson** active fills (`#A31F24` light / `#B82329` dark with crisp `#FFFFFF` ink), and high-contrast pure white (`#FFFFFF`) text/links across dark surfaces and footer (`#161514`).

## Verified Contrast & Self-Hosted Typography

- **Display:** `Familjen Grotesk` (`600`, `700` self-hosted `.woff2`)
- **UI & Tabular Pricing:** `Source Sans 3` (`400`, `600`, `700` self-hosted `.woff2`, `font-variant-numeric: tabular-nums`)
- **Strict Restraint:** Primary buttons stay crisp matte Charcoal Ink (`18.08:1` light, `16.99:1` dark); Stage Crimson (`7.56:1` white-on-crimson light, `6.34:1` white-on-crimson dark fill) marks active controls while crisp `#FFFFFF` (`18.38:1` dark surface, `18.37:1` footer `#161514`) handles dark-mode inline highlights and footer links cleanly. Zero broken `--color-obsidian` variables, zero wireframe dashed borders on empty states, and zero external Google Fonts blocking.
