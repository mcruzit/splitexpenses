import { css } from 'https://cdn.jsdelivr.net/gh/lit/dist@3/core/lit-core.min.js';

export const editorialStyles = css`
  *, *::before, *::after {
    box-sizing: border-box;
  }

  :host {
    font-family: var(--ed-font-sans);
    color: var(--ed-on-surface);
    -webkit-font-smoothing: antialiased;
  }

  /* ---- Shell responsive ---- */
  .page-shell {
    width: 100%;
    max-width: 520px;
    height: 100%;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    position: relative;
    background: var(--ed-surface);
    overflow: hidden;
  }

  @media (min-width: 560px) {
    .page-shell {
      border-left: 1px solid color-mix(in srgb, var(--ed-outline-variant) 55%, transparent);
      border-right: 1px solid color-mix(in srgb, var(--ed-outline-variant) 55%, transparent);
    }
  }

  @media (min-width: 720px) {
    .page-shell {
      max-width: 640px;
    }
  }

  @media (min-width: 1024px) {
    .page-shell.desktop-wide {
      max-width: 1280px;
      border-left: none;
      border-right: none;
    }

    .page-shell.desktop-wide .page-header {
      padding: 16px 32px;
    }

    .page-shell.desktop-wide .page-main {
      padding: 28px 32px 48px;
      gap: 24px;
    }

    .page-shell.desktop-wide .page-main.with-bottom-nav {
      padding: 24px 32px 48px;
    }
  }

  .modal-shell {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--ed-surface-lowest);
    overflow: hidden;
  }

  /* ---- Headers ---- */
  .page-header {
    position: sticky;
    top: 0;
    z-index: 20;
    flex-shrink: 0;
    background: var(--ed-header-bg);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    border-bottom: 1px solid color-mix(in srgb, var(--ed-outline-variant) 60%, transparent);
    padding: 14px 16px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .page-header.compact {
    padding: 12px 16px;
  }

  .modal-header {
    flex-shrink: 0;
    background: var(--ed-surface-lowest);
    border-bottom: 1px solid color-mix(in srgb, var(--ed-outline-variant) 60%, transparent);
    padding: 12px 16px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .header-left, .header-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .header-actions {
    flex-shrink: 0;
  }

  .page-main {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    padding: 20px 16px 32px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .page-main.with-bottom-nav {
    padding: 16px 16px 110px;
    gap: 16px;
  }

  .modal-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    padding: 16px 16px 24px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .modal-footer {
    flex-shrink: 0;
    background: var(--ed-surface-lowest);
    border-top: 1px solid color-mix(in srgb, var(--ed-outline-variant) 60%, transparent);
    padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px));
  }

  /* ---- Tipografía editorial ---- */
  .eyebrow {
    margin: 0 0 2px;
    font-family: var(--ed-font-sans);
    font-size: 11px;
    font-weight: 700;
    line-height: 14px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ed-primary);
  }

  .display-amount {
    margin: 0;
    font-family: var(--ed-font-serif);
    font-size: 34px;
    font-weight: 700;
    line-height: 38px;
    letter-spacing: -0.4px;
    color: var(--ed-on-surface);
    font-variant-numeric: tabular-nums;
  }

  .headline-lg {
    margin: 0;
    font-family: var(--ed-font-serif);
    font-size: 27px;
    font-weight: 700;
    line-height: 31px;
    letter-spacing: -0.3px;
    color: var(--ed-on-surface);
  }

  .headline-md {
    margin: 0;
    font-family: var(--ed-font-serif);
    font-size: 22px;
    font-weight: 700;
    line-height: 26px;
    letter-spacing: -0.2px;
    color: var(--ed-on-surface);
  }

  .title-md {
    margin: 0;
    font-family: var(--ed-font-serif);
    font-size: 19px;
    font-weight: 700;
    line-height: 23px;
    letter-spacing: -0.1px;
    color: var(--ed-on-surface);
  }

  .label-lg {
    font-family: var(--ed-font-sans);
    font-size: 14px;
    font-weight: 700;
    line-height: 20px;
  }

  .label-md {
    font-family: var(--ed-font-sans);
    font-size: 12.5px;
    font-weight: 700;
    line-height: 16px;
    letter-spacing: 0.01em;
  }

  .label-sm {
    font-family: var(--ed-font-sans);
    font-size: 11.5px;
    font-weight: 700;
    line-height: 14px;
    letter-spacing: 0.02em;
  }

  .body-md {
    font-family: var(--ed-font-sans);
    font-size: 14px;
    font-weight: 400;
    line-height: 20px;
  }

  .body-sm {
    font-family: var(--ed-font-sans);
    font-size: 12px;
    font-weight: 400;
    line-height: 16px;
  }

  .mono-code {
    font-family: var(--ed-font-mono);
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
  }

  .tabular-nums {
    font-variant-numeric: tabular-nums;
  }

  .truncate {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .text-muted {
    color: var(--ed-on-surface-variant);
  }

  .text-primary {
    color: var(--ed-primary);
  }

  .text-secondary {
    color: var(--ed-secondary);
  }

  .text-error {
    color: var(--ed-error);
  }

  /* ---- Tarjetas ---- */
  .ed-card {
    background: var(--ed-surface-lowest);
    border-radius: var(--ed-radius-xl);
    padding: 16px;
    border: 1px solid color-mix(in srgb, var(--ed-outline-variant) 70%, transparent);
    box-shadow: var(--ed-shadow);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .ed-card.tight {
    padding: 14px;
    gap: 10px;
  }

  .ed-card-muted {
    background: var(--ed-surface-low);
    border-radius: var(--ed-radius-xl);
    padding: 14px;
    border: 1px solid color-mix(in srgb, var(--ed-outline-variant) 50%, transparent);
  }

  .ed-list-card {
    background: var(--ed-surface-lowest);
    border-radius: var(--ed-radius-xl);
    border: 1px solid color-mix(in srgb, var(--ed-outline-variant) 65%, transparent);
    box-shadow: var(--ed-shadow-soft);
    overflow: hidden;
  }

  .ed-list-row {
    padding: 13px 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .ed-list-row + .ed-list-row {
    border-top: 1px solid var(--ed-surface-container);
  }

  .ed-list-row.clickable {
    cursor: pointer;
    transition: background-color var(--ed-dur-state) ease-out;
  }

  .ed-list-row.clickable:hover {
    background: var(--ed-surface-low);
  }

  .ed-list-row.clickable:active {
    background: var(--ed-surface-container);
  }

  /* ---- Botones ---- */
  button {
    font-family: var(--ed-font-sans);
    cursor: pointer;
    border: none;
    background: transparent;
    color: inherit;
    padding: 0;
  }

  button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  button:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--ed-primary);
    outline-offset: 2px;
  }

  .ed-btn-primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 12px 18px;
    border-radius: var(--ed-radius-full);
    background: var(--ed-primary);
    color: var(--ed-on-primary);
    font-size: 13.5px;
    font-weight: 700;
    box-shadow: var(--ed-shadow-soft);
    transition: transform var(--ed-dur-state) ease-out, opacity var(--ed-dur-state) ease-out;
  }

  .ed-btn-primary:hover:not(:disabled) {
    opacity: 0.94;
  }

  .ed-btn-primary:active:not(:disabled) {
    transform: scale(0.98);
  }

  .ed-btn-primary.full {
    width: 100%;
    padding: 14px 20px;
    font-size: 15px;
  }

  .ed-btn-primary.sm {
    padding: 7px 14px;
    font-size: 12px;
    gap: 5px;
  }

  .ed-btn-secondary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 12px 14px;
    border-radius: var(--ed-radius-full);
    background: var(--ed-surface-lowest);
    color: var(--ed-primary);
    border: 1px solid var(--ed-outline-variant);
    font-size: 13px;
    font-weight: 700;
    transition: background-color var(--ed-dur-state) ease-out, transform var(--ed-dur-state) ease-out;
  }

  .ed-btn-secondary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ed-primary-container) 35%, var(--ed-surface-lowest));
  }

  .ed-btn-secondary:active:not(:disabled) {
    transform: scale(0.98);
  }

  .ed-btn-secondary.sm {
    padding: 7px 12px;
    font-size: 12px;
  }

  .ed-btn-secondary.full {
    width: 100%;
  }

  .ed-btn-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 38px;
    border-radius: var(--ed-radius-full);
    background: var(--ed-surface-low);
    color: var(--ed-on-surface-variant);
    border: 1px solid color-mix(in srgb, var(--ed-outline-variant) 55%, transparent);
    flex-shrink: 0;
    transition: background-color var(--ed-dur-state) ease-out, color var(--ed-dur-state) ease-out, transform var(--ed-dur-state) ease-out;
  }

  .ed-btn-icon.sm {
    width: 32px;
    height: 32px;
  }

  .ed-btn-icon.dark {
    color: var(--ed-on-surface);
  }

  .ed-btn-icon:hover:not(:disabled) {
    background: var(--ed-surface-container);
  }

  .ed-btn-icon.danger:hover:not(:disabled) {
    background: var(--ed-error-container);
    color: var(--ed-on-error-container);
    border-color: transparent;
  }

  .ed-btn-icon:active:not(:disabled) {
    transform: scale(0.94);
  }

  .ed-btn-icon svg {
    width: 18px;
    height: 18px;
    display: block;
  }

  .ed-btn-icon.sm svg {
    width: 15px;
    height: 15px;
  }

  /* ---- Badges & Chips ---- */
  .ed-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 10px;
    border-radius: var(--ed-radius-full);
    font-size: 11.5px;
    font-weight: 700;
    line-height: 14px;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .ed-badge.primary {
    background: var(--ed-primary-container);
    color: var(--ed-on-primary-container);
  }

  .ed-badge.success {
    background: var(--ed-secondary-container);
    color: var(--ed-on-secondary-container);
  }

  .ed-badge.warning {
    background: var(--ed-warning-container);
    color: var(--ed-on-warning-container);
    border: 1px solid color-mix(in srgb, var(--ed-outline-variant) 55%, transparent);
  }

  .ed-badge.error {
    background: var(--ed-error-container);
    color: var(--ed-on-error-container);
  }

  .ed-badge.neutral {
    background: var(--ed-surface-container);
    color: var(--ed-on-surface-variant);
  }

  .ed-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 13px;
    border-radius: var(--ed-radius-full);
    background: var(--ed-surface-lowest);
    color: var(--ed-on-surface-variant);
    border: 1px solid color-mix(in srgb, var(--ed-outline-variant) 75%, transparent);
    font-size: 12.5px;
    font-weight: 700;
    white-space: nowrap;
    flex-shrink: 0;
    transition: background-color var(--ed-dur-state) ease-out, color var(--ed-dur-state) ease-out, border-color var(--ed-dur-state) ease-out;
  }

  .ed-chip:hover {
    background: var(--ed-surface-low);
  }

  .ed-chip.active {
    background: var(--ed-primary);
    color: var(--ed-on-primary);
    border-color: var(--ed-primary);
  }

  .ed-chip.active-soft {
    background: var(--ed-primary-container);
    color: var(--ed-on-primary-container);
    border-color: color-mix(in srgb, var(--ed-primary) 30%, transparent);
  }

  .ed-chip.sm {
    padding: 5px 10px;
    font-size: 11.5px;
  }

  .ed-chip svg {
    width: 15px;
    height: 15px;
  }

  /* ---- Avatares e íconos de categoría ---- */
  .ed-cat-icon {
    width: 40px;
    height: 40px;
    border-radius: var(--ed-radius-full);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .ed-cat-icon.square {
    width: 44px;
    height: 44px;
    border-radius: var(--ed-radius-md);
  }

  .ed-cat-icon svg {
    width: 20px;
    height: 20px;
  }

  .ed-cat-icon.tone-primary {
    background: var(--ed-primary-container);
    color: var(--ed-on-primary-container);
  }

  .ed-cat-icon.tone-secondary {
    background: var(--ed-secondary-container);
    color: var(--ed-on-secondary-container);
  }

  .ed-cat-icon.tone-warning {
    background: var(--ed-warning-container);
    color: var(--ed-on-warning-container);
  }

  .ed-cat-icon.tone-neutral {
    background: var(--ed-surface-container);
    color: var(--ed-on-surface);
  }

  .ed-cat-icon.tone-primary-soft {
    background: color-mix(in srgb, var(--ed-primary-container) 70%, var(--ed-surface-low));
    color: var(--ed-on-primary-container);
  }

  .ed-cat-icon.tone-muted {
    background: var(--ed-surface-high);
    color: var(--ed-on-surface-variant);
  }

  .avatar-stack {
    display: flex;
    align-items: center;
  }

  .avatar-stack .ed-avatar + .ed-avatar {
    margin-left: -8px;
  }

  .ed-avatar {
    width: 28px;
    height: 28px;
    border-radius: var(--ed-radius-full);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 700;
    flex-shrink: 0;
    box-shadow: 0 0 0 2px var(--ed-surface-lowest);
  }

  .ed-avatar.md {
    width: 36px;
    height: 36px;
    font-size: 13px;
  }

  .ed-avatar.xs {
    width: 22px;
    height: 22px;
    font-size: 10px;
    box-shadow: none;
  }

  .ed-avatar.tone-0 {
    background: var(--ed-primary-container);
    color: var(--ed-on-primary-container);
  }

  .ed-avatar.tone-1 {
    background: var(--ed-secondary-container);
    color: var(--ed-on-secondary-container);
  }

  .ed-avatar.tone-2 {
    background: var(--ed-surface-high);
    color: var(--ed-on-surface);
  }

  .ed-avatar.tone-3 {
    background: var(--ed-warning-container);
    color: var(--ed-on-warning-container);
  }

  .ed-avatar.debtor {
    background: var(--ed-error-container);
    color: var(--ed-on-error-container);
  }

  .ed-avatar.creditor {
    background: var(--ed-secondary-container);
    color: var(--ed-on-secondary-container);
  }

  .ed-avatar.settled {
    background: var(--ed-surface-highest);
    color: var(--ed-on-surface-variant);
    box-shadow: 0 0 0 2px var(--ed-surface-low);
  }

  /* ---- Inputs & Forms ---- */
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .ed-input {
    width: 100%;
    padding: 11px 14px;
    border-radius: var(--ed-radius-md);
    border: 1px solid var(--ed-outline-variant);
    background: var(--ed-surface);
    color: var(--ed-on-surface);
    font-family: var(--ed-font-sans);
    font-size: 15px;
    transition: border-color var(--ed-dur-state) ease-out, box-shadow var(--ed-dur-state) ease-out;
  }

  .ed-input::placeholder {
    color: color-mix(in srgb, var(--ed-on-surface-variant) 60%, transparent);
  }

  .ed-input:focus {
    outline: none;
    border-color: var(--ed-primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--ed-primary) 16%, transparent);
  }

  .ed-input.with-icon {
    padding-left: 40px;
  }

  .input-icon-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }

  .input-icon-wrap .leading-icon {
    position: absolute;
    left: 13px;
    color: var(--ed-on-surface-variant);
    pointer-events: none;
    display: flex;
  }

  .input-icon-wrap .leading-icon svg {
    width: 17px;
    height: 17px;
  }

  .ed-amount-box {
    background: var(--ed-surface);
    border-radius: var(--ed-radius-xl);
    padding: 16px;
    border: 1px solid color-mix(in srgb, var(--ed-outline-variant) 70%, transparent);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .ed-amount-row {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  .ed-amount-input {
    width: 100%;
    border: none;
    background: transparent;
    padding: 0;
    color: var(--ed-on-surface);
    font-family: var(--ed-font-serif);
    font-size: 36px;
    font-weight: 700;
    line-height: 40px;
    font-variant-numeric: tabular-nums;
  }

  .ed-amount-input:focus {
    outline: none;
  }

  .ed-amount-input::placeholder {
    color: color-mix(in srgb, var(--ed-on-surface-variant) 35%, transparent);
  }

  /* ---- Segmented Control ---- */
  .ed-segmented {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    padding: 4px;
    border-radius: var(--ed-radius-full);
    background: var(--ed-surface-low);
    border: 1px solid color-mix(in srgb, var(--ed-outline-variant) 60%, transparent);
    gap: 4px;
  }

  .ed-segmented button {
    padding: 8px 10px;
    border-radius: var(--ed-radius-full);
    font-size: 12px;
    font-weight: 700;
    color: var(--ed-on-surface-variant);
    transition: background-color var(--ed-dur-state) ease-out, color var(--ed-dur-state) ease-out, box-shadow var(--ed-dur-state) ease-out;
  }

  .ed-segmented button.active {
    background: var(--ed-surface-lowest);
    color: var(--ed-primary);
    box-shadow: var(--ed-shadow-soft);
  }

  /* ---- Barras de progreso & desglose ---- */
  .ed-bar-track {
    width: 100%;
    height: 11px;
    border-radius: var(--ed-radius-full);
    background: var(--ed-surface-low);
    overflow: hidden;
    display: flex;
    gap: 2px;
  }

  .ed-bar-fill {
    height: 100%;
    transition: width 320ms var(--ed-ease);
  }

  /* ---- Bottom Nav & FAB ---- */
  .ed-tab-bar {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    z-index: 25;
    background: var(--ed-surface-lowest);
    border-top: 1px solid color-mix(in srgb, var(--ed-outline-variant) 65%, transparent);
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    padding: 8px 8px calc(8px + env(safe-area-inset-bottom, 0px));
  }

  .ed-tab-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    padding: 4px 8px;
    color: var(--ed-on-surface-variant);
    font-size: 11.5px;
    font-weight: 700;
    transition: color var(--ed-dur-state) ease-out;
  }

  .ed-tab-btn svg {
    width: 21px;
    height: 21px;
  }

  .ed-tab-btn.active {
    color: var(--ed-primary);
  }

  .ed-fab {
    position: absolute;
    right: 16px;
    bottom: calc(78px + env(safe-area-inset-bottom, 0px));
    z-index: 30;
    width: 56px;
    height: 56px;
    border-radius: var(--ed-radius-full);
    background: var(--ed-primary);
    color: var(--ed-on-primary);
    box-shadow: var(--ed-shadow-fab);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: transform var(--ed-dur-state) ease-out, opacity var(--ed-dur-state) ease-out;
  }

  .ed-fab:hover:not(:disabled) {
    opacity: 0.95;
  }

  .ed-fab:active:not(:disabled) {
    transform: scale(0.94);
  }

  .ed-fab svg {
    width: 24px;
    height: 24px;
  }

  /* ---- Estado vacío ---- */
  .ed-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 36px 24px;
    gap: 10px;
  }

  .ed-empty-icon {
    width: 56px;
    height: 56px;
    border-radius: var(--ed-radius-full);
    background: var(--ed-surface-container);
    color: var(--ed-primary);
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 4px;
  }

  .ed-empty-icon svg {
    width: 26px;
    height: 26px;
  }

  .ed-empty p {
    margin: 0;
    max-width: 260px;
    color: var(--ed-on-surface-variant);
    font-size: 13.5px;
    line-height: 19px;
  }

  /* ---- Animación sutil ---- */
  @keyframes edFadeInUp {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .animate-in {
    animation: edFadeInUp var(--ed-dur-enter) var(--ed-ease) both;
  }

  /* ---- Scroll horizontal discreto ---- */
  .scroll-row {
    display: flex;
    align-items: center;
    gap: 6px;
    overflow-x: auto;
    padding-bottom: 2px;
    scrollbar-width: none;
  }

  .scroll-row::-webkit-scrollbar {
    display: none;
  }

  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
    }
  }
`;
