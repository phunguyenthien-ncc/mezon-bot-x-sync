import { AlertTriangle, ArrowLeft, Check, Edit3, Eye, Loader2, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiClient } from '../api/client';
import { MultiPlatformPublishCard } from '../components/actions/MultiPlatformPublishCard';
import { PostStatusActions } from '../components/actions/PostStatusActions';
import { XWebIntentCard } from '../components/actions/XWebIntentCard';
import { AlarmPanel } from '../components/alarm/AlarmPanel';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { Toast, type ToastMessage, type ToastVariant } from '../components/common/Toast';
import { AttachmentsGrid } from '../components/preview/AttachmentsGrid';
import { ClanInviteBox } from '../components/preview/ClanInviteBox';
import { DuplicateReviewPanel } from '../components/preview/DuplicateReviewPanel';
import { LiveXPreview } from '../components/preview/LiveXPreview';
import { PreviewEditor, type DraftSaveStatus } from '../components/preview/PreviewEditor';
import { UrlAttachmentBox } from '../components/preview/UrlAttachmentBox';
import { EmptyState } from '../components/ui/EmptyState';
import { DetailStudioSkeleton } from '../components/ui/Skeleton';
import { PlatformBadgesRow } from '../components/ui/PlatformPublicationBadges';
import { AuthorAvatar, DuplicateBadge } from '../components/ui/StatusBadge';
import { useWorkspace } from '../context/WorkspaceContext';
import type {
  Post,
  SummarizePostPayload,
  UpdateClanInviteSettingsPayload,
  UpsertAlarmPayload,
} from '../types/post';
import { formatDateTime } from '../utils/format';
import { DEFAULT_CLAN_INVITE_PREFIX, DEFAULT_CLAN_INVITE_URL } from '../utils/xWebIntent';

type LeftWorkspaceTab = 'editor' | 'preview';

export function PostPreviewPage() {
  const { id } = useParams<{ id: string }>();
  return <PostPreviewContent key={id} id={id} />;
}

