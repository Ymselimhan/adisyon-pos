import React, { useState, useEffect, useRef } from 'react';
import { useSettings } from '../contexts/SettingsContext';
import { useLanguage } from '../contexts/LanguageContext';
import LanguageSelector from '../components/LanguageSelector';

const css = `
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Outfit:wght@600;700;800&display=swap');

.gm-wrap {
  --bg: #0e0f12;
  --bg-elevated: #17191f;
  --bg-card: rgba(255, 255, 255, 0.035);
  --bg-card-hover: rgba(229, 169, 60, 0.06);
  --text: #f5f5f4;
  --text-muted: #a1a1aa;
  --accent: #e5a93c;
  --accent-strong: #f3c15a;
  --accent-ink: #12100b;
  --border: rgba(255, 255, 255, 0.08);
  --border-accent: rgba(229, 169, 60, 0.35);
  --shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
  --font-main: 'Inter', system-ui, -apple-system, sans-serif;
  --font-title: 'Outfit', system-ui, -apple-system, sans-serif;
  --header-height: 72px;

  font-family: var(--font-main);
  background: var(--bg);
  color: var(--text);
  min-height: 100vh;
  min-height: 100dvh;
  position: relative;
  overflow-x: clip;
  -webkit-font-smoothing: antialiased;
  -webkit-tap-highlight-color: transparent;
}
.gm-wrap a,
.gm-wrap button,
.gm-wrap article {
  -webkit-tap-highlight-color: transparent;
}
.gm-wrap :focus:not(:focus-visible) {
  outline: none;
}
.gm-wrap :focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.gm-wrap.light-theme {
  --bg: #faf7f2;
  --bg-elevated: #ffffff;
  --bg-card: #ffffff;
  --bg-card-hover: #fffbf2;
  --text: #1c1917;
  --text-muted: #6b655e;
  --accent: #b87414;
  --accent-strong: #9a5d0a;
  --accent-ink: #ffffff;
  --border: rgba(28, 25, 23, 0.09);
  --border-accent: rgba(184, 116, 20, 0.38);
  --shadow: 0 8px 24px rgba(28, 25, 23, 0.07);
}

/* Header */
.gm-header {
  position: sticky;
  top: 0;
  z-index: 1000;
  background: color-mix(in srgb, var(--bg) 84%, transparent);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  border-bottom: 1px solid var(--border);
  transition: box-shadow 0.25s ease, border-color 0.25s ease;
}
.gm-header.scrolled {
  border-bottom-color: var(--border-accent);
  box-shadow: var(--shadow);
}
.gm-header-inner {
  max-width: 1320px;
  margin: 0 auto;
  padding: 0.75rem 1.25rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}
.gm-logo {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-width: 0;
}
.gm-logo-img {
  height: 44px;
  width: 44px;
  object-fit: contain;
  border-radius: 12px;
  border: 1px solid var(--border-accent);
  background: var(--bg-elevated);
  flex-shrink: 0;
}
.gm-logo-name {
  font-family: var(--font-title);
  font-size: 1.25rem;
  font-weight: 800;
  letter-spacing: 0.02em;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gm-theme-btn {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  color: var(--accent);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 1.15rem;
  flex-shrink: 0;
  transition: border-color 0.2s, transform 0.2s;
}
.gm-theme-btn:hover {
  border-color: var(--border-accent);
  transform: translateY(-1px);
}

/* Compact Hero + Quick Contact + Search */
.gm-hero {
  max-width: 1320px;
  margin: 0 auto;
  padding: 1.75rem 1.25rem 0.75rem;
}
.gm-hero-top {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 0.65rem;
  margin-bottom: 1.25rem;
}
.gm-hero-title {
  font-family: var(--font-title);
  font-size: clamp(1.75rem, 4.5vw, 3rem);
  font-weight: 800;
  line-height: 1.12;
  letter-spacing: -0.02em;
  margin: 0;
  color: var(--text);
}
.gm-hero-title span {
  color: var(--accent);
}
.gm-hero-sub {
  margin: 0;
  color: var(--text-muted);
  font-size: 0.98rem;
  max-width: 560px;
}

/* Contact Action Strip */
.gm-contact-strip {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 0.55rem;
  margin-top: 0.35rem;
}
.gm-action-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.55rem 0.95rem;
  border-radius: 999px;
  font-size: 0.86rem;
  font-weight: 600;
  text-decoration: none;
  color: var(--text);
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  transition: border-color 0.2s, transform 0.2s, background 0.2s;
}
.gm-action-pill:hover {
  border-color: var(--border-accent);
  transform: translateY(-1px);
}
.gm-action-pill.is-maps {
  background: color-mix(in srgb, #e5484d 14%, var(--bg-elevated));
  border-color: color-mix(in srgb, #e5484d 38%, transparent);
}

/* Search */
.gm-search-wrap {
  max-width: 540px;
  margin: 0 auto 1.5rem;
}
.gm-search-box {
  display: flex;
  align-items: center;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 0 1rem;
  transition: border-color 0.2s, box-shadow 0.2s;
}
.gm-search-box:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 18%, transparent);
}
.gm-search-icon {
  color: var(--text-muted);
  margin-right: 0.65rem;
  font-size: 1rem;
}
.gm-search-input {
  background: transparent;
  border: none;
  color: var(--text);
  padding: 0.85rem 0;
  width: 100%;
  font-size: 0.98rem;
  outline: none;
  font-family: var(--font-main);
}
.gm-search-input::placeholder {
  color: var(--text-muted);
}
.gm-search-clear {
  background: none;
  border: none;
  color: var(--text-muted);
  cursor: pointer;
  font-size: 1rem;
  padding: 0.35rem;
}

/* Featured Strip */
.gm-featured-wrap {
  margin-bottom: 1.5rem;
}
.gm-featured-hdr {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 0.85rem;
}
.gm-section-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-family: var(--font-title);
  font-size: 1.15rem;
  font-weight: 700;
  margin: 0;
  color: var(--text);
}
.gm-featured-nav {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}
.gm-featured-nav-btn {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  color: var(--text);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: 1rem;
  line-height: 1;
  transition: border-color 0.2s, color 0.2s;
}
.gm-featured-nav-btn:hover {
  border-color: var(--border-accent);
  color: var(--accent);
}
.gm-section-label span {
  color: var(--accent);
}
.gm-featured-slider {
  display: flex;
  overflow-x: auto;
  gap: 0.9rem;
  padding-bottom: 0.4rem;
  scroll-snap-type: x mandatory;
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.gm-featured-slider::-webkit-scrollbar { display: none; }
.gm-featured-item {
  flex: 0 0 260px;
  scroll-snap-align: start;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: 18px;
  overflow: hidden;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  transition: border-color 0.25s, transform 0.25s;
}
.gm-featured-item:hover {
  border-color: var(--border-accent);
  transform: translateY(-2px);
}
.gm-featured-img {
  width: 100%;
  height: 150px;
  object-fit: cover;
  display: block;
  background: var(--bg-card);
}
.gm-featured-content {
  padding: 0.85rem 1rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
}
.gm-featured-title {
  font-family: var(--font-title);
  font-size: 0.98rem;
  font-weight: 700;
  margin: 0;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gm-featured-price {
  font-size: 0.95rem;
  font-weight: 800;
  color: var(--accent);
  white-space: nowrap;
}

/* Sticky Category Bar */
.gm-cat-bar-outer {
  position: sticky;
  top: var(--header-height);
  z-index: 900;
  background: color-mix(in srgb, var(--bg) 90%, transparent);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border-bottom: 1px solid var(--border);
  padding: 0.6rem 1.25rem;
}
.gm-cat-filter {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.35rem;
  max-width: 1320px;
  margin: 0 auto;
  overflow-x: auto;
  flex-wrap: nowrap;
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.gm-cat-filter::-webkit-scrollbar { display: none; }
.gm-cat-btn {
  position: relative;
  z-index: 1;
  background: transparent;
  border: 1px solid transparent;
  color: var(--text-muted);
  padding: 0.55rem 1rem;
  border-radius: 999px;
  cursor: pointer;
  font-family: var(--font-main);
  font-size: 0.88rem;
  font-weight: 600;
  white-space: nowrap;
  flex-shrink: 0;
  transition: color 0.25s ease;
  outline: none;
  -webkit-tap-highlight-color: transparent;
}
.gm-cat-btn.active {
  color: var(--accent-ink);
}
.gm-cat-btn:hover:not(.active) {
  color: var(--text);
}
.gm-filter-indicator {
  position: absolute;
  background: var(--accent);
  border-radius: 999px;
  transition: all 0.32s cubic-bezier(0.4, 0, 0.2, 1);
  z-index: 0;
  pointer-events: none;
}

/* Main Menu */
.gm-main {
  max-width: 1320px;
  margin: 0 auto;
  padding: 1.5rem 1.25rem 4rem;
}
.gm-cat-section {
  margin-bottom: 2.5rem;
}
.gm-cat-hdr {
  display: flex;
  align-items: center;
  gap: 1rem;
  margin-bottom: 1.1rem;
}
.gm-cat-title {
  font-family: var(--font-title);
  font-size: 1.45rem;
  font-weight: 800;
  margin: 0;
  color: var(--text);
  white-space: nowrap;
}
.gm-cat-count {
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  padding: 0.2rem 0.6rem;
  border-radius: 999px;
}
.gm-cat-line {
  flex: 1;
  height: 1px;
  background: var(--border);
}

/* 3 -> 2 -> 1 Responsive Grid */
.gm-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1.15rem;
}
@media (max-width: 1024px) {
  .gm-grid { grid-template-columns: repeat(2, 1fr); gap: 1rem; }
}
@media (max-width: 768px) {
  .gm-grid { grid-template-columns: 1fr; gap: 0.75rem; }
}

/* Product Card */
.gm-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 20px;
  overflow: hidden;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  box-shadow: var(--shadow);
  transition: transform 0.25s ease, border-color 0.25s ease, background 0.25s ease;
}
.gm-card:hover {
  transform: translateY(-4px);
  border-color: var(--border-accent);
  background: var(--bg-card-hover);
}
.gm-card-img-wrap {
  position: relative;
  height: 200px;
  overflow: hidden;
  background: var(--bg-elevated);
  flex-shrink: 0;
}
.gm-card-badge {
  position: absolute;
  top: 0.65rem;
  left: 0.65rem;
  background: var(--accent);
  color: var(--accent-ink);
  padding: 0.22rem 0.55rem;
  border-radius: 999px;
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.02em;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
}
.gm-card-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.45s ease;
}
.gm-card:hover .gm-card-img {
  transform: scale(1.05);
}
.gm-card-no-img {
  height: 130px;
  background: color-mix(in srgb, var(--accent) 7%, var(--bg-elevated));
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 2.5rem;
  flex-shrink: 0;
}
.gm-card-body {
  padding: 1.05rem 1.15rem;
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 0.45rem;
}
.gm-card-hdr {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 0.75rem;
}
.gm-card-name {
  font-family: var(--font-title);
  font-size: 1.08rem;
  font-weight: 700;
  margin: 0;
  color: var(--text);
  line-height: 1.3;
}
.gm-card-price {
  color: var(--accent);
  font-weight: 800;
  font-size: 1.05rem;
  white-space: nowrap;
}
.gm-card-desc {
  color: var(--text-muted);
  font-size: 0.85rem;
  line-height: 1.45;
  margin: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

@media (max-width: 768px) {
  .gm-hero { padding: 1.25rem 1rem 0.5rem; }
  .gm-cat-bar-outer { padding: 0.5rem 1rem; }
  .gm-main { padding: 1.1rem 1rem 5rem; }
  .gm-card {
    flex-direction: row;
    align-items: stretch;
    border-radius: 16px;
  }
  .gm-card:hover { transform: none; }
  .gm-card-img-wrap,
  .gm-card-no-img {
    width: 108px;
    height: auto;
    min-height: 108px;
  }
  .gm-card-body {
    padding: 0.8rem 0.95rem;
    min-width: 0;
    justify-content: center;
  }
  .gm-card-name { font-size: 0.98rem; }
  .gm-card-price { font-size: 0.95rem; }
  .gm-card-desc { font-size: 0.8rem; }
}

/* Skeleton Loader */
.gm-skeleton-card {
  height: 250px;
  border-radius: 20px;
  background: linear-gradient(90deg, var(--bg-card) 25%, color-mix(in srgb, var(--text) 6%, transparent) 50%, var(--bg-card) 75%);
  background-size: 200% 100%;
  animation: gm-shimmer 1.3s infinite linear;
  border: 1px solid var(--border);
}
@media (max-width: 768px) {
  .gm-skeleton-card { height: 108px; border-radius: 16px; }
}
@keyframes gm-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

/* Detail Modal & Mobile Bottom Sheet */
.gm-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.74);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  z-index: 2000;
}
.gm-modal {
  width: 100%;
  max-width: 780px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-accent);
  border-radius: 24px;
  overflow: hidden;
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  box-shadow: 0 28px 70px rgba(0, 0, 0, 0.55);
}
.gm-modal-no-img {
  grid-template-columns: 1fr;
  max-width: 480px;
}
.gm-modal-img-wrap {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 320px;
  max-height: 460px;
  overflow: hidden;
  background: #f5f2eb;
}
.gm-modal-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.gm-modal-body {
  position: relative;
  z-index: 2;
  background: var(--bg-elevated);
  padding: 1.75rem;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 0.7rem;
  min-width: 0;
}
.gm-modal-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding-right: 2.5rem;
}
.gm-modal-badge {
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  color: var(--accent);
  padding: 0.25rem 0.75rem;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.03em;
}
.gm-modal-title {
  font-family: var(--font-title);
  font-size: 1.6rem;
  font-weight: 800;
  margin: 0;
  color: var(--text);
  line-height: 1.2;
}
.gm-modal-price {
  color: var(--accent);
  font-weight: 800;
  font-size: 1.3rem;
  margin: 0;
  white-space: nowrap;
}
.gm-modal-desc {
  color: var(--text-muted);
  line-height: 1.55;
  margin: 0;
  font-size: 0.92rem;
}
.gm-modal-ingredients {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--border);
}
.gm-modal-ing-chip {
  font-size: 0.78rem;
  padding: 0.25rem 0.6rem;
  border-radius: 8px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text-muted);
}
.gm-modal-pairings {
  padding-top: 0.85rem;
  border-top: 1px solid var(--border);
  margin-top: 0.2rem;
}
.gm-modal-pairings-title {
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--text-muted);
  margin: 0 0 0.55rem;
}
.gm-modal-pairings-list {
  display: flex;
  gap: 0.5rem;
  overflow-x: auto;
  scrollbar-width: none;
  padding-bottom: 2px;
}
.gm-modal-pairings-list::-webkit-scrollbar { display: none; }
.gm-pairing-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.45rem 0.75rem;
  border-radius: 12px;
  background: color-mix(in srgb, var(--text) 4%, var(--bg));
  border: 1px solid var(--border);
  color: var(--text);
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  transition: border-color 0.2s;
}
.gm-pairing-chip:hover {
  border-color: var(--border-accent);
}
.gm-pairing-chip strong {
  color: var(--accent);
}
.gm-modal-close {
  position: absolute;
  top: 0.85rem;
  right: 0.85rem;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: color-mix(in srgb, var(--bg-elevated) 92%, transparent);
  backdrop-filter: blur(8px);
  color: var(--text);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: 0.95rem;
  z-index: 5;
}
.gm-sheet-handle {
  display: none;
}
@keyframes gm-sheet-up {
  from { transform: translateY(100%); }
  to { transform: translateY(0); }
}
@media (max-width: 768px) {
  .gm-modal-overlay { align-items: flex-end; padding: 0; }
  .gm-modal {
    grid-template-columns: 1fr;
    max-height: 90vh;
    overflow-y: auto;
    border-radius: 24px 24px 0 0;
    border-bottom: none;
    animation: gm-sheet-up 0.28s cubic-bezier(0.22, 1, 0.36, 1);
  }
  .gm-sheet-handle {
    display: block;
    position: absolute;
    top: 8px;
    left: 50%;
    transform: translateX(-50%);
    width: 40px;
    height: 4px;
    border-radius: 999px;
    background: rgba(128, 128, 128, 0.55);
    z-index: 6;
  }
  .gm-modal-img-wrap {
    min-height: 0;
    height: 220px;
    max-height: 220px;
  }
  .gm-modal-top-row { padding-right: 0; }
  .gm-modal-body { padding: 1.25rem 1.25rem 1.75rem; }
  .gm-modal-title { font-size: 1.38rem; }
}

/* Footer & Bottom Bar */
.gm-footer {
  border-top: 1px solid var(--border);
  padding: 1.75rem 1.25rem 5.25rem;
  text-align: center;
  color: var(--text-muted);
  font-size: 0.85rem;
}
.gm-bottom-bar {
  position: fixed;
  bottom: 14px;
  left: 50%;
  transform: translateX(-50%) translateY(0) scale(1);
  z-index: 950;
  display: flex;
  align-items: center;
  padding: 0.35rem 0.45rem;
  border-radius: 999px;
  background: color-mix(in srgb, var(--bg-elevated) 92%, transparent);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid var(--border-accent);
  box-shadow: var(--shadow);
  max-width: calc(100vw - 24px);
  overflow: hidden;
  transition: transform 0.38s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.3s ease, padding 0.35s ease;
}
.gm-bottom-bar.is-hidden {
  opacity: 0;
  pointer-events: none;
  transform: translateX(-50%) translateY(20px) scale(0.92);
}
.gm-bottom-bar.is-collapsed {
  padding: 0.3rem 0.4rem;
}
.gm-bottom-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  padding: 0.45rem 0.85rem;
  margin-left: 0.35rem;
  border-radius: 999px;
  border: none;
  background: transparent;
  color: var(--text);
  font-size: 0.82rem;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  white-space: nowrap;
  outline: none !important;
  overflow: hidden;
  transition: max-width 0.35s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease, padding 0.35s ease, margin-left 0.35s ease, transform 0.2s ease;
}
.gm-bottom-btn:first-child {
  margin-left: 0;
}
.gm-bottom-btn:active {
  transform: scale(0.95);
}
.gm-bottom-btn.is-accent {
  background: var(--accent);
  color: var(--accent-ink);
}
.gm-bottom-btn.is-collapsible {
  max-width: 140px;
  opacity: 1;
}
.gm-bottom-btn.is-collapsible.is-closed {
  max-width: 0;
  min-width: 0;
  padding-left: 0;
  padding-right: 0;
  margin-left: 0;
  opacity: 0;
  pointer-events: none;
}
.gm-bottom-toggle {
  width: 30px;
  height: 30px;
  padding: 0;
  border-radius: 50%;
  color: var(--text-muted);
  font-size: 0.85rem;
  flex-shrink: 0;
  transition: transform 0.32s cubic-bezier(0.22, 1, 0.36, 1), background 0.2s ease;
}
.gm-bottom-toggle:hover {
  background: color-mix(in srgb, var(--text) 8%, transparent);
  color: var(--text);
}
.gm-bottom-toggle.is-collapsed {
  transform: rotate(180deg);
}

@media (prefers-reduced-motion: reduce) {
  .gm-card, .gm-card-img, .gm-filter-indicator, .gm-featured-item { transition: none; animation: none; }
}
`;

