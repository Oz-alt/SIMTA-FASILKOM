import { useEffect, useRef } from 'react';

const DEFAULT_PRINT_TITLE = 'Dokumen Akademik';
let activeOriginalTitle = null;

/**
 * Sanitize a print document title so browsers propose a clean, OS-safe
 * filename when saving to PDF without trailing dots or invalid characters.
 *
 * @param {string} rawTitle
 * @param {string} [fallback]
 * @returns {string}
 */
export function buildPrintDocumentTitle(rawTitle, fallback = DEFAULT_PRINT_TITLE) {
  const cleaned = String(rawTitle || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.-]+|[.-]+$/g, '')
    .trim();

  return cleaned || fallback;
}

function applyTemporaryPrintTitle(rawTitle, fallback) {
  if (typeof document === 'undefined') {
    return;
  }

  const targetTitle = buildPrintDocumentTitle(rawTitle, fallback);
  if (activeOriginalTitle === null && document.title !== targetTitle) {
    activeOriginalTitle = document.title;
  }
  document.title = targetTitle;
}

function restoreOriginalPrintTitle() {
  if (typeof document === 'undefined') {
    return;
  }

  if (activeOriginalTitle !== null) {
    document.title = activeOriginalTitle;
    activeOriginalTitle = null;
  }
}

/**
 * Synchronize `document.title` around browser `beforeprint`/`afterprint` events
 * so native Ctrl+P or browser menu prints also receive the document-specific title.
 *
 * @param {string} printTitle
 * @param {string} [fallback]
 */
export function usePrintDocumentTitle(printTitle, fallback = DEFAULT_PRINT_TITLE) {
  const titleRef = useRef(printTitle);
  titleRef.current = printTitle;

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }

    const handleBeforePrint = () => {
      applyTemporaryPrintTitle(titleRef.current, fallback);
    };

    const handleAfterPrint = () => {
      restoreOriginalPrintTitle();
    };

    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);

    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
      restoreOriginalPrintTitle();
    };
  }, [fallback]);
}

/**
 * Open the browser print dialog with a dedicated document title so "Save as PDF"
 * proposes a unique filename per document, then restore the tab title afterwards.
 *
 * @param {string} printTitle
 * @param {string} [fallback]
 */
export function printDocumentWithTitle(printTitle, fallback = DEFAULT_PRINT_TITLE) {
  if (typeof window === 'undefined') {
    return;
  }

  applyTemporaryPrintTitle(printTitle, fallback);

  const handleAfterPrint = () => {
    window.removeEventListener('afterprint', handleAfterPrint);
    restoreOriginalPrintTitle();
  };

  window.addEventListener('afterprint', handleAfterPrint);
  window.print();
}
