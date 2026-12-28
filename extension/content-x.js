'use strict';

(() => {
  const MAX_WAIT_MS = 25_000;
  const POLL_INTERVAL_MS = 350;
  let injected = false;

  function base64ToFile(item, index) {
    const binary = atob(item.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const mimeType = item.mimeType || 'image/png';
    const filename = item.filename || `mezon-image-${index + 1}.png`;
    return new File([bytes], filename, { type: mimeType });
  }

  function findComposerFileInput() {
    return (
      document.querySelector('input[data-testid="fileInput"]') ||
      document.querySelector('input[type="file"][accept*="image"]')
    );
  }

  function showToast(text) {
    const existing = document.getElementById('mezon-x-sync-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'mezon-x-sync-toast';
    toast.textContent = text;
    Object.assign(toast.style, {
      position: 'fixed',
      right: '20px',
      bottom: '20px',
      zIndex: '2147483647',
      background: '#0f172a',
      color: '#f8fafc',
      border: '1px solid rgba(56, 189, 248, 0.45)',
      borderRadius: '10px',
      padding: '10px 14px',
      fontSize: '13px',
      fontWeight: '600',
      fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      boxShadow: '0 10px 28px rgba(0, 0, 0, 0.35)',
    });
    document.body?.appendChild(toast);
    setTimeout(() => toast.remove(), 4500);
  }

  function attachFilesToInput(fileInput, rawFiles) {
    const dt = new DataTransfer();
    rawFiles.forEach((item, idx) => {
      dt.items.add(base64ToFile(item, idx));
    });
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('input', { bubbles: true }));
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function waitForComposerAndAttach(rawFiles) {
    if (injected || !Array.isArray(rawFiles) || rawFiles.length === 0) return;

    const tryAttach = () => {
      if (injected) return true;
      const fileInput = findComposerFileInput();
      if (!fileInput) return false;

      injected = true;
      try {
        attachFilesToInput(fileInput, rawFiles);
        chrome.runtime.sendMessage({ action: 'MEZON_X_COMPOSER_CONSUMED' });
        showToast(`Mezon → X Sync: Đã tự động đính kèm ${rawFiles.length} ảnh.`);
      } catch (err) {
        injected = false;
        console.warn('[Mezon → X Sync Extension] Failed to attach images:', err);
      }
      return true;
    };

    if (tryAttach()) return;

    const observer = new MutationObserver(() => {
      if (tryAttach()) {
        observer.disconnect();
        clearInterval(poller);
      }
    });

    if (document.documentElement) {
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }

    const startedAt = Date.now();
    const poller = setInterval(() => {
      if (tryAttach() || Date.now() - startedAt > MAX_WAIT_MS) {
        observer.disconnect();
        clearInterval(poller);
      }
    }, POLL_INTERVAL_MS);
  }

  function checkPendingFiles() {
    if (injected) return;
    chrome.runtime.sendMessage({ action: 'MEZON_X_COMPOSER_PEEK' }, (response) => {
      if (chrome.runtime.lastError) return;
      if (response?.hasFiles && Array.isArray(response.files) && response.files.length > 0) {
        waitForComposerAndAttach(response.files);
      }
    });
  }

  checkPendingFiles();
})();