function PostPreviewContent({ id }: { id?: string }) {
  const navigate = useNavigate();
  const { refreshCounts, refreshNonce } = useWorkspace();
  const [post, setPost] = useState<Post | null>(null);
  const [finalContent, setFinalContent] = useState('');
  const [includeUrl, setIncludeUrl] = useState(false);
  const [customUrl, setCustomUrl] = useState('');
  const [includeClanInvite, setIncludeClanInvite] = useState(true);
  const [clanInviteUrl, setClanInviteUrl] = useState(DEFAULT_CLAN_INVITE_URL);
  const [clanInvitePrefix, setClanInvitePrefix] = useState(DEFAULT_CLAN_INVITE_PREFIX);
  const [socialFooterEnabled, setSocialFooterEnabled] = useState(true);
  const [socialFooterText, setSocialFooterText] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [leftTab, setLeftTab] = useState<LeftWorkspaceTab>('editor');
  const [rightTab, setRightTab] = useState<'auto' | 'x'>('auto');
  const [hasOpenedX, setHasOpenedX] = useState(false);
  const [pendingStatusAction, setPendingStatusAction] = useState<'posted' | 'ignored' | null>(
    null,
  );
  const [confirmDuplicateDelete, setConfirmDuplicateDelete] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [draftState, setDraftState] = useState<{
    status: DraftSaveStatus;
    error: string;
    retry: () => void;
  }>({ status: 'idle', error: '', retry: () => undefined });

  const showToast = useCallback((text: string, variant: ToastVariant = 'info') => {
    setToast({ id: Date.now(), text, variant });
  }, []);

  const handleCloseToast = useCallback(() => {
    setToast(null);
  }, []);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      apiClient.getPost(id),
      apiClient.getClanInviteSettings().catch(() => null),
    ])
      .then(([data, clanSettings]) => {
        if (!cancelled) {
          setPost(data);
          setFinalContent(data.finalContent);
          setIncludeUrl(data.includeUrl);
          setCustomUrl(data.customUrl ?? '');
          setIncludeClanInvite(data.includeClanInvite ?? true);
          if (clanSettings) {
            setClanInviteUrl(clanSettings.clanInviteUrl ?? '');
            setClanInvitePrefix(clanSettings.clanInvitePrefix);
            setSocialFooterEnabled(clanSettings.socialFooterEnabled ?? true);
            setSocialFooterText(clanSettings.socialFooterText ?? '');
          }
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Không tải được chi tiết bài viết');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id, refreshNonce]);

  if (loading) {
    return <DetailStudioSkeleton />;
  }

  if (error || !post) {
    return (
      <EmptyState
        icon={<AlertTriangle size={20} className="text-danger" />}
        title="Không thể mở bài viết"
        description={error ?? 'Bài viết không tồn tại hoặc đã bị xóa khỏi hàng đợi.'}
        action={
          <Link to="/" className="btn btn-sm">
            <ArrowLeft size={14} /> Quay lại Không gian xuất bản
          </Link>
        }
      />
    );
  }

  const attachments = Array.isArray(post.attachments) ? post.attachments : [];
  const isPosted = post.status === 'posted';
  const isIgnored = post.status === 'ignored';
  const hasActiveAlarm = Boolean(post.alarm?.isEnabled);
  const showPostPublishCue = hasOpenedX && !isPosted;

  const saveContent = async (value: string) => {
    if (!id) return;
    const updated = await apiClient.updatePost(id, { final_content: value });
    setPost((current) => (current ? { ...current, finalContent: updated.finalContent } : current));
  };

  const summarizeContent = async (payload: SummarizePostPayload) => {
    if (!id) throw new Error('Không xác định được bài viết.');
    return apiClient.summarizePost(id, payload);
  };

  const saveUrl = async (payload: { include_url: boolean; custom_url: string | null }) => {
    if (!id) return;
    const updated = await apiClient.updatePost(id, payload);
    setPost((current) =>
      current
        ? { ...current, includeUrl: updated.includeUrl, customUrl: updated.customUrl }
        : current,
    );
  };

  const saveClanInviteToggle = async (nextInclude: boolean) => {
    if (!id) return;
    const updated = await apiClient.updatePost(id, { include_clan_invite: nextInclude });
    setPost((current) =>
      current ? { ...current, includeClanInvite: updated.includeClanInvite } : current,
    );
  };

  const saveClanInviteSettings = async (payload: UpdateClanInviteSettingsPayload) => {
    await apiClient.updateClanInviteSettings(payload);
  };

  const saveAlarm = async (payload: UpsertAlarmPayload) => {
    if (!id) return;
    const savedAlarm = await apiClient.upsertAlarm(id, payload);
    setPost((current) => {
      if (!current) return current;
      let nextStatus = current.status;
      if (savedAlarm.isEnabled && current.status === 'pending') {
        nextStatus = 'scheduled';
      } else if (!savedAlarm.isEnabled && current.status === 'scheduled') {
        nextStatus = 'pending';
      }
      return { ...current, status: nextStatus, alarm: savedAlarm };
    });
    void refreshCounts();
    showToast(
      savedAlarm.isEnabled
        ? `Đã bật báo thức nhắc lịch lúc ${savedAlarm.alarmTime}.`
        : 'Đã lưu và tắt báo thức.',
      'success',
    );
  };

  const handleConfirmStatusUpdate = async () => {
    if (!id || !pendingStatusAction) return;
    const nextStatus = pendingStatusAction;
    try {
      setUpdatingStatus(true);
      const updated = await apiClient.updatePost(id, { status: nextStatus });
      setPost(updated);
      setPendingStatusAction(null);
      void refreshCounts();
      if (nextStatus === 'posted') {
        setHasOpenedX(false);
        showToast('Đã đánh dấu bài viết là Đã đăng (tự động tắt báo thức).', 'success');
      } else {
        showToast('Đã chuyển bài viết sang trạng thái Bỏ qua.', 'info');
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Không thể cập nhật trạng thái bài viết.';
      showToast(message, 'error');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleConfirmDuplicateDelete = async () => {
    if (!id || !post) return;
    try {
      setUpdatingStatus(true);
      await apiClient.deletePost(id);
      void refreshCounts();
      navigate(post.isDuplicate ? '/?duplicate=true' : '/', { replace: true });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Không thể xóa bài viết trùng lặp.';
      showToast(message, 'error');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const combinedSocialFooter =
    socialFooterEnabled && socialFooterText.trim()
      ? clanInviteUrl.trim() && !socialFooterText.includes(clanInviteUrl.trim())
        ? `${socialFooterText.trim()}\n${clanInviteUrl.trim()}`
        : socialFooterText.trim()
      : '';

  return (
    <div style={{ width: '100%' }}>
      <header className="calm-header" style={{ marginBottom: 16 }}>
        <div className="doc-header-left">
          <AuthorAvatar name={post.authorName} avatarUrl={post.authorAvatarUrl} size={30} />
          <strong style={{ fontSize: 15 }}>{post.authorName}</strong>
          <PlatformBadgesRow xStatus={post.status} publications={post.publications} />
          {post.isDuplicate && <DuplicateBadge />}
          <span className="post-time">· {formatDateTime(post.createdAt)}</span>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={() => setConfirmDuplicateDelete(true)}
            disabled={updatingStatus}
            title="Đánh dấu bài viết này là trùng lặp và xóa vĩnh viễn"
          >
            <Trash2 size={13} /> Trùng lặp & Xóa
          </button>
        </div>

        <div className="doc-header-right" style={{ fontSize: 12.5 }}>
          {draftState.status === 'saving' && (
            <span className="text-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Loader2 size={13} className="spin" /> Đang lưu...
            </span>
          )}
          {draftState.status === 'saved' && (
            <span className="text-success" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Check size={13} /> Đã lưu
            </span>
          )}
          {draftState.status === 'dirty' && <span className="text-muted">Chưa lưu</span>}
          {draftState.status === 'error' && (
            <span className="text-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              Lưu lỗi
              <button type="button" className="link-btn" onClick={draftState.retry}>
                Thử lại
              </button>
            </span>
          )}

          <div className="status-tabs" role="tablist" aria-label="Chế độ xem bài viết">
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'editor'}
              className={`tab-btn${leftTab === 'editor' ? ' active' : ''}`}
              onClick={() => setLeftTab('editor')}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Edit3 size={13} /> Biên tập & Media
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'preview'}
              className={`tab-btn${leftTab === 'preview' ? ' active' : ''}`}
              onClick={() => setLeftTab('preview')}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Eye size={13} /> Xem trước
              </span>
            </button>
          </div>
        </div>
      </header>

      {post.isDuplicate && (
        <DuplicateReviewPanel currentContent={finalContent} duplicateOf={post.duplicateOf} />
      )}

      <div className="studio-grid">
        <div className="stack">
          {leftTab === 'editor' ? (
            <>
              <PreviewEditor
                value={finalContent}
                rawContent={post.rawContent}
                onChange={setFinalContent}
                onSave={saveContent}
                onSummarize={summarizeContent}
                onSaveStatusChange={setDraftState}
              />
              <UrlAttachmentBox
                includeUrl={includeUrl}
                customUrl={customUrl}
                onChange={({ includeUrl: nextInclude, customUrl: nextUrl }) => {
                  setIncludeUrl(nextInclude);
                  setCustomUrl(nextUrl);
                }}
                onSave={saveUrl}
              />
              <ClanInviteBox
                includeClanInvite={includeClanInvite}
                clanInviteUrl={clanInviteUrl}
                clanInvitePrefix={clanInvitePrefix}
                socialFooterEnabled={socialFooterEnabled}
                socialFooterText={socialFooterText}
                onChange={({
                  includeClanInvite: nextInclude,
                  clanInviteUrl: nextUrl,
                  clanInvitePrefix: nextPrefix,
                  socialFooterEnabled: nextSocialEnabled,
                  socialFooterText: nextSocialText,
                }) => {
                  setIncludeClanInvite(nextInclude);
                  setClanInviteUrl(nextUrl);
                  setClanInvitePrefix(nextPrefix);
                  setSocialFooterEnabled(nextSocialEnabled);
                  setSocialFooterText(nextSocialText);
                }}
                onSaveToggle={saveClanInviteToggle}
                onSaveSettings={saveClanInviteSettings}
              />
              <AttachmentsGrid
                attachments={attachments}
                mezonChannelId={post.mezonChannelId}
                onNotify={(message, variant) => showToast(message, variant ?? 'info')}
              />
            </>
          ) : (
            <LiveXPreview
              authorName={post.authorName}
              text={finalContent}
              includeUrl={includeUrl}
              customUrl={customUrl}
              includeClanInvite={includeClanInvite}
              clanInviteUrl={clanInviteUrl}
              clanInvitePrefix={clanInvitePrefix}
              socialFooterText={combinedSocialFooter}
              attachments={attachments}
            />
          )}
        </div>

        <div className="stack sticky-col">
          <div className="inspector-channel-tabs" role="tablist" aria-label="Kênh xuất bản">
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'auto'}
              className={`inspector-tab-btn${rightTab === 'auto' ? ' active' : ''}`}
              onClick={() => setRightTab('auto')}
            >
              FB &amp; Threads (Tự động)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'x'}
              className={`inspector-tab-btn${rightTab === 'x' ? ' active' : ''}`}
              onClick={() => setRightTab('x')}
            >
              X (Web Intent &amp; Lịch nhắc)
            </button>
          </div>

          {rightTab === 'auto' ? (
            <MultiPlatformPublishCard
              postId={post.id}
              content={finalContent}
              socialFooterText={combinedSocialFooter}
              customUrl={includeUrl ? customUrl : ''}
              attachments={attachments}
              publications={post.publications ?? []}
              onPublicationsChange={(nextPubs) =>
                setPost((current) => (current ? { ...current, publications: nextPubs } : current))
              }
              onNotify={(message, variant) => showToast(message, variant ?? 'info')}
            />
          ) : (
            <>
              <XWebIntentCard
                text={finalContent}
                includeUrl={includeUrl}
                customUrl={customUrl}
                includeClanInvite={includeClanInvite}
                clanInviteUrl={clanInviteUrl}
                clanInvitePrefix={clanInvitePrefix}
                attachmentCount={attachments.length}
                attachments={attachments}
                mezonChannelId={post.mezonChannelId}
                isDuplicate={post.isDuplicate}
                onOpened={(_url, meta) => {
                  setHasOpenedX(true);
                  if (meta?.autoAttachedCount && meta.autoAttachedCount > 0) {
                    const failedNote =
                      meta.failedCount && meta.failedCount > 0
                        ? ` (${meta.failedCount} ảnh không tải được từ CDN)`
                        : '';
                    showToast(
                      `Đã mở X và tự đính kèm ${meta.autoAttachedCount} ảnh${failedNote}. Sau khi bấm Post trên X, hãy nhấn "Đánh dấu đã đăng".`,
                      meta.failedCount && meta.failedCount > 0 ? 'info' : 'success',
                    );
                  } else if (meta?.failedCount && meta.failedCount > 0) {
                    showToast(
                      `Đã mở X nhưng ${meta.failedCount} ảnh không tải được qua Extension — hãy Copy ảnh hoặc chuột phải dán vào X.`,
                      'error',
                    );
                  } else {
                    showToast(
                      'Đã mở khung soạn thảo X. Sau khi bấm Post trên X, hãy nhấn "Đánh dấu đã đăng".',
                      'info',
                    );
                  }
                }}
              />

              <PostStatusActions
                status={post.status}
                postedAt={post.postedAt}
                highlighted={showPostPublishCue}
                submitting={updatingStatus}
                onRequestStatus={setPendingStatusAction}
              />

              <AlarmPanel
                alarm={post.alarm ?? null}
                authorMezonId={post.authorMezonId}
                authorName={post.authorName}
                onSave={saveAlarm}
                disabled={isPosted || isIgnored}
              />
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={pendingStatusAction === 'posted'}
        title="Xác nhận đánh dấu đã đăng?"
        description={
          hasActiveAlarm
            ? 'Bài viết sẽ chuyển sang trạng thái Đã đăng và báo thức đang bật của bài viết này sẽ tự động tắt.'
            : 'Bài viết sẽ chuyển sang trạng thái Đã đăng và lưu lại thời điểm hoàn tất.'
        }
        confirmLabel="Xác nhận đã đăng"
        confirmVariant="success"
        loading={updatingStatus}
        onConfirm={() => void handleConfirmStatusUpdate()}
        onCancel={() => setPendingStatusAction(null)}
      />

      <ConfirmDialog
        open={pendingStatusAction === 'ignored'}
        title="Xác nhận bỏ qua bài viết?"
        description="Bài viết sẽ chuyển sang trạng thái Bỏ qua để ẩn khỏi danh sách chờ đăng."
        confirmLabel="Xác nhận bỏ qua"
        confirmVariant="danger"
        loading={updatingStatus}
        onConfirm={() => void handleConfirmStatusUpdate()}
        onCancel={() => setPendingStatusAction(null)}
      />

      <ConfirmDialog
        open={confirmDuplicateDelete}
        title="Đánh dấu trùng lặp & Xóa bài viết?"
        description="Bài viết này sẽ bị xóa vĩnh viễn khỏi hệ thống và không thể hoàn tác."
        confirmLabel="Xác nhận xóa"
        confirmVariant="danger"
        loading={updatingStatus}
        onConfirm={() => void handleConfirmDuplicateDelete()}
        onCancel={() => setConfirmDuplicateDelete(false)}
      />

      <Toast toast={toast} onClose={handleCloseToast} />
    </div>
  );
}
