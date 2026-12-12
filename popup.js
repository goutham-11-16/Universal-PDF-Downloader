const pageInfoEl = document.getElementById('pageInfo');
const toolbarEl = document.getElementById('toolbar');
const summaryTextEl = document.getElementById('summaryText');
const downloadAllBtn = document.getElementById('downloadAllBtn');
const rescanBtn = document.getElementById('rescanBtn');
const statusMsgEl = document.getElementById('statusMsg');
const itemsListEl = document.getElementById('itemsList');

let activeTabId = null;
let detectedItems = [];
let jobsMap = {};
let pollTimer = null;

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderItems() {
  if (detectedItems.length === 0) {
    toolbarEl.classList.add('hidden');
    itemsListEl.innerHTML = '';
    statusMsgEl.classList.remove('hidden');
    statusMsgEl.textContent =
      'No PDFs or exam papers detected on this page. Open a page with PDF links, an embedded PDF viewer, or KARE SIS /papers.';
    return;
  }

  statusMsgEl.classList.add('hidden');
  toolbarEl.classList.remove('hidden');

  const readyCount = detectedItems.filter(
    (item) => jobsMap[item.id]?.status === 'ready'
  ).length;
  summaryTextEl.textContent = `${detectedItems.length} PDF${
    detectedItems.length === 1 ? '' : 's'
  } found (${readyCount} loaded)`;

  itemsListEl.innerHTML = detectedItems
    .map((item) => {
      const job = jobsMap[item.id];
      const status = job?.status || 'idle';

      let btnHtml = '';
      if (status === 'ready') {
        btnHtml = `<button class="btn btn-success btn-sm action-btn" data-id="${escapeHtml(
          item.id
        )}" type="button">Save Again</button>`;
      } else if (status === 'resolving' || status === 'downloading') {
        btnHtml = `<button class="btn btn-secondary btn-sm" type="button" disabled>Loading...</button>`;
      } else {
        const label = status === 'error' ? 'Retry' : 'Load & Save';
        btnHtml = `<button class="btn btn-primary btn-sm action-btn" data-id="${escapeHtml(
          item.id
        )}" type="button">${label}</button>`;
      }

      let progressHtml = '';
      if (status === 'resolving') {
        progressHtml = `
          <div class="progress-wrap"><div class="progress-bar" style="width: 15%"></div></div>
          <div class="status-line">Finding PDF URL...</div>
        `;
      } else if (status === 'downloading') {
        const pct = job.percent > 0 ? job.percent : 25;
        const sizeLabel =
          job.totalBytes > 0
            ? `${formatBytes(job.loadedBytes)} / ${formatBytes(job.totalBytes)} (${job.percent}%)`
            : `${formatBytes(job.loadedBytes)} loaded...`;
        progressHtml = `
          <div class="progress-wrap"><div class="progress-bar" style="width: ${pct}%"></div></div>
          <div class="status-line">Loading full PDF: ${escapeHtml(sizeLabel)}</div>
        `;
      } else if (status === 'ready') {
        progressHtml = `<div class="status-line status-ready">Fully loaded &amp; verified (${escapeHtml(
          formatBytes(job.sizeBytes)
        )})</div>`;
      } else if (status === 'error') {
        progressHtml = `<div class="status-line status-error">${escapeHtml(
          job.error || 'Failed to load PDF'
        )}</div>`;
      }

      return `
        <li class="item-card">
          <div class="item-top">
            <div style="min-width: 0;">
              <div class="item-title">${escapeHtml(item.title)}</div>
              <div class="item-sub">${escapeHtml(item.subtitle)}</div>
            </div>
            ${btnHtml}
          </div>
          ${progressHtml}
        </li>
      `;
    })
    .join('');

  const anyLoading = detectedItems.some((item) => {
    const st = jobsMap[item.id]?.status;
    return st === 'resolving' || st === 'downloading';
  });

  if (anyLoading && !pollTimer) {
    pollTimer = setInterval(syncJobs, 400);
  } else if (!anyLoading && pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

async function syncJobs() {
  if (activeTabId === null) return;
  const res = await chrome.runtime.sendMessage({
    type: 'GET_JOBS',
    tabId: activeTabId,
  });
  jobsMap = res?.jobs || {};
  renderItems();
}

async function scanActiveTab() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || tab.id === undefined) {
    pageInfoEl.textContent = 'No active tab';
    return;
  }

  activeTabId = tab.id;
  pageInfoEl.textContent = tab.url || tab.title || 'Current tab';

  if (!tab.url || /^(edge|chrome|about|extension):/i.test(tab.url)) {
    detectedItems = [];
    toolbarEl.classList.add('hidden');
    itemsListEl.innerHTML = '';
    statusMsgEl.classList.remove('hidden');
    statusMsgEl.textContent = 'Cannot scan browser internal pages.';
    return;
  }

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: activeTabId },
      files: ['content.js'],
    });
    const payload = results?.[0]?.result;
    detectedItems = payload?.items || [];
    await syncJobs();
  } catch (err) {
    detectedItems = [];
    toolbarEl.classList.add('hidden');
    itemsListEl.innerHTML = '';
    statusMsgEl.classList.remove('hidden');
    statusMsgEl.textContent = `Could not scan this page: ${err.message}`;
  }
}

itemsListEl.addEventListener('click', async (e) => {
  const btn = e.target.closest('.action-btn');
  if (!btn || activeTabId === null) return;

  const id = btn.getAttribute('data-id');
  const item = detectedItems.find((x) => x.id === id);
  if (!item) return;

  await chrome.runtime.sendMessage({
    type: 'LOAD_AND_DOWNLOAD',
    tabId: activeTabId,
    item,
    autoDownload: true,
  });
  await syncJobs();
  if (!pollTimer) {
    pollTimer = setInterval(syncJobs, 400);
  }
});

downloadAllBtn.addEventListener('click', async () => {
  if (activeTabId === null || detectedItems.length === 0) return;

  await chrome.runtime.sendMessage({
    type: 'LOAD_ALL',
    tabId: activeTabId,
    items: detectedItems,
    autoDownload: true,
  });
  await syncJobs();
  if (!pollTimer) {
    pollTimer = setInterval(syncJobs, 400);
  }
});

rescanBtn.addEventListener('click', scanActiveTab);

scanActiveTab();
