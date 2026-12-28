'use strict';

(() => {
  const MAX_WAIT_MS = 25_000;
  const POLL_INTERVAL_MS = 350;
  const HYDRATION_SETTLE_MS = 400;
  let injected = false;
  let loading = false;

  function isComposerRoute() {
    const path = window.location.pathname || '';
    return path.startsWith('/intent') || path.startsWith('/compose');
  }

  function sendRuntimeMessage(payload) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(payload, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message || 'Lỗi kết nối Extension.'));
          return;
        }
        resolve(response);
      });
    });
  }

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

  function findComposerTextarea() {
    return (
      document.querySelector('div[data-testid="tweetTextarea_0"]') ||
      document.querySelector('[role="textbox"][data-testid*="tweetTextarea"]')
    );
  }

  function hasRenderedMediaPreview() {
    return Boolean(
      document.querySelector('[data-testid="attachments"] img') ||
        document.querySelector('[data-testid="attachments"] [role="progressbar"]') ||
        document.querySelector('[aria-label="Remove media"]') ||
        document.querySelector('[aria-label*="Xóa phương tiện"]') ||
        document.querySelector('img[src^="blob:https://x.com"]') ||
        document.querySelector('img[src^="blob:https://twitter.com"]'),
    );
  }

  function showToast(text, variant = 'info') {
    const existing = document.getElementById('mezon-x-sync-toast');
    if (existing) existing.remove();

    const borderColor =
      variant === 'error'
        ? 'rgba(248, 113, 113, 0.7)'
        : variant === 'warn'
          ? 'rgba(251, 191, 36, 0.7)'
          : 'rgba(56, 189, 248, 0.5)';

    const toast = document.createElement('div');
    toast.id = 'mezon-x-sync-toast';
    toast.textContent = text;
    Object.assign(toast.style, {
      position: 'fixed',
      right: '20px',
      bottom: '20px',
      zIndex: '2147483647',
      maxWidth: '380px',
      background: '#0f172a',
      color: '#f8fafc',
      border: `1px solid ${borderColor}`,
      borderRadius: '10px',
      padding: '10px 14px',
      fontSize: '13px',
      fontWeight: '600',
      lineHeight: '1.4',
      fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      boxShadow: '0 10px 28px rgba(0, 0, 0, 0.35)',
    });
    document.body?.appendChild(toast);
    setTimeout(() => toast.remove(), 5500);
  }

  function buildDataTransfer(files) {
    const dt = new DataTransfer();
    files.forEach((file) => dt.items.add(file));
    return dt;
  }

  function attachViaFileInput(fileInput, files) {
    const dt = buildDataTransfer(files);
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files');
    if (descriptor && typeof descriptor.set === 'function') {
      descriptor.set.call(fileInput, dt.files);
    } else {
      fileInput.files = dt.files;
    }
    fileInput.dispatchEvent(new Event('input', { bubbles: true }));
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function attachViaPasteEvent(textarea, files) {
    if (!textarea) return false;
    try {
      textarea.focus();
      const dt = buildDataTransfer(files);
      const pasteEvent = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt,
      });
      textarea.dispatchEvent(pasteEvent);
      return true;
    } catch (err) {
      console.warn('[Mezon → X Sync Extension] Paste fallback failed:', err);
      return false;
    }
  }

  async function fetchAllPendingFiles(count) {
    const files = [];
    let compressedCount = 0;

    for (let i = 0; i < count; i += 1) {
      const res = await sendRuntimeMessage({ action: 'MEZON_X_COMPOSER_GET_FILE', index: i });
      if (res?.ok && res.file?.base64) {
        files.push(base64ToFile(res.file, i));
        if (res.file.compressed) compressedCount += 1;
      }
    }
    return { files, compressedCount };
  }

  function waitForComposerElements() {
    return new Promise((resolve) => {
      const check = () => {
        const fileInput = findComposerFileInput();
        const textarea = findComposerTextarea();
        if (fileInput && textarea) {
          return { fileInput, textarea };
        }
        return null;
      };

      const immediate = check();
      if (immediate) {
        resolve(immediate);
        return;
      }

      const observer = new MutationObserver(() => {
        const found = check();
        if (found) {
          observer.disconnect();
          clearInterval(poller);
          resolve(found);
        }
      });

      if (document.documentElement) {
        observer.observe(document.documentElement, { childList: true, subtree: true });
      }

      const startedAt = Date.now();
      const poller = setInterval(() => {
        const found = check();
        if (found) {
          observer.disconnect();
          clearInterval(poller);
          resolve(found);
        } else if (Date.now() - startedAt > MAX_WAIT_MS) {
          observer.disconnect();
          clearInterval(poller);
          resolve({ fileInput: findComposerFileInput(), textarea: findComposerTextarea() });
        }
      }, POLL_INTERVAL_MS);
    });
  }

  async function runAutoAttach() {
    if (injected || loading || !isComposerRoute()) return;
    loading = true;

    try {
      const meta = await sendRuntimeMessage({ action: 'MEZON_X_COMPOSER_META' });
      if (!meta?.hasFiles || !meta.count) {
        return;
      }

      const { fileInput, textarea } = await waitForComposerElements();
      if (!fileInput && !textarea) {
        showToast(
          'Mezon → X Sync: Không tìm thấy khung soạn thảo X (hãy kiểm tra đã đăng nhập X chưa).',
          'warn',
        );
        return;
      }

      // Give X's React composer a brief moment to finish attaching input/paste listeners
      await new Promise((r) => setTimeout(r, HYDRATION_SETTLE_MS));

      const { files, compressedCount } = await fetchAllPendingFiles(meta.count);
      if (files.length === 0) {
        showToast('Mezon → X Sync: Không nhận được dữ liệu ảnh từ Extension.', 'error');
        return;
      }

      injected = true;
      await sendRuntimeMessage({ action: 'MEZON_X_COMPOSER_CONSUMED' }).catch(() => undefined);

      if (fileInput) {
        attachViaFileInput(fileInput, files);
      } else {
        attachViaPasteEvent(textarea, files);
      }

      // Verify X actually rendered media preview; scale wait with batch size to avoid duplicate paste
      const verifyDelayMs = Math.min(6_000, 1_800 + files.length * 400);
      setTimeout(() => {
        if (!hasRenderedMediaPreview() && textarea) {
          attachViaPasteEvent(textarea, files);
        }
      }, verifyDelayMs);

      const compressNote =
        compressedCount > 0 ? ` (đã tự tối ưu ${compressedCount} ảnh >4.5MB cho X)` : '';
      const failNote = meta.failedCount > 0 ? ` · ${meta.failedCount} ảnh lỗi tải` : '';
      showToast(
        `Mezon → X Sync: Đã tự động đính kèm ${files.length} ảnh${compressNote}${failNote}.`,
        meta.failedCount > 0 ? 'warn' : 'info',
      );
    } catch (err) {
      console.warn('[Mezon → X Sync Extension] Auto-attach failed:', err);
      showToast(
        `Mezon → X Sync: Không thể tự đính kèm ảnh (${err instanceof Error ? err.message : 'lỗi không xác định'}).`,
        'error',
      );
    } finally {
      loading = false;
    }
  }

  void runAutoAttach();
})();
