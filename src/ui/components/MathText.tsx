// 3-Stage Safe Math + HTML Rendering Pipeline
// Stage 1: Protect $$...$$ and $...$ math tokens (preserves <, > inequalities)
// Stage 2: Pure-TS whitelist HTML sanitizer (zero XSS)
// Stage 3: KaTeX renderToString restoration + optional interactive <mark> cloze masking

import { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import { prepareSafeMathHtml, restoreMathTokens } from '../../domain/sanitize';

/**
 * Pure 3-stage pipeline usable in both UI components and unit tests.
 */
export function renderSafeMathHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  const { sanitizedHtml, tokens } = prepareSafeMathHtml(rawHtml);
  if (tokens.length === 0) {
    return sanitizedHtml;
  }

  return restoreMathTokens(sanitizedHtml, tokens, (token) => {
    try {
      return katex.renderToString(token.expression, {
        displayMode: token.displayMode,
        throwOnError: false,
        strict: false,
        trust: false,
      });
    } catch {
      return token.expression
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    }
  });
}

export interface MathTextProps {
  html: string;
  as?: 'div' | 'span';
  inline?: boolean;
  className?: string;
  /** Enables interactive tap-to-reveal masking on <mark> elements (LectureScreen) */
  clozeMode?: boolean;
  /** Reveals all <mark> elements at once when clozeMode is enabled */
  clozeRevealedAll?: boolean;
  /** Changing this key resets individual tap-revealed states (e.g. card_id) */
  clozeResetKey?: string | number;
  /** Callback fired when cloze counts initialize or user toggles a mask */
  onClozeStateChange?: (state: { revealedCount: number; totalCount: number }) => void;
}

export function MathText({
  html,
  as,
  inline = false,
  className = '',
  clozeMode = false,
  clozeRevealedAll = false,
  clozeResetKey,
  onClozeStateChange,
}: MathTextProps) {
  const containerRef = useRef<HTMLDivElement | HTMLSpanElement | null>(null);
  const [revealedIndices, setRevealedIndices] = useState<ReadonlySet<number>>(() => new Set());

  const renderedHtml = useMemo(() => renderSafeMathHtml(html), [html]);

  // Reset per-item reveals when card/content resets or clozeMode turns off
  useEffect(() => {
    setRevealedIndices(new Set());
  }, [clozeResetKey, clozeMode, html]);

  // Synchronize <mark> interactive cloze attributes in DOM
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const marks = Array.from(el.querySelectorAll('mark'));
    if (!clozeMode) {
      for (const mark of marks) {
        mark.removeAttribute('data-cloze-interactive');
        mark.removeAttribute('data-cloze-masked');
        mark.removeAttribute('data-cloze-revealed');
        mark.removeAttribute('data-cloze-index');
        mark.removeAttribute('role');
        mark.removeAttribute('tabindex');
        mark.removeAttribute('aria-pressed');
        mark.removeAttribute('aria-label');
      }
      onClozeStateChange?.({ revealedCount: marks.length, totalCount: marks.length });
      return;
    }

    let revealedCount = 0;
    marks.forEach((mark, index) => {
      const isRevealed = clozeRevealedAll || revealedIndices.has(index);
      if (isRevealed) revealedCount += 1;

      mark.setAttribute('data-cloze-interactive', 'true');
      mark.setAttribute('data-cloze-index', String(index));
      mark.setAttribute('role', 'button');
      mark.setAttribute('tabindex', '0');
      mark.setAttribute('aria-pressed', isRevealed ? 'true' : 'false');
      mark.setAttribute(
        'aria-label',
        isRevealed ? '伏せ字を表示中（タップで再マスク）' : '伏せ字（タップで表示）',
      );

      if (isRevealed) {
        mark.removeAttribute('data-cloze-masked');
        mark.setAttribute('data-cloze-revealed', 'true');
      } else {
        mark.setAttribute('data-cloze-masked', 'true');
        mark.removeAttribute('data-cloze-revealed');
      }
    });

    onClozeStateChange?.({ revealedCount, totalCount: marks.length });
  }, [renderedHtml, clozeMode, clozeRevealedAll, revealedIndices, onClozeStateChange]);

  const handleToggleMark = (target: EventTarget | null) => {
    if (!clozeMode || !(target instanceof Element)) return;
    const markEl = target.closest('mark[data-cloze-interactive="true"]');
    if (!markEl) return;
    const idxAttr = markEl.getAttribute('data-cloze-index');
    if (idxAttr === null) return;
    const idx = Number(idxAttr);
    if (!Number.isInteger(idx)) return;

    setRevealedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  };

  const handleClick = (e: React.MouseEvent) => {
    if (!clozeMode) return;
    handleToggleMark(e.target);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!clozeMode) return;
    if (e.key === 'Enter' || e.key === ' ') {
      const target = e.target;
      if (target instanceof Element && target.closest('mark[data-cloze-interactive="true"]')) {
        e.preventDefault();
        handleToggleMark(target);
      }
    }
  };

  const tag = as ?? (inline ? 'span' : 'div');
  const baseClass = inline
    ? `math-content inline max-w-full ${className}`
    : `math-content min-w-0 max-w-full ${className}`;

  if (tag === 'span') {
    return (
      <span
        ref={containerRef as React.RefObject<HTMLSpanElement | null>}
        className={baseClass}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    );
  }

  return (
    <div
      ref={containerRef as React.RefObject<HTMLDivElement | null>}
      className={baseClass}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      dangerouslySetInnerHTML={{ __html: renderedHtml }}
    />
  );
}