function GoogleMenu() {
    const { shopName, shopLogo, phoneLandline, phoneMobile, googleMapsUrl, googleMenuPairings } = useSettings();
    const { t } = useLanguage();
    const [menu, setMenu] = useState([]);
    const [loading, setLoading] = useState(true);
    const [activeCategory, setActiveCategory] = useState(null);
    const [search, setSearch] = useState('');
    const [theme, setTheme] = useState(() => {
        const saved = localStorage.getItem('theme');
        if (saved === 'light' || saved === 'dark') return saved;
        return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    });
    const [scrolled, setScrolled] = useState(false);
    const [selectedItem, setSelectedItem] = useState(null);
    const [headerHeight, setHeaderHeight] = useState(72);
    const [indicatorStyle, setIndicatorStyle] = useState({});

    const headerRef = useRef(null);
    const filterContainerRef = useRef(null);
    const featuredRef = useRef(null);
    const featuredHoverRef = useRef(false);
    const featuredResumeAtRef = useRef(0);
    const featuredAutoScrollingRef = useRef(false);

    useEffect(() => {
        localStorage.setItem('theme', theme);
        document.body.style.backgroundColor = theme === 'light' ? '#faf7f2' : '#0e0f12';
        return () => { document.body.style.backgroundColor = ''; };
    }, [theme]);

    const toggleTheme = () => setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));

    useEffect(() => {
        if (!selectedItem) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setSelectedItem(null);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [selectedItem]);

    useEffect(() => {
        const container = filterContainerRef.current;
        if (!container) return;
        const updateIndicator = () => {
            const activeBtn = container.querySelector('.gm-cat-btn.active');
            if (activeBtn) {
                setIndicatorStyle({
                    width: `${activeBtn.offsetWidth}px`,
                    height: `${activeBtn.offsetHeight}px`,
                    left: `${activeBtn.offsetLeft}px`,
                    top: `${activeBtn.offsetTop}px`
                });
                if (container.scrollWidth > container.clientWidth) {
                    container.scrollTo({
                        left: Math.max(0, activeBtn.offsetLeft - 8),
                        behavior: 'smooth'
                    });
                }
            }
        };
        const raf = requestAnimationFrame(updateIndicator);
        window.addEventListener('resize', updateIndicator);
        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener('resize', updateIndicator);
        };
    }, [activeCategory, menu]);

    useEffect(() => {
        if (!headerRef.current) return;
        setHeaderHeight(headerRef.current.offsetHeight);
        const resizeObserver = new ResizeObserver(entries => {
            for (const entry of entries) {
                setHeaderHeight(entry.target.offsetHeight);
            }
        });
        resizeObserver.observe(headerRef.current);
        return () => resizeObserver.disconnect();
    }, []);

    useEffect(() => {
        const isLoggedInBrowser = Boolean(
            localStorage.getItem('token') ||
            localStorage.getItem('authToken') ||
            localStorage.getItem('currentUser') ||
            localStorage.getItem('user')
        );
        if (window.self === window.top && !isLoggedInBrowser) {
            fetch('/api/public/menu-visit', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ source: 'google', referrer: document.referrer || '' })
            }).catch(() => {});
        }
        fetch('/api/public/menu')
            .then(r => r.json())
            .then(data => {
                const filtered = Array.isArray(data) ? data.filter(c => c.name !== 'Sistem') : [];
                setMenu(filtered);
                setActiveCategory(null);
                setLoading(false);
            })
            .catch(() => setLoading(false));
    }, []);

    useEffect(() => {
        const onScroll = () => setScrolled(window.scrollY > 40);
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => window.removeEventListener('scroll', onScroll);
    }, []);

    useEffect(() => {
        const timer = setInterval(() => {
            const el = featuredRef.current;
            if (!el || featuredHoverRef.current || Date.now() < featuredResumeAtRef.current || selectedItem) return;
            const maxScroll = el.scrollWidth - el.clientWidth;
            if (maxScroll <= 0) return;
            featuredAutoScrollingRef.current = true;
            setTimeout(() => { featuredAutoScrollingRef.current = false; }, 750);
            if (el.scrollLeft + 10 >= maxScroll) {
                el.scrollTo({ left: 0, behavior: 'smooth' });
            } else {
                el.scrollBy({ left: 274, behavior: 'smooth' });
            }
        }, 3000);
        return () => clearInterval(timer);
    }, [selectedItem]);

    const filtered = menu.map(c => ({
        ...c,
        Products: (c.Products || []).filter(p =>
            p.name.toLowerCase().includes(search.toLowerCase()) ||
            (p.description || '').toLowerCase().includes(search.toLowerCase())
        )
    })).filter(c => (search.trim() ? c.Products.length > 0 : (activeCategory === null || c.id === activeCategory)));

    const featuredItems = menu
        .flatMap(c => (c.Products || []).map(p => ({ ...p, categoryName: c.name })))
        .filter(p => p.isFeatured)
        .sort((a, b) => (a.featuredOrder || 0) - (b.featuredOrder || 0));

    const displayName = shopName || 'Restoran';
    const hasContacts = Boolean(googleMapsUrl || phoneLandline || phoneMobile);

    const customPairingIds = (() => {
        if (!googleMenuPairings) return [];
        try {
            const parsed = JSON.parse(googleMenuPairings);
            return Array.isArray(parsed) ? parsed.map(Number).filter(Boolean) : [];
        } catch (_) {
            return [];
        }
    })();

    const pairingItems = (() => {
        if (!selectedItem) return [];
        if (customPairingIds.length > 0) {
            return customPairingIds
                .map(id => {
                    for (const c of menu) {
                        const found = (c.Products || []).find(p => p.id === id);
                        if (found) return { ...found, categoryName: c.name };
                    }
                    return null;
                })
                .filter(p => p && p.id !== selectedItem.id);
        }

        const trLower = (s = '') => s.toLocaleLowerCase('tr-TR');
        const drinksCat = menu.find(c => trLower(c.name).includes('içecek'));
        if (!drinksCat || selectedItem.categoryName === drinksCat.name) {
            return menu
                .filter(c => c.name !== selectedItem.categoryName && /(tatlı|salata|meze|çorba)/i.test(trLower(c.name)))
                .flatMap(c => (c.Products || []).map(p => ({ ...p, categoryName: c.name })))
                .filter(p => p.id !== selectedItem.id)
                .slice(0, 4);
        }

        const basePrice = Number(selectedItem.price) || 0;
        const pool = (drinksCat.Products || [])
            .filter(p => p.id !== selectedItem.id && !/2,5\s*litre|^su$|duble çay/i.test(trLower(p.name).trim()))
            .map(p => {
                const dPrice = Number(p.price) || 0;
                const comboTotal = basePrice + dPrice;
                return { ...p, categoryName: drinksCat.name, comboTotal, rand: Math.random() };
            });

        const exact250 = pool.filter(p => p.comboTotal === 250).sort((a, b) => a.rand - b.rand);
        const others = pool.filter(p => p.comboTotal !== 250).sort((a, b) => a.rand - b.rand);
        return [...exact250.slice(0, 1), ...others, ...exact250.slice(1)].slice(0, 4);
    })();

    return (
        <div className={`gm-wrap ${theme}-theme`} style={{ '--header-height': `${headerHeight}px` }}>
            <style>{css}</style>

            <header ref={headerRef} className={`gm-header ${scrolled ? 'scrolled' : ''}`}>
                <div className="gm-header-inner">
                    <div className="gm-logo">
                        {shopLogo && (
                            <img
                                src={shopLogo}
                                alt={displayName}
                                className="gm-logo-img"
                                onError={e => { e.target.style.display = 'none'; }}
                            />
                        )}
                        <span className="gm-logo-name">{displayName}</span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
                        <LanguageSelector />
                        <button
                            type="button"
                            className="gm-theme-btn"
                            onClick={toggleTheme}
                            aria-label={theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç'}
                        >
                            {theme === 'dark' ? '☀️' : '🌙'}
                        </button>
                    </div>
                </div>
            </header>

            <section className="gm-hero">
                <div className="gm-hero-top">
                    <h1 className="gm-hero-title">
                        <span>{displayName}</span> Menü
                    </h1>
                    <p className="gm-hero-sub">
                        Güncel fiyatlar ve özenle hazırlanan lezzetlerimizle hizmetinizdeyiz.
                    </p>

                    {hasContacts && (
                        <div className="gm-contact-strip">
                            {phoneLandline && (
                                <a href={`tel:${phoneLandline.replace(/\s+/g, '')}`} className="gm-action-pill">
                                    📞 {phoneLandline}
                                </a>
                            )}
                            {phoneMobile && (
                                <a href={`tel:${phoneMobile.replace(/\s+/g, '')}`} className="gm-action-pill">
                                    📱 {phoneMobile}
                                </a>
                            )}
                            {googleMapsUrl && (
                                <a href={googleMapsUrl} target="_blank" rel="noopener noreferrer" className="gm-action-pill is-maps">
                                    📍 Konum / Yol Tarifi
                                </a>
                            )}
                        </div>
                    )}
                </div>

                <div className="gm-search-wrap">
                    <div className="gm-search-box">
                        <span className="gm-search-icon" aria-hidden="true">🔍</span>
                        <input
                            type="search"
                            className="gm-search-input"
                            placeholder={t('searchPlaceholder') || 'Ürün veya lezzet ara...'}
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            aria-label="Menüde ürün ara"
                        />
                        {search && (
                            <button type="button" className="gm-search-clear" onClick={() => setSearch('')} aria-label="Aramayı temizle">
                                ✕
                            </button>
                        )}
                    </div>
                </div>

                {featuredItems.length > 0 && !search.trim() && (
                    <div className="gm-featured-wrap">
                        <h2 className="gm-section-label" style={{ marginBottom: '0.85rem' }}>
                            <span>★</span> Günün Tavsiyeleri
                        </h2>
                        <div
                            ref={featuredRef}
                            className="gm-featured-slider"
                            onMouseEnter={() => { featuredHoverRef.current = true; }}
                            onMouseLeave={() => { featuredHoverRef.current = false; featuredResumeAtRef.current = Date.now() + 5000; }}
                            onPointerDown={() => { featuredHoverRef.current = true; featuredResumeAtRef.current = Date.now() + 5000; }}
                            onPointerUp={() => { featuredHoverRef.current = false; featuredResumeAtRef.current = Date.now() + 5000; }}
                            onPointerCancel={() => { featuredHoverRef.current = false; featuredResumeAtRef.current = Date.now() + 5000; }}
                            onTouchStart={() => { featuredHoverRef.current = true; featuredResumeAtRef.current = Date.now() + 5000; }}
                            onTouchEnd={() => { featuredHoverRef.current = false; featuredResumeAtRef.current = Date.now() + 5000; }}
                            onTouchCancel={() => { featuredHoverRef.current = false; featuredResumeAtRef.current = Date.now() + 5000; }}
                            onScroll={() => { if (!featuredAutoScrollingRef.current) featuredResumeAtRef.current = Date.now() + 5000; }}
                        >
                            {featuredItems.map(prod => (
                                <article
                                    key={`feat-${prod.id}`}
                                    className="gm-featured-item"
                                    onClick={() => setSelectedItem(prod)}
                                >
                                    {prod.imageUrl ? (
                                        <img src={prod.imageUrl} alt={prod.name} className="gm-featured-img" loading="lazy" />
                                    ) : (
                                        <div className="gm-featured-img" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '2.5rem' }}>
                                            🍽️
                                        </div>
                                    )}
                                    <div className="gm-featured-content">
                                        <h3 className="gm-featured-title">{prod.name}</h3>
                                        <span className="gm-featured-price">{prod.price} TL</span>
                                    </div>
                                </article>
                            ))}
                        </div>
                    </div>
                )}
            </section>

            <div className="gm-cat-bar-outer">
                <nav className="gm-cat-filter" ref={filterContainerRef} aria-label="Menü kategorileri">
                    <div className="gm-filter-indicator" style={indicatorStyle} />
                    <button
                        type="button"
                        className={`gm-cat-btn${activeCategory === null ? ' active' : ''}`}
                        onClick={() => setActiveCategory(null)}
                    >
                        Tümü
                    </button>
                    {menu.map(c => (
                        <button
                            key={c.id}
                            type="button"
                            className={`gm-cat-btn${activeCategory === c.id ? ' active' : ''}`}
                            onClick={() => setActiveCategory(c.id)}
                        >
                            {c.name}
                        </button>
                    ))}
                </nav>
            </div>

            <main className="gm-main">
                {loading && (
                    <div className="gm-grid">
                        {[1, 2, 3, 4, 5, 6].map(n => (
                            <div key={n} className="gm-skeleton-card" />
                        ))}
                    </div>
                )}

                {!loading && filtered.length === 0 && (
                    <div style={{ textAlign: 'center', padding: '4rem 1rem', color: 'var(--text-muted)' }}>
                        <div style={{ fontSize: '3rem', marginBottom: '0.75rem' }}>🔍</div>
                        <p style={{ margin: 0 }}>Aradığınız kriterde ürün bulunamadı.</p>
                    </div>
                )}

                {!loading && filtered.map(cat => (
                    <section key={cat.id} className="gm-cat-section">
                        <div className="gm-cat-hdr">
                            <h2 className="gm-cat-title">{cat.name}</h2>
                            <span className="gm-cat-count">{cat.Products?.length || 0}</span>
                            <div className="gm-cat-line" />
                        </div>

                        <div className="gm-grid">
                            {cat.Products && cat.Products.length > 0 ? cat.Products.map(prod => (
                                <article
                                    key={prod.id}
                                    className="gm-card"
                                    onClick={() => setSelectedItem({ ...prod, categoryName: cat.name })}
                                >
                                    {prod.imageUrl ? (
                                        <div className="gm-card-img-wrap">
                                            <img src={prod.imageUrl} alt={prod.name} className="gm-card-img" loading="lazy" />
                                            {prod.isFeatured && <span className="gm-card-badge">★ Tavsiye</span>}
                                        </div>
                                    ) : (
                                        <div className="gm-card-no-img">🍽️</div>
                                    )}
                                    <div className="gm-card-body">
                                        <div className="gm-card-hdr">
                                            <h3 className="gm-card-name">{prod.name}</h3>
                                            <span className="gm-card-price">{prod.price} TL</span>
                                        </div>
                                        {prod.description && <p className="gm-card-desc">{prod.description}</p>}
                                    </div>
                                </article>
                            )) : (
                                <p style={{ color: 'var(--text-muted)', margin: 0 }}>Bu kategoride ürün yok.</p>
                            )}
                        </div>
                    </section>
                ))}
            </main>

            <footer className="gm-footer">
                <p style={{ margin: 0 }}>© {new Date().getFullYear()} {displayName} — Dijital Menü</p>
            </footer>

            <div className={`gm-bottom-bar${!(hasContacts || scrolled) ? ' is-hidden' : ''}`}>
                {(phoneMobile || phoneLandline) && (
                    <a
                        href={`tel:${(phoneMobile || phoneLandline).replace(/\s+/g, '')}`}
                        className="gm-bottom-btn is-accent"
                    >
                        📞 Ara
                    </a>
                )}
                {googleMapsUrl && (
                    <a
                        href={googleMapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="gm-bottom-btn"
                    >
                        📍 Konum
                    </a>
                )}
                <button
                    type="button"
                    className={`gm-bottom-btn is-collapsible${!scrolled ? ' is-closed' : ''}`}
                    onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                    aria-label="Yukarı çık"
                >
                    ↑ Yukarı
                </button>
            </div>

            {selectedItem && (
                <div
                    className="gm-modal-overlay"
                    onClick={e => { if (e.target === e.currentTarget) setSelectedItem(null); }}
                    role="dialog"
                    aria-modal="true"
                    aria-label={selectedItem.name}
                >
                    <div className={`gm-modal${!selectedItem.imageUrl ? ' gm-modal-no-img' : ''}`}>
                        <div className="gm-sheet-handle" aria-hidden="true" />
                        <button
                            type="button"
                            className="gm-modal-close"
                            onClick={() => setSelectedItem(null)}
                            aria-label="Kapat"
                        >
                            ✕
                        </button>
                        {selectedItem.imageUrl && (
                            <div className="gm-modal-img-wrap">
                                <img src={selectedItem.imageUrl} alt={selectedItem.name} className="gm-modal-img" />
                            </div>
                        )}
                        <div className="gm-modal-body">
                            <div className="gm-modal-top-row">
                                {selectedItem.categoryName ? (
                                    <span className="gm-modal-badge">{selectedItem.categoryName.toUpperCase()}</span>
                                ) : <span />}
                                <p className="gm-modal-price">{selectedItem.price} TL</p>
                            </div>
                            <h2 className="gm-modal-title">{selectedItem.name}</h2>
                            {selectedItem.description && (
                                <p className="gm-modal-desc">{selectedItem.description}</p>
                            )}
                            {Array.isArray(selectedItem.recipe) && selectedItem.recipe.length > 0 && (
                                <div className="gm-modal-ingredients">
                                    {selectedItem.recipe.map((r, i) => (
                                        r.Ingredient?.name ? (
                                            <span key={r.id || i} className="gm-modal-ing-chip">
                                                {r.Ingredient.name}
                                            </span>
                                        ) : null
                                    ))}
                                </div>
                            )}
                            {pairingItems.length > 0 && (
                                <div className="gm-modal-pairings">
                                    <p className="gm-modal-pairings-title">✨ Yanında İyi Gider</p>
                                    <div className="gm-modal-pairings-list">
                                        {pairingItems.map(item => (
                                            <button
                                                key={`pair-${item.id}`}
                                                type="button"
                                                className="gm-pairing-chip"
                                                onClick={() => setSelectedItem(item)}
                                            >
                                                <span>{item.name}</span>
                                                <strong>{item.price} TL</strong>
                                                {item.comboTotal && (item.comboTotal === 250 || item.comboTotal % 50 === 0) && (
                                                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                                        ({item.comboTotal} TL)
                                                    </span>
                                                )}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default GoogleMenu;
