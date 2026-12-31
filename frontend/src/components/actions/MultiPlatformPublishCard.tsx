import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  RotateCcw,
  Send,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { ConfirmDialog } from '../common/ConfirmDialog';
import type { PostPublication, SocialAccount, SocialPlatform } from '../../types/post';
import { formatDateTime } from '../../utils/format';
import { isImageAttachment } from '../../utils/imageClipboard';
import type { PostAttachment } from '../../types/post';
import {
  PLATFORM_LABELS,
  PUBLICATION_STATUS_LABELS,
  PublicationStatusBadge,
} from '../ui/PlatformPublicationBadges';

const TARGET_PLATFORMS: SocialPlatform[] = ['facebook', 'threads'];
const THREADS_MAX_CHARS = 500;

interface MultiPlatformPublishCardProps {
  postId: string;
  content: string;
  socialFooterText?: string;
  customUrl?: string;
  attachments: PostAttachment[];
  publications: PostPublication[];
  onPublicationsChange: (next: PostPublication[]) => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function MultiPlatformPublishCard({
  postId,
  content,
  socialFooterText = '',
  customUrl = '',
  attachments,
  publications,
  onPublicationsChange,
  onNotify,
}: MultiPlatformPublishCardProps) {
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [selectedPlatforms, setSelectedPlatforms] = useState<Record<SocialPlatform, boolean>>({
    facebook: true,
    threads: false,
  });
  const [selectedAccountIds, setSelectedAccountIds] = useState<Record<SocialPlatform, string>>({
    facebook: '',
    threads: '',
  });
  const [scheduleMode, setScheduleMode] = useState<'immediate' | 'now' | 'later'>('now');
  const [scheduledLocal, setScheduledLocal] = useState<string>(() => {
    const next = new Date(Date.now() + 15 * 60 * 1000);
    return toDatetimeLocalValue(next);
  });
  const [submitting, setSubmitting] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [publishingNowId, setPublishingNowId] = useState<string | null>(null);
  const [pendingRepublish, setPendingRepublish] = useState<PostPublication | null>(null);
  const [resettingRepublish, setResettingRepublish] = useState(false);

  const publicationsRef = useRef(publications);
  publicationsRef.current = publications;
  const onPublicationsChangeRef = useRef(onPublicationsChange);
  onPublicationsChangeRef.current = onPublicationsChange;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const hasPublishing = publications.some((p) => p.status === 'publishing');

  useEffect(() => {
    if (!hasPublishing) return;

    let cancelled = false;
    const poll = async () => {
      try {
        const latest = await apiClient.listPostPublications(postId);
        if (cancelled) return;

        const prevById = new Map(publicationsRef.current.map((p) => [p.id, p]));
        for (const item of latest) {
          const prev = prevById.get(item.id);
          if (prev?.status === 'publishing' && item.status === 'published') {
            onNotifyRef.current(
              `Đã đăng thành công lên ${PLATFORM_LABELS[item.platform]}!`,
              'success',
            );
          } else if (prev?.status === 'publishing' && item.status === 'failed') {
            onNotifyRef.current(
              item.lastError || `Đăng lên ${PLATFORM_LABELS[item.platform]} thất bại.`,
              'error',
            );
          }
        }
        onPublicationsChangeRef.current(latest);
      } catch {
        // Non-blocking poll error; next tick will retry
      }
    };

    const timer = window.setInterval(() => {
      void poll();
    }, 2500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [hasPublishing, postId]);

  useEffect(() => {
    let cancelled = false;
    setLoadingAccounts(true);
    apiClient
      .listSocialAccounts()
      .then((list) => {
        if (cancelled) return;
        setAccounts(list);
        setSelectedAccountIds((prev) => {
          const next = { ...prev };
          for (const platform of TARGET_PLATFORMS) {
            const activeForPlatform = list.filter((a) => a.platform === platform && a.isActive);
            if (!next[platform] || !activeForPlatform.some((a) => a.id === next[platform])) {
              next[platform] = activeForPlatform[0]?.id ?? '';
            }
          }
          return next;
        });
      })
      .catch(() => {
        if (!cancelled) setAccounts([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingAccounts(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const pubByPlatform = useMemo(() => {
    const map: Partial<Record<SocialPlatform, PostPublication>> = {};
    for (const pub of publications) {
      map[pub.platform] = pub;
    }
    return map;
  }, [publications]);

  const activeAccountsByPlatform = useMemo(() => {
    return {
      facebook: accounts.filter((a) => a.platform === 'facebook' && a.isActive),
      threads: accounts.filter((a) => a.platform === 'threads' && a.isActive),
    };
  }, [accounts]);

  const imageCount = useMemo(() => attachments.filter(isImageAttachment).length, [attachments]);
  const contentLength = useMemo(() => {
    let text = content.trim();
    const footer = socialFooterText.trim();
    if (footer && !text.includes(footer)) {
      text = text ? `${text}\n\n${footer}` : footer;
    }
    const url = customUrl.trim();
    if (url && !text.includes(url)) {
      text = text ? `${text}\n\n${url}` : url;
    }
    return [...text].length;
  }, [content, socialFooterText, customUrl]);
  const threadsOverLimit = selectedPlatforms.threads && contentLength > THREADS_MAX_CHARS;

  const chosenPlatforms = TARGET_PLATFORMS.filter((p) => selectedPlatforms[p]);

  const mergePublication = (updated: PostPublication) => {
    const exists = publications.some((p) => p.id === updated.id || p.platform === updated.platform);
    const next = exists
      ? publications.map((p) =>
          p.id === updated.id || p.platform === updated.platform ? updated : p,
        )
      : [...publications, updated];
    onPublicationsChange(next);
  };

  const handleTogglePlatform = (platform: SocialPlatform) => {
    setSelectedPlatforms((prev) => ({ ...prev, [platform]: !prev[platform] }));
  };

  const handleScheduleSelected = async () => {
    if (chosenPlatforms.length === 0) {
      onNotify('Hãy chọn ít nhất 1 nền tảng đích (Facebook hoặc Threads).', 'error');
      return;
    }

    let scheduledIso: string | undefined;
    if (scheduleMode === 'later') {
      const parsed = new Date(scheduledLocal);
      if (!scheduledLocal || Number.isNaN(parsed.getTime())) {
        onNotify('Thời gian hẹn đăng không hợp lệ.', 'error');
        return;
      }
      scheduledIso = parsed.toISOString();
    } else {
      scheduledIso = new Date().toISOString();
    }

    setSubmitting(true);
    try {
      const results = await Promise.all(
        chosenPlatforms.map((platform) =>
          apiClient.schedulePostPublication(postId, {
            platform,
            social_account_id: selectedAccountIds[platform] || null,
            scheduled_at: scheduledIso,
            status: 'approved',
          }),
        ),
      );

      let merged = [...publications];
      for (const updated of results) {
        const idx = merged.findIndex(
          (p) => p.id === updated.id || p.platform === updated.platform,
        );
        if (idx >= 0) {
          merged[idx] = updated;
        } else {
          merged.push(updated);
        }
      }
      onPublicationsChange(merged);

      const names = chosenPlatforms.map((p) => PLATFORM_LABELS[p]).join(' & ');
      onNotify(
        scheduleMode === 'later'
          ? `Đã duyệt lịch đăng lên ${names} lúc ${formatDateTime(scheduledIso)}.`
          : `Đã duyệt đăng lên ${names} (hàng đợi tự động).`,
        'success',
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể duyệt lịch đăng đa nền tảng.',
        'error',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublishSelectedNow = async () => {
    if (chosenPlatforms.length === 0) {
      onNotify('Vui lòng chọn ít nhất 1 nền tảng (Facebook hoặc Threads).', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      const scheduledPubs = await Promise.all(
        chosenPlatforms.map((platform) =>
          apiClient.schedulePostPublication(postId, {
            platform,
            social_account_id: selectedAccountIds[platform] || null,
            scheduled_at: nowIso,
            status: 'pending',
          }),
        ),
      );

      const finalPubs = await Promise.all(
        scheduledPubs.map((pub) =>
          pub.status === 'published' || pub.status === 'publishing'
            ? Promise.resolve(pub)
            : apiClient.publishPublicationNow(pub.id),
        ),
      );

      let merged = [...publications];
      for (const updated of finalPubs) {
        const idx = merged.findIndex(
          (p) => p.id === updated.id || p.platform === updated.platform,
        );
        if (idx >= 0) {
          merged[idx] = updated;
        } else {
          merged.push(updated);
        }
      }
      onPublicationsChange(merged);

      const succeeded = finalPubs.filter((p) => p.status === 'published');
      const inProgress = finalPubs.filter((p) => p.status === 'publishing');
      const failed = finalPubs.filter((p) => p.status === 'failed');
      if (failed.length > 0) {
        onNotify(
          failed.map((p) => `${PLATFORM_LABELS[p.platform]}: ${p.lastError || 'Thất bại'}`).join(' | '),
          'error',
        );
      } else if (inProgress.length > 0) {
        onNotify(
          `Đang đăng ngầm lên ${inProgress.map((p) => PLATFORM_LABELS[p.platform]).join(' & ')} — bạn có thể tiếp tục làm việc khác.`,
          'info',
        );
      } else if (succeeded.length > 0) {
        onNotify(
          `Đã đăng ngay thành công lên ${succeeded.map((p) => PLATFORM_LABELS[p.platform]).join(' & ')}!`,
          'success',
        );
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Đăng ngay lập tức thất bại.',
        'error',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetry = async (pub: PostPublication) => {
    setRetryingId(pub.id);
    try {
      const updated = await apiClient.retryPublication(pub.id);
      mergePublication(updated);
      onNotify(`Đã đưa bài viết vào hàng đợi thử lại trên ${PLATFORM_LABELS[pub.platform]}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể thử lại lịch đăng.', 'error');
    } finally {
      setRetryingId(null);
    }
  };

  const handlePublishNow = async (pub: PostPublication) => {
    setPublishingNowId(pub.id);
    try {
      const updated = await apiClient.publishPublicationNow(pub.id);
      mergePublication(updated);
      if (updated.status === 'published') {
        onNotify(`Đã đăng thành công lên ${PLATFORM_LABELS[pub.platform]}!`, 'success');
      } else if (updated.status === 'publishing') {
        onNotify(
          `Đang đăng ngầm lên ${PLATFORM_LABELS[pub.platform]} — bạn có thể tiếp tục làm việc khác.`,
          'info',
        );
      } else if (updated.status === 'failed') {
        onNotify(
          updated.lastError || `Đăng lên ${PLATFORM_LABELS[pub.platform]} thất bại.`,
          'error',
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Đăng trực tiếp thất bại.', 'error');
    } finally {
      setPublishingNowId(null);
    }
  };

  const handleConfirmRepublish = async () => {
    if (!pendingRepublish) return;
    setResettingRepublish(true);
    try {
      await apiClient.deletePublication(pendingRepublish.id);
      const next = publications.filter((p) => p.id !== pendingRepublish.id);
      onPublicationsChange(next);
      setSelectedPlatforms((prev) => ({ ...prev, [pendingRepublish.platform]: true }));
      onNotify(
        `Đã mở khóa ${PLATFORM_LABELS[pendingRepublish.platform]} — hãy chọn đúng tài khoản đích rồi bấm Đăng ngay.`,
        'info',
      );
      setPendingRepublish(null);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể đặt lại trạng thái để đăng lại.',
        'error',
      );
    } finally {
      setResettingRepublish(false);
    }
  };

  return (
    <section className="card multi-platform-card" aria-label="Xuất bản đa nền tảng">
      <div className="section-header" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span className="step-kicker">Đăng lên mạng xã hội</span>
          <h2 className="section-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Globe size={15} />
            Facebook Page &amp; Threads
          </h2>
        </div>
        <Link to="/social-accounts" className="link-btn" style={{ fontSize: 12 }}>
          Tài khoản
        </Link>
      </div>

      {/* Existing per-platform status rows (only shown when at least one platform has a publication) */}
      {publications.length > 0 && (
        <div className="mp-status-list">
          {TARGET_PLATFORMS.map((platform) => {
            const pub = pubByPlatform[platform];
            if (!pub) return null;
            const isFailed = pub.status === 'failed';
            const isPublished = pub.status === 'published';
            const isPublishing = pub.status === 'publishing';
            const isBusy = retryingId === pub.id || publishingNowId === pub.id;

            return (
              <div
                key={platform}
                className={`mp-status-row${isFailed ? ' is-failed' : ''}${isPublished ? ' is-published' : ''}${isPublishing ? ' is-publishing' : ''}`}
              >
                <div className="mp-status-row-top">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <span className={`mp-platform-pill mp-${platform}`}>
                      {PLATFORM_LABELS[platform]}
                    </span>
                    <PublicationStatusBadge publication={pub} showPlatform={false} />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {pub && isPublishing && (
                    <span className="mp-publishing-live-pill">
                      <span className="mp-live-dot" aria-hidden="true" />
                      Chạy ngầm
                    </span>
                  )}

                  {pub && isPublished && pub.externalUrl && (
                    <a
                      href={pub.externalUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-sm btn-ghost"
                      title="Mở bài đã đăng"
                    >
                      Xem bài <ExternalLink size={12} />
                    </a>
                  )}

                  {pub && isPublished && (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => setPendingRepublish(pub)}
                      disabled={isBusy || resettingRepublish}
                      title={`Đặt lại để đăng bài này sang tài khoản ${PLATFORM_LABELS[platform]} khác`}
                    >
                      <RotateCcw size={12} />
                      Đăng lại
                    </button>
                  )}

                  {pub && (pub.status === 'approved' || pub.status === 'pending') && (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => void handlePublishNow(pub)}
                      disabled={isBusy}
                      title={`Đăng ngay bài này lên ${PLATFORM_LABELS[platform]}`}
                    >
                      {publishingNowId === pub.id ? (
                        <Loader2 size={12} className="spin" />
                      ) : (
                        <Zap size={12} />
                      )}
                      Đăng ngay
                    </button>
                  )}

                  {pub && isFailed && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => void handleRetry(pub)}
                      disabled={isBusy}
                      title={
                        pub.lastError
                          ? `Lỗi gần nhất: ${pub.lastError}`
                          : 'Thử đăng lại trên nền tảng này'
                      }
                    >
                      {retryingId === pub.id ? (
                        <Loader2 size={12} className="spin" />
                      ) : (
                        <RotateCcw size={12} />
                      )}
                      Retry
                    </button>
                  )}
                </div>
              </div>

              {pub && pub.scheduledAt && (pub.status === 'approved' || pub.status === 'pending') && (
                <div className="mp-status-meta">
                  <CalendarClock size={12} />
                  <span>
                    {PUBLICATION_STATUS_LABELS[pub.status]} · Lịch: {formatDateTime(pub.scheduledAt)}
                  </span>
                </div>
              )}

              {pub && isPublishing && (
                <div className="mp-publishing-body">
                  <div className="mp-progress-track" aria-hidden="true">
                    <div className="mp-progress-bar" />
                  </div>
                  <div className="mp-status-meta publishing">
                    <Loader2 size={12} className="spin" style={{ flexShrink: 0 }} />
                    <span>
                      {imageCount > 0
                        ? `Đang tối ưu ${imageCount} ảnh & đăng lên ${PLATFORM_LABELS[platform]} — bạn có thể chuyển sang bài khác.`
                        : `Đang xuất bản lên ${PLATFORM_LABELS[platform]} — bạn có thể chuyển sang bài khác.`}
                    </span>
                  </div>
                </div>
              )}

              {pub && isPublished && pub.publishedAt && (
                <div className="mp-status-meta success">
                  <CheckCircle2 size={12} />
                  <span>Đã xuất bản lúc {formatDateTime(pub.publishedAt)}</span>
                </div>
              )}

              {pub && isFailed && (
                <div
                  className="mp-error-tooltip-box"
                  title={pub.lastError || 'Đăng bài thất bại'}
                >
                  <AlertCircle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span className="mp-error-text">
                    {pub.lastError || 'Không rõ nguyên nhân lỗi.'}
                    {pub.retryCount > 0 ? ` (đã thử ${pub.retryCount} lần)` : ''}
                  </span>
                </div>
              )}
            </div>
          );
        })}
        </div>
      )}

      {/* Platform selection + scheduling form */}
      <div className="mp-scheduler-box">
        <div className="mp-field-label">Chọn nền tảng đích để duyệt đăng</div>
        <div className="mp-platform-checks">
          {TARGET_PLATFORMS.map((platform) => {
            const activeList = activeAccountsByPlatform[platform];
            const checked = selectedPlatforms[platform];
            const existingPub = pubByPlatform[platform];
            const alreadyPublished = existingPub?.status === 'published';
            const currentlyPublishing = existingPub?.status === 'publishing';
            const isLocked = alreadyPublished || currentlyPublishing;

            return (
              <div key={platform} className={`mp-platform-option${checked && !isLocked ? ' checked' : ''}`}>
                <label className="mp-checkbox-label">
                  <input
                    type="checkbox"
                    checked={checked && !isLocked}
                    disabled={isLocked}
                    onChange={() => handleTogglePlatform(platform)}
                    style={{ accentColor: 'var(--accent)', width: 15, height: 15, margin: 0 }}
                  />
                  <span style={{ fontWeight: 600, fontSize: 13 }}>{PLATFORM_LABELS[platform]}</span>
                  {alreadyPublished && (
                    <span className="text-success" style={{ fontSize: 11.5 }}>
                      (Đã đăng)
                    </span>
                  )}
                  {currentlyPublishing && (
                    <span className="mp-publishing-inline-tag">
                      <Loader2 size={11} className="spin" /> Đang đăng...
                    </span>
                  )}
                </label>

                {checked && !isLocked && (
                  <div style={{ marginTop: 6 }}>
                    {loadingAccounts ? (
                      <span className="text-muted" style={{ fontSize: 11.5 }}>
                        Đang tải tài khoản...
                      </span>
                    ) : activeList.length > 0 ? (
                      <select
                        className="select mp-account-select"
                        aria-label={`Chọn tài khoản ${PLATFORM_LABELS[platform]}`}
                        value={selectedAccountIds[platform]}
                        onChange={(e) =>
                          setSelectedAccountIds((prev) => ({
                            ...prev,
                            [platform]: e.target.value,
                          }))
                        }
                      >
                        {activeList.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.accountName} ({acc.externalId})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="mp-no-account-hint">
                        <span>Chưa có tài khoản {PLATFORM_LABELS[platform]} nào đang bật.</span>{' '}
                        <Link to="/social-accounts" className="link-btn">
                          Cấu hình →
                        </Link>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="mp-schedule-row">
          <div className="mp-field-label">Hình thức đăng</div>
          <div
            className="mp-timing-tabs"
            role="radiogroup"
            aria-label="Hình thức đăng"
            style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}
          >
            <button
              type="button"
              className={`mp-timing-btn${scheduleMode === 'immediate' ? ' active' : ''}`}
              onClick={() => setScheduleMode('immediate')}
            >
              Đăng ngay
            </button>
            <button
              type="button"
              className={`mp-timing-btn${scheduleMode === 'now' ? ' active' : ''}`}
              onClick={() => setScheduleMode('now')}
            >
              Chờ tự động đăng
            </button>
            <button
              type="button"
              className={`mp-timing-btn${scheduleMode === 'later' ? ' active' : ''}`}
              onClick={() => setScheduleMode('later')}
            >
              Hẹn giờ
            </button>
          </div>

          {scheduleMode === 'later' && (
            <input
              type="datetime-local"
              className="input"
              aria-label="Chọn ngày giờ hẹn đăng"
              value={scheduledLocal}
              onChange={(e) => setScheduledLocal(e.target.value)}
              style={{ marginTop: 8 }}
            />
          )}
        </div>

        {threadsOverLimit && (
          <div className="readiness-row warn" style={{ marginTop: 8 }}>
            <AlertTriangle size={13} />
            <span>
              Nội dung hiện dài {contentLength}/{THREADS_MAX_CHARS} ký tự — Threads có thể tự rút gọn
              hoặc từ chối bài vượt 500 ký tự.
            </span>
          </div>
        )}

        <div className="mp-summary-hint">
          Nội dung: {contentLength} ký tự · {imageCount > 0 ? `${imageCount} ảnh` : 'Chỉ văn bản'}
        </div>

        <button
          type="button"
          className="btn btn-accent btn-full"
          style={{ marginTop: 10 }}
          onClick={() =>
            void (scheduleMode === 'immediate'
              ? handlePublishSelectedNow()
              : handleScheduleSelected())
          }
          disabled={submitting || chosenPlatforms.length === 0}
        >
          {submitting ? (
            <>
              <Loader2 size={15} className="spin" />
              {scheduleMode === 'immediate' ? 'Đang đăng ngay...' : 'Đang lưu lịch đăng...'}
            </>
          ) : scheduleMode === 'immediate' ? (
            <>
              <Zap size={14} />
              Đăng ngay lập tức
            </>
          ) : scheduleMode === 'later' ? (
            <>
              <Send size={14} />
              Duyệt &amp; Hẹn giờ đăng
            </>
          ) : (
            <>
              <Send size={14} />
              Duyệt chờ tự động đăng
            </>
          )}
        </button>
      </div>

      <ConfirmDialog
        open={Boolean(pendingRepublish)}
        title={
          pendingRepublish
            ? `Đăng lại lên ${PLATFORM_LABELS[pendingRepublish.platform]}?`
            : 'Đăng lại bài viết?'
        }
        description={
          pendingRepublish
            ? `Bài viết này đã được đăng lên ${PLATFORM_LABELS[pendingRepublish.platform]}${pendingRepublish.publishedAt ? ` lúc ${formatDateTime(pendingRepublish.publishedAt)}` : ''}. Thao tác này chỉ mở khóa lại trạng thái để bạn tự chọn tài khoản đích khác (không tự động đăng trùng).`
            : ''
        }
        confirmLabel="Mở khóa để đăng lại"
        cancelLabel="Hủy"
        loading={resettingRepublish}
        onCancel={() => setPendingRepublish(null)}
        onConfirm={() => void handleConfirmRepublish()}
      />
    </section>
  );
}
