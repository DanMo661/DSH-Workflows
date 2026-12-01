'use strict';
// Names of every `--dsw-alias-*` token DSH 0.2.2-rc.5 declares on <body> (design-platform.css, light and
// dark sheets). The stylesheet guard in locale.test.js refuses any other `--dsw-alias-*` spelling, so a
// typo cannot silently resolve to nothing. Names only; values belong to the Host.
module.exports = [
  'bg-base', 'bg-document-preview', 'bg-document-selection', 'label-document-preview',
  'bg-layer-1', 'bg-layer-2', 'bg-layer-3', 'bg-mask-1', 'bg-mask-2', 'bg-mask-3', 'bg-mask-photo', 'bg-mask-drop',
  'bg-module-platform', 'bg-multi-select', 'bg-overlay', 'bg-skeleton',
  'border-inverted2', 'border-inverted', 'border-l1', 'border-l2-darkmode-thin', 'border-l2', 'border-l3', 'border-l4', 'border-selected',
  'brand-primary-invert', 'brand-primary-new-colorprimary-new-color', 'brand-primary', 'brand-text',
  'button-contrast-fill', 'button-elevated-fill', 'button-floating-fill', 'button-floating-hover', 'button-ghost-active-border',
  'button-ghost-active-fill', 'button-ghost-active-hover', 'button-info-fill', 'button-info-hover', 'button-primary-dimmed',
  'button-primary-fill', 'button-primary-hover', 'button-tool-bar-fill-invisible', 'button-tool-bar-fill', 'button-tool-bar-hover',
  'card-fill', 'card-fill-hover', 'card-tile-fill',
  'chart-messages', 'chart-system', 'chart-tools',
  'hovercard-bg', 'hovercard-label-primary', 'hovercard-label-secondary', 'hovercard-label-tertiary', 'hovercard-state-done', 'hovercard-state-error',
  'illustration-background', 'illustration-backing', 'illustration-detail', 'illustration-inset', 'illustration-shadow', 'illustration-surface',
  'interactive-bg-active', 'interactive-bg-hover-accent', 'interactive-bg-hover-danger', 'interactive-bg-hover-solid', 'interactive-bg-hover',
  'json-tree-hover', 'json-tree-icon', 'json-tree-keyword', 'json-tree-number', 'json-tree-property', 'json-tree-punctuation', 'json-tree-string',
  'label-caption', 'label-deep-diving', 'label-deep-diving-shimmer', 'label-dimmed', 'label-on-color', 'label-primary-bluish',
  'label-primary-dimmed', 'label-primary-foreground', 'label-primary-inverted', 'label-primary', 'label-secondary', 'label-shimmer', 'label-tertiary',
  'link', 'markdown-citation', 'markdown-code-block-banner', 'markdown-code-block', 'markdown-code-segment-selected',
  'markdown-code-segment-unselected', 'markdown-inline-code', 'markdown-placeholder', 'markdown-tag',
  'scrollbar-bg-l1', 'scrollbar-bg-l2', 'scrollbar-hover-l1', 'scrollbar-hover-l2',
  'state-business-primary', 'state-business-tertiary',
  'code-diff-added', 'code-diff-deleted', 'file-diff-added-bg', 'file-diff-added-gutter', 'file-diff-added-marker',
  'file-diff-deleted-bg', 'file-diff-deleted-gutter', 'file-diff-deleted-marker',
  'state-done-primary', 'state-error-primary', 'state-error-secondary', 'state-idle-primary', 'state-success-primary',
  'state-success-secondary', 'state-success-tertiary', 'state-warn-label', 'state-warn-primary', 'state-warn-secondary', 'state-warn-tertiary',
  'switch-thumb', 'toast-action', 'toast-bg', 'toast-label', 'tooltip-bg', 'tooltip-key-bg', 'tooltip-label', 'trajectory-accent',
  'turn-trigger-bg', 'turn-trigger-bg-hover',
  // Declared in base.css on <body>.
  'settings-card-fill', 'settings-card-stroke',
].map((name) => '--dsw-alias-' + name);
