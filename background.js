// Background service worker for Universal PDF & KARE SIS Paper Downloader
// Handles resolving viewer URLs, streaming full PDFs with verification, and triggering downloads.

const jobsByTab = new Map(); // tabId -> Map<itemId, jobState>

function getTabJobs(tabId) {
  if (!jobsByTab.has(tabId)) {
    jobsByTab.set(tabId, new Map());
  }
  return jobsByTab.get(tabId);
}

function uint8ToBase64(bytes) {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, sub);
  }
  return btoa(binary);
}

function extractPdfUrlFromHtml(html, baseUrl) {
  // Match <iframe id="pdfviewer" ... src="..."> in any attribute order
  const iframeMatch = html.match(/<iframe\b[^>]*\bid=["']pdfviewer["'][^>]*>/i);
  if (!iframeMatch) {
    throw new Error('Could not find #pdfviewer iframe on the paper page.');
  }

  const srcMatch = iframeMatch[0].match(/\bsrc\s*=\s*["']([^"']+)["']/i);
  if (!srcMatch || !srcMatch[1]) {
    throw new Error('Could not find src attribute on #pdfviewer iframe.');
  }

  const trimmedSrc = srcMatch[1].trim();
  const hashIdx = trimmedSrc.indexOf('#');
  const rawPdfUrl =
    hashIdx !== -1 ? trimmedSrc.slice(hashIdx + 1).trim() : trimmedSrc;

  if (!rawPdfUrl) {
    throw new Error('PDF URL inside #pdfviewer iframe was empty.');
  }

  return {
    iframeSrc: trimmedSrc,
    pdfUrl: new URL(rawPdfUrl, baseUrl).toString(),
  };
}

async function fetchAndVerifyFullPdf(pdfUrl, refererUrl, onProgress) {
  const res = await fetch(pdfUrl, {
    credentials: 'include',
    headers: {
      Accept: 'application/pdf,application/octet-stream,*/*;q=0.8',
      ...(refererUrl ? { Referer: refererUrl } : {}),
    },
  });

  if (!res.ok) {
    throw new Error(`Server returned HTTP ${res.status} while loading PDF.`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const totalBytes = Number(res.headers.get('content-length')) || 0;

  if (!res.body) {
    const ab = await res.arrayBuffer();
    const bytes = new Uint8Array(ab);
    verifyPdfBytes(bytes, totalBytes, contentType);
    onProgress({ loadedBytes: bytes.length, totalBytes: totalBytes || bytes.length, percent: 100 });
    return bytes;
  }

  const reader = res.body.getReader();
  const chunks = [];
  let loadedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loadedBytes += value.length;
      const percent =
        totalBytes > 0
          ? Math.min(99, Math.floor((loadedBytes / totalBytes) * 100))
          : null;
      onProgress({ loadedBytes, totalBytes, percent });
    }
  }

  const bytes = new Uint8Array(loadedBytes);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }

  verifyPdfBytes(bytes, totalBytes, contentType);
  onProgress({
    loadedBytes: bytes.length,
    totalBytes: totalBytes || bytes.length,
    percent: 100,
  });

  return bytes;
}

function verifyPdfBytes(bytes, totalBytes, contentType) {
  if (bytes.length === 0) {
    throw new Error('Downloaded PDF is empty (0 bytes).');
  }
  if (totalBytes > 0 && bytes.length !== totalBytes) {
    throw new Error(
      `Incomplete PDF download: received ${bytes.length} of ${totalBytes} bytes.`
    );
  }

  const decoder = new TextDecoder('ascii');
  const header = decoder.decode(bytes.subarray(0, 5));
  if (header !== '%PDF-') {
    if (contentType.includes('text/html')) {
      throw new Error('Server returned HTML instead of a PDF (please make sure you are logged in).');
    }
    throw new Error('Downloaded file is not a valid PDF (missing %PDF- header).');
  }

  const tail = decoder.decode(bytes.subarray(Math.max(0, bytes.length - 1024)));
  if (!tail.includes('%%EOF')) {
    throw new Error('PDF appears truncated (missing %%EOF marker).');
  }
}

async function triggerBrowserDownload(bytes, filename) {
  const base64 = uint8ToBase64(bytes);
  const dataUrl = `data:application/pdf;base64,${base64}`;
  return new Promise((resolve, reject) => {
    chrome.downloads.download(
      {
        url: dataUrl,
        filename,
        saveAs: false,
      },
      (downloadId) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(downloadId);
        }
      }
    );
  });
}

