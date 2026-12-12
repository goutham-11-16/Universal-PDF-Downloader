(() => {
  const items = [];
  const seenUrls = new Set();

  function addItem(item) {
    const key = `${item.type}:${item.pdfUrl || item.viewUrl}`;
    if (seenUrls.has(key)) return;
    seenUrls.add(key);
    items.push(item);
  }

  function extractPdfFromViewerSrc(rawSrc) {
    if (!rawSrc) return null;
    const trimmed = rawSrc.trim();

    // Pattern 1: laraview/#https://... or viewer.html#https://...
    const hashIdx = trimmed.indexOf('#');
    if (hashIdx !== -1) {
      const afterHash = trimmed.slice(hashIdx + 1).trim();
      if (/^https?:\/\//i.test(afterHash) || afterHash.startsWith('/')) {
        try {
          return new URL(afterHash, location.href).toString();
        } catch {
          // ignore
        }
      }
    }

    // Pattern 2: PDF.js ?file=...
    try {
      const parsed = new URL(trimmed, location.href);
      const fileParam = parsed.searchParams.get('file');
      if (fileParam) {
        return new URL(fileParam, location.href).toString();
      }
    } catch {
      // ignore
    }

    // Pattern 3: direct .pdf or /markspdf/
    if (/\.pdf(\?|#|$)/i.test(trimmed) || /\/markspdf\//i.test(trimmed)) {
      try {
        return new URL(trimmed, location.href).toString();
      } catch {
        // ignore
      }
    }

    return null;
  }

  function guessFilename(url, fallbackTitle) {
    if (fallbackTitle) {
      return (
        fallbackTitle
          .replace(/[^a-zA-Z0-9._-]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 100) + '.pdf'
      );
    }
    try {
      const u = new URL(url);
      const last = u.pathname.split('/').filter(Boolean).pop() || 'document';
      const clean = last.replace(/[^a-zA-Z0-9._-]+/g, '_');
      return clean.toLowerCase().endsWith('.pdf') ? clean : `${clean}.pdf`;
    } catch {
      return 'document.pdf';
    }
  }

  // 1. Current page itself is a PDF
  if (
    document.contentType === 'application/pdf' ||
    /\.pdf(\?|#|$)/i.test(location.href)
  ) {
    addItem({
      id: `direct-${items.length}`,
      type: 'pdf',
      title: document.title || 'Current PDF Document',
      subtitle: location.href,
      pdfUrl: location.href,
      refererUrl: location.href,
      filename: guessFilename(location.href, document.title),
    });
  }

  // 2. Embedded viewers (iframe, embed, object) including #pdfviewer / laraview
  document.querySelectorAll('iframe, embed, object').forEach((el) => {
    const raw = el.getAttribute('src') || el.getAttribute('data') || '';
    const typeAttr = (el.getAttribute('type') || '').toLowerCase();
    let pdfUrl = extractPdfFromViewerSrc(raw);

    if (!pdfUrl && typeAttr === 'application/pdf' && raw) {
      try {
        pdfUrl = new URL(raw, location.href).toString();
      } catch {
        pdfUrl = null;
      }
    }

    if (pdfUrl) {
      let viewerUrl = raw;
      try {
        viewerUrl = new URL(raw, location.href).toString();
      } catch {
        // ignore
      }
      addItem({
        id: `embed-${items.length}`,
        type: 'pdf',
        title: el.getAttribute('title') || document.title || 'Embedded PDF',
        subtitle: pdfUrl,
        pdfUrl,
        refererUrl: viewerUrl,
        filename: guessFilename(pdfUrl, document.title),
      });
    }
  });

  // 3. KARE SIS Exam Papers table rows (/marksview/<courseCode>)
  document.querySelectorAll('table tbody tr').forEach((row) => {
    const tds = row.querySelectorAll('td');
    const link = row.querySelector('a[href*="/marksview/"]');
    if (!link) return;

    const viewUrl = new URL(link.getAttribute('href'), location.href).toString();
    const sno = tds[0] ? tds[0].textContent.trim() : '';
    const courseCode = tds[2]
      ? tds[2].textContent.trim()
      : viewUrl.split('/').pop();
    const courseName = tds[3] ? tds[3].textContent.trim() : 'Exam Paper';

    addItem({
      id: `sis-${courseCode}-${items.length}`,
      type: 'sis_paper',
      title: `${courseCode} — ${courseName}`,
      subtitle: sno ? `Paper #${sno}` : viewUrl,
      viewUrl,
      refererUrl: location.href,
      filename: guessFilename(viewUrl, `${courseCode}_${courseName}`),
    });
  });

  // 4. Direct PDF links on any website
  document.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href') || '';
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;

    let absUrl;
    try {
      absUrl = new URL(href, location.href).toString();
    } catch {
      return;
    }

    const isPdfLink =
      /\.pdf(\?|#|$)/i.test(absUrl) ||
      /\/markspdf\//i.test(absUrl) ||
      (a.hasAttribute('download') && /pdf/i.test(absUrl));

    if (isPdfLink) {
      const label = a.textContent.replace(/\s+/g, ' ').trim();
      addItem({
        id: `link-${items.length}`,
        type: 'pdf',
        title: label || guessFilename(absUrl),
        subtitle: absUrl,
        pdfUrl: absUrl,
        refererUrl: location.href,
        filename: guessFilename(absUrl, label),
      });
    }
  });

  return {
    pageUrl: location.href,
    pageTitle: document.title,
    items,
  };
})();
