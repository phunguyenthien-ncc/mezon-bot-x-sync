import { AlertTriangle, Check, ExternalLink, Loader2, Users, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatClanInviteLine } from '../../utils/xWebIntent';
import { isValidHttpUrl } from './UrlAttachmentBox';

interface ClanInviteBoxProps {
  includeClanInvite: boolean;
  clanInviteUrl: string;
  clanInvitePrefix: string;
  socialFooterEnabled: boolean;
  socialFooterText: string;
  onChange: (next: {
    includeClanInvite: boolean;
    clanInviteUrl: string;
    clanInvitePrefix: string;
    socialFooterEnabled: boolean;
    socialFooterText: string;
  }) => void;
  onSaveToggle: (includeClanInvite: boolean) => Promise<void>;
  onSaveSettings: (payload: {
    clan_invite_url?: string | null;
    clan_invite_prefix?: string;
    social_footer_enabled?: boolean;
    social_footer_text?: string;
  }) => Promise<void>;
  disabled?: boolean;
}

export function ClanInviteBox({
  includeClanInvite,
  clanInviteUrl,
  clanInvitePrefix,
  socialFooterEnabled,
  socialFooterText,
  onChange,
  onSaveToggle,
  onSaveSettings,
  disabled = false,
}: ClanInviteBoxProps) {
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const debounceRef = useRef<number | null>(null);
  const saveSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const pendingPayloadRef = useRef<{
    clan_invite_url?: string | null;
    clan_invite_prefix?: string;
    social_footer_enabled?: boolean;
    social_footer_text?: string;
  } | null>(null);
  const onSaveSettingsRef = useRef(onSaveSettings);
  onSaveSettingsRef.current = onSaveSettings;

  const persistSettings = async (payload: {
    clan_invite_url?: string | null;
    clan_invite_prefix?: string;
    social_footer_enabled?: boolean;
    social_footer_text?: string;
  }) => {
    if (
      payload.clan_invite_url !== undefined &&
      payload.clan_invite_url !== null &&
      !isValidHttpUrl(payload.clan_invite_url)
    ) {
      return;
    }

    const seq = ++saveSeqRef.current;
    try {
      if (mountedRef.current) {
        setSaveState('saving');
        setErrorMsg(null);
      }
      await onSaveSettingsRef.current(payload);
      if (mountedRef.current && seq === saveSeqRef.current) {
        setSaveState('saved');
      }
    } catch (err) {
      if (mountedRef.current && seq === saveSeqRef.current) {
        setSaveState('error');
        setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu link mời clan');
      }
    }
  };

  const flushPendingSettings = () => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const pending = pendingPayloadRef.current;
    if (!pending) return;
    pendingPayloadRef.current = null;
    void persistSettings(pending);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      flushPendingSettings();
    };
  }, []);

  const scheduleSettingsSave = (nextUrl: string, nextPrefix: string) => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }

    const trimmedUrl = nextUrl.trim();
    const urlIsValid = isValidHttpUrl(trimmedUrl);

    const payload: {
      clan_invite_url?: string | null;
      clan_invite_prefix?: string;
      social_footer_enabled?: boolean;
      social_footer_text?: string;
    } = {
      ...(pendingPayloadRef.current ?? {}),
      clan_invite_prefix: nextPrefix.trim(),
    };
    if (urlIsValid) {
      payload.clan_invite_url = trimmedUrl ? trimmedUrl : null;
    }

    pendingPayloadRef.current = payload;
    debounceRef.current = window.setTimeout(() => {
      flushPendingSettings();
    }, 550);
  };

  const handleToggle = async (checked: boolean) => {
    onChange({
      includeClanInvite: checked,
      clanInviteUrl,
      clanInvitePrefix,
      socialFooterEnabled,
      socialFooterText,
    });
    const seq = ++saveSeqRef.current;
    try {
      setSaveState('saving');
      setErrorMsg(null);
      await onSaveToggle(checked);
      if (mountedRef.current && seq === saveSeqRef.current) {
        setSaveState('saved');
      }
    } catch (err) {
      if (mountedRef.current && seq === saveSeqRef.current) {
        setSaveState('error');
        setErrorMsg(err instanceof Error ? err.message : 'Không thể cập nhật tùy chọn link clan');
      }
    }
  };

  const handlePrefixChange = (nextPrefix: string) => {
    onChange({
      includeClanInvite,
      clanInviteUrl,
      clanInvitePrefix: nextPrefix,
      socialFooterEnabled,
      socialFooterText,
    });
    scheduleSettingsSave(clanInviteUrl, nextPrefix);
  };

  const handleUrlChange = (nextUrl: string) => {
    onChange({
      includeClanInvite,
      clanInviteUrl: nextUrl,
      clanInvitePrefix,
      socialFooterEnabled,
      socialFooterText,
    });
    if (nextUrl.trim() && !isValidHttpUrl(nextUrl)) {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      pendingPayloadRef.current = null;
      setSaveState('idle');
      return;
    }
    scheduleSettingsSave(nextUrl, clanInvitePrefix);
  };

  const handleClearUrl = () => {
    onChange({
      includeClanInvite,
      clanInviteUrl: '',
      clanInvitePrefix,
      socialFooterEnabled,
      socialFooterText,
    });
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    pendingPayloadRef.current = null;
    void persistSettings({ clan_invite_url: null });
  };

  const handleSocialFooterToggle = (checked: boolean) => {
    onChange({
      includeClanInvite,
      clanInviteUrl,
      clanInvitePrefix,
      socialFooterEnabled: checked,
      socialFooterText,
    });
    void persistSettings({ social_footer_enabled: checked });
  };

  const handleSocialFooterTextChange = (nextText: string) => {
    onChange({
      includeClanInvite,
      clanInviteUrl,
      clanInvitePrefix,
      socialFooterEnabled,
      socialFooterText: nextText,
    });
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    pendingPayloadRef.current = {
      ...(pendingPayloadRef.current ?? {}),
      social_footer_text: nextText.trim(),
    };
    debounceRef.current = window.setTimeout(() => {
      flushPendingSettings();
    }, 550);
  };

  const trimmedUrl = clanInviteUrl.trim();
  const urlValid = isValidHttpUrl(trimmedUrl);
  const previewLine = urlValid ? formatClanInviteLine(trimmedUrl, clanInvitePrefix) : '';
  const trimmedFooter = socialFooterText.trim();
  const socialFooterPreview = trimmedFooter
    ? trimmedUrl && urlValid && !trimmedFooter.includes(trimmedUrl)
      ? `${trimmedFooter}\n${trimmedUrl}`
      : trimmedFooter
    : '';

  return (
    <section className="card">
      <div className="section-header" style={{ marginBottom: socialFooterEnabled ? 10 : 0 }}>
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 9,
            fontWeight: 600,
            fontSize: 14,
            cursor: 'pointer',
            userSelect: 'none',
          }}
        >
          <input
            type="checkbox"
            checked={socialFooterEnabled}
            onChange={(e) => handleSocialFooterToggle(e.target.checked)}
            disabled={disabled}
            style={{ width: 16, height: 16, accentColor: 'var(--accent)', cursor: 'pointer' }}
          />
          <Users size={15} />
          <span>Tự động chèn cuối bài Facebook &amp; Threads</span>
        </label>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
          {saveState === 'saving' && (
            <span className="text-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Loader2 size={12} className="spin" /> Đang lưu...
            </span>
          )}
          {saveState === 'saved' && (
            <span className="text-success" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Check size={12} /> Đã lưu tự động
            </span>
          )}
          {saveState === 'error' && <span className="text-danger">{errorMsg}</span>}
        </div>
      </div>

      {socialFooterEnabled && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <textarea
            className="input"
            rows={2}
            maxLength={500}
            value={socialFooterText}
            onChange={(e) => handleSocialFooterTextChange(e.target.value)}
            onBlur={flushPendingSettings}
            disabled={disabled}
            placeholder="Nhập nội dung dẫn (hệ thống tự nối link bên dưới vào dòng tiếp theo)..."
            aria-label="Nội dung cuối bài Facebook và Threads"
            style={{ resize: 'vertical', lineHeight: 1.5, minHeight: 58 }}
          />
          {socialFooterPreview ? (
            <div className="url-preview-row" style={{ marginTop: 0, alignItems: 'flex-start' }}>
              <div
                style={{
                  minWidth: 0,
                  fontWeight: 500,
                  color: 'var(--text)',
                  whiteSpace: 'pre-line',
                  wordBreak: 'break-word',
                  fontSize: 12.5,
                }}
              >
                {socialFooterPreview}
              </div>
              <span className="badge badge-scheduled" style={{ flexShrink: 0 }}>
                FB / Threads
              </span>
            </div>
          ) : (
            <div className="text-muted" style={{ fontSize: 11.5 }}>
              Chỉ cần nhập nội dung dẫn — hệ thống tự nối link ở dưới vào dòng tiếp theo khi đăng Facebook / Threads.
            </div>
          )}
        </div>
      )}

      <div
        style={{
          marginTop: 12,
          paddingTop: 12,
          borderTop: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 9,
            fontWeight: 600,
            fontSize: 13.5,
            cursor: 'pointer',
            userSelect: 'none',
          }}
        >
          <input
            type="checkbox"
            checked={includeClanInvite}
            onChange={(e) => void handleToggle(e.target.checked)}
            disabled={disabled}
            style={{ width: 16, height: 16, accentColor: 'var(--accent)', cursor: 'pointer' }}
          />
          <span>Đính kèm link mời tham gia clan (X)</span>
        </label>

        {includeClanInvite && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="clan-invite-grid">
              <input
                type="text"
                className="input"
                value={clanInvitePrefix}
                onChange={(e) => handlePrefixChange(e.target.value)}
                onBlur={flushPendingSettings}
                maxLength={120}
                placeholder="Chữ dẫn (vd: Tham gia clan:)"
                disabled={disabled}
                aria-label="Chữ dẫn trước link mời clan"
              />

              <div style={{ display: 'flex', gap: 6, alignItems: 'center', minWidth: 0 }}>
                <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                  <input
                    type="url"
                    className={`input${!urlValid || !trimmedUrl ? ' input-error' : ''}`}
                    style={{ paddingRight: trimmedUrl ? 34 : 12 }}
                    value={clanInviteUrl}
                    onChange={(e) => handleUrlChange(e.target.value)}
                    onBlur={flushPendingSettings}
                    placeholder="Dán link mời tham gia clan (https://...)"
                    disabled={disabled}
                    aria-label="Link mời tham gia clan"
                  />
                  {trimmedUrl && !disabled && (
                    <button
                      type="button"
                      className="search-clear"
                      onClick={handleClearUrl}
                      aria-label="Xóa link mời clan"
                      title="Xóa link mời clan"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {trimmedUrl && urlValid && (
                  <a
                    href={trimmedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-sm btn-icon"
                    title="Mở link mời clan ở tab mới"
                    aria-label="Mở link mời clan ở tab mới"
                  >
                    <ExternalLink size={14} />
                  </a>
                )}
              </div>
            </div>

            {!urlValid ? (
              <p className="text-danger" style={{ margin: 0, fontSize: 12 }}>
                Link mời clan phải bắt đầu bằng <code>http://</code> hoặc <code>https://</code>.
              </p>
            ) : !trimmedUrl ? (
              <div className="alert alert-warning" style={{ margin: 0, padding: '8px 10px', fontSize: 12 }}>
                <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                <span>
                  Vui lòng nhập link mời clan trước khi đăng lên X (hoặc bỏ tích nếu bài này không cần).
                  Link và chữ dẫn sẽ tự động lưu chung để điền sẵn ở các bài viết sau.
                </span>
              </div>
            ) : (
              <div className="url-preview-row" style={{ marginTop: 0 }}>
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontWeight: 500,
                      color: 'var(--text)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {previewLine}
                  </div>
                  <div className="text-muted" style={{ fontSize: 11.5 }}>
                    Tự động lưu chung &amp; điền sẵn cho tất cả bài viết
                  </div>
                </div>
                <span className="badge badge-scheduled">dòng cuối</span>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