async function processItem(tabId, item, autoDownload = true) {
  const jobs = getTabJobs(tabId);
  const existing = jobs.get(item.id);
  if (existing && (existing.status === 'resolving' || existing.status === 'downloading')) {
    return;
  }
  if (existing && existing.status === 'ready' && existing.bytes) {
    if (autoDownload) {
      await triggerBrowserDownload(existing.bytes, item.filename);
    }
    return;
  }

  const job = {
    id: item.id,
    status: 'resolving',
    loadedBytes: 0,
    totalBytes: 0,
    percent: 0,
    sizeBytes: 0,
    error: null,
    bytes: null,
  };
  jobs.set(item.id, job);

  try {
    let pdfUrl = item.pdfUrl;
    let refererUrl = item.refererUrl;

    if (item.type === 'sis_paper') {
      const pageRes = await fetch(item.viewUrl, {
        credentials: 'include',
        headers: refererUrl ? { Referer: refererUrl } : {},
      });
      if (!pageRes.ok) {
        throw new Error(`Failed to open paper page (HTTP ${pageRes.status}).`);
      }
      const html = await pageRes.text();
      const extracted = extractPdfUrlFromHtml(html, item.viewUrl);
      pdfUrl = extracted.pdfUrl;
      refererUrl = extracted.iframeSrc;
    }

    job.status = 'downloading';
    const bytes = await fetchAndVerifyFullPdf(
      pdfUrl,
      refererUrl,
      ({ loadedBytes, totalBytes, percent }) => {
        job.loadedBytes = loadedBytes;
        job.totalBytes = totalBytes;
        job.percent = percent !== null ? percent : 0;
      }
    );

    job.bytes = bytes;
    job.sizeBytes = bytes.length;
    job.loadedBytes = bytes.length;
    job.totalBytes = job.totalBytes || bytes.length;
    job.percent = 100;
    job.status = 'ready';

    if (autoDownload) {
      await triggerBrowserDownload(bytes, item.filename);
    }
  } catch (err) {
    job.status = 'error';
    job.error = err.message || 'Failed to load PDF.';
    job.bytes = null;
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  jobsByTab.delete(tabId);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'GET_JOBS') {
    const jobs = getTabJobs(msg.tabId);
    const serialized = {};
    for (const [id, job] of jobs.entries()) {
      serialized[id] = {
        id: job.id,
        status: job.status,
        loadedBytes: job.loadedBytes,
        totalBytes: job.totalBytes,
        percent: job.percent,
        sizeBytes: job.sizeBytes,
        error: job.error,
      };
    }
    sendResponse({ jobs: serialized });
    return;
  }

  if (msg.type === 'LOAD_AND_DOWNLOAD') {
    processItem(msg.tabId, msg.item, msg.autoDownload !== false);
    sendResponse({ started: true });
    return;
  }

  if (msg.type === 'LOAD_ALL') {
    (async () => {
      const queue = [...(msg.items || [])];
      const concurrency = 2;
      async function worker() {
        while (queue.length > 0) {
          const next = queue.shift();
          if (next) {
            await processItem(msg.tabId, next, msg.autoDownload !== false);
          }
        }
      }
      await Promise.all(
        Array.from({ length: Math.min(concurrency, queue.length || 1) }, worker)
      );
    })();
    sendResponse({ started: true });
    return;
  }
});
