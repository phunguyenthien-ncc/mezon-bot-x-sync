'use strict';

(() => {
  const CHANNEL = 'MEZON_X_SYNC_EXT';
  const VERSION = chrome.runtime.getManifest().version || '1.0.0';

  function announceReady() {
    if (document.documentElement) {
      document.documentElement.dataset.mezonXExt = '1';
      document.documentElement.dataset.mezonXExtVersion = VERSION;
    }
    window.dispatchEvent(new CustomEvent('mezon-x-ext-ready', { detail: { version: VERSION } }));
  }

  announceReady();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', announceReady, { once: true });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.channel !== CHANNEL || data.direction !== 'page-to-ext') return;

    const { requestId, action, payload } = data;
    if (!requestId || typeof action !== 'string') return;

    if (action === 'MEZON_X_PING') {
      window.postMessage(
        {
          channel: CHANNEL,
          direction: 'ext-to-page',
          requestId,
          ok: true,
          version: VERSION,
        },
        window.location.origin,
      );
      return;
    }

    try {
      chrome.runtime.sendMessage({ action, payload }, (response) => {
        const lastError = chrome.runtime.lastError;
        if (lastError) {
          window.postMessage(
            {
              channel: CHANNEL,
              direction: 'ext-to-page',
              requestId,
              ok: false,
              error: lastError.message || 'Không thể kết nối tới Mezon → X Sync Extension.',
            },
            window.location.origin,
          );
          return;
        }

        window.postMessage(
          {
            channel: CHANNEL,
            direction: 'ext-to-page',
            requestId,
            ...(response && typeof response === 'object' ? response : { ok: false }),
          },
          window.location.origin,
        );
      });
    } catch (err) {
      window.postMessage(
        {
          channel: CHANNEL,
          direction: 'ext-to-page',
          requestId,
          ok: false,
          error: err instanceof Error ? err.message : 'Lỗi gửi yêu cầu tới Extension.',
        },
        window.location.origin,
      );
    }
  });
})();
