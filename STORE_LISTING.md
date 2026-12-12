# Microsoft Edge Add-ons Store Submission Guide

## Package File
Upload `universal-pdf-downloader-edge.zip` (generated from `edge-extension/` with `manifest.json` at the archive root) to [Microsoft Partner Center — Edge Add-ons](https://partner.microsoft.com/dashboard/microsoftedge/overview).

## Store Listing Details
- **Extension Name:** Universal PDF Downloader
- **Category:** Productivity
- **Short Description:** Detect PDFs and embedded PDF viewers on any page, wait for 100% full load & verification, then download.
- **Privacy:** This extension runs 100% locally in your browser. It does not collect, store, or transmit any personal data, credentials, or browsing history to any external server.

## Permission Justifications (for Store Review)
- `activeTab` & `scripting`: Used only when the user clicks the extension icon to scan the active tab for PDF links, embedded PDF viewers (`iframe`/`embed`/`object`), and exam paper tables.
- `downloads`: Used to save the fully loaded and verified PDF file to the user's Downloads folder.
- `storage`: Reserved for local extension state.
- `<all_urls>` host permission: Allows the extension's service worker to fetch and verify cross-origin PDFs embedded or linked on the user's current page using their active browser session before saving.

## Local Testing in Microsoft Edge
1. Open `edge://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select the repository root folder.
