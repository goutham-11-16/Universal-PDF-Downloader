# Universal PDF Downloader

A Manifest V3 browser extension for **Microsoft Edge**, **Brave**, and **Google Chrome** that detects PDFs and embedded PDF viewers on any web page, waits for each PDF to load 100% and pass integrity verification, and saves it cleanly to your Downloads folder.

## Features

- **Universal PDF Detection**: Finds direct `.pdf` links, embedded PDF viewers (`iframe`, `embed`, `object`, PDF.js `?file=...`, and hash-routed viewers), and document tables on the active tab.
- **Guaranteed Full Load Before Saving**: Streams each PDF using your active browser session, tracks live byte/percentage progress, and verifies `Content-Length`, `%PDF-` header, and `%%EOF` trailer before triggering the download.
- **Batch or Single Download**: Click **Load & Save** for an individual PDF or **Load & Download All** to queue all detected PDFs on the page.
- **100% Local & Private**: Runs entirely in your browser with no external servers, analytics, or data collection.

## Installation (Developer Mode)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/goutham-11-16/Universal-PDF-Downloader.git
   ```
2. Open your browser's extensions page:
   - **Microsoft Edge:** `edge://extensions`
   - **Brave:** `brave://extensions`
   - **Google Chrome:** `chrome://extensions`
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the cloned `Universal-PDF-Downloader` folder.

## Project Structure

```
.
├── manifest.json       # Manifest V3 configuration
├── background.js       # Service worker: resolves viewers, verifies full PDF streams, saves files
├── content.js          # On-demand page scanner for PDF links & embedded viewers
├── popup.html          # Extension popup UI
├── popup.css           # Popup styles
├── popup.js            # Popup controller & progress polling
├── icons/              # Extension icons (16x16, 48x48, 128x128)
├── store-assets/       # Microsoft Edge Add-ons Store logo & promotional tile
└── STORE_LISTING.md    # Microsoft Edge Add-ons Store submission notes
```

## Packaging for Microsoft Edge Add-ons

Zip the extension files (with `manifest.json` at the root of the archive, excluding `store-assets/`, `README.md`, and `STORE_LISTING.md` if desired) and upload to Microsoft Partner Center.
