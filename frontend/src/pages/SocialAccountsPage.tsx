import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiClient } from '../api/client';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { Toast, type ToastMessage, type ToastVariant } from '../components/common/Toast';
import { EmptyState } from '../components/ui/EmptyState';
import { PLATFORM_LABELS } from '../components/ui/PlatformPublicationBadges';
import type { SocialAccount, SocialPlatform } from '../types/post';
import { formatDateTime } from '../utils/format';

type PlatformTab = 'all' | SocialPlatform;

interface TokenStatusInfo {
  kind: 'ok' | 'expiring' | 'expired' | 'never';
  label: string;
  detail: string;
}

function getTokenStatus(account: SocialAccount): TokenStatusInfo {
  if (!account.hasToken) {
    return {
      kind: 'expired',
      label: 'Thiếu token',
      detail: 'Chưa lưu access token',
    };
  }
  if (!account.tokenExpiresAt) {
    return {
      kind: 'never',
      label: 'Không giới hạn',
      detail: 'Chưa đặt ngày hết hạn (thường dùng cho FB Page Token)',
    };
  }

  const expiresMs = new Date(account.tokenExpiresAt).getTime();
  if (Number.isNaN(expiresMs)) {
    return {
      kind: 'never',
      label: 'Không xác định',
      detail: account.tokenExpiresAt,
    };
  }

  const diffMs = expiresMs - Date.now();
  const formatted = formatDateTime(account.tokenExpiresAt);
  if (diffMs <= 0) {
    return {
      kind: 'expired',
      label: 'Đã hết hạn',
      detail: `Hết hạn lúc ${formatted}`,
    };
  }

  const diffDays = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  if (diffDays <= 7) {
    return {
      kind: 'expiring',
      label: `Còn ${diffDays} ngày`,
      detail: `Hết hạn lúc ${formatted}`,
    };
  }

  return {
    kind: 'ok',
    label: `Còn ${diffDays} ngày`,
    detail: `Hết hạn lúc ${formatted}`,
  };
}

function toDatetimeLocal(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function SocialAccountsPage() {
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [platformTab, setPlatformTab] = useState<PlatformTab>('all');
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Add / Edit form state
  const [showForm, setShowForm] = useState(false);
  const [editingAccount, setEditingAccount] = useState<SocialAccount | null>(null);
  const [formPlatform, setFormPlatform] = useState<SocialPlatform>('facebook');
  const [formAccountName, setFormAccountName] = useState('');
  const [formExternalId, setFormExternalId] = useState('');
  const [formAccessToken, setFormAccessToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [inspectingToken, setInspectingToken] = useState(false);
  const [formTokenExpiresAt, setFormTokenExpiresAt] = useState('');
  const [formIsActive, setFormIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Per-item busy & delete confirm
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SocialAccount | null>(null);
  const [deleting, setDeleting] = useState(false);

  const showToast = useCallback((text: string, variant: ToastVariant = 'info') => {
    setToast({ id: Date.now(), text, variant });
  }, []);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.listSocialAccounts();
      setAccounts(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được danh sách tài khoản mạng xã hội');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const stats = useMemo(() => {
    let active = 0;
    let attention = 0;
    for (const acc of accounts) {
      if (acc.isActive) active += 1;
      const status = getTokenStatus(acc);
      if (status.kind === 'expired' || status.kind === 'expiring') {
        attention += 1;
      }
    }
    return {
      total: accounts.length,
      active,
      inactive: accounts.length - active,
      attention,
    };
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    if (platformTab === 'all') return accounts;
    return accounts.filter((acc) => acc.platform === platformTab);
  }, [accounts, platformTab]);

  const openCreateForm = () => {
    setEditingAccount(null);
    setFormPlatform(platformTab === 'all' ? 'facebook' : platformTab);
    setFormAccountName('');
    setFormExternalId('');
    setFormAccessToken('');
    setShowToken(false);
    setFormTokenExpiresAt('');
    setFormIsActive(true);
    setShowForm(true);
  };

  const openEditForm = (account: SocialAccount) => {
    setEditingAccount(account);
    setFormPlatform(account.platform);
    setFormAccountName(account.accountName);
    setFormExternalId(account.externalId);
    setFormAccessToken('');
    setShowToken(false);
    setFormTokenExpiresAt(toDatetimeLocal(account.tokenExpiresAt));
    setFormIsActive(account.isActive);
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingAccount(null);
    setFormAccessToken('');
    setShowToken(false);
  };

  const setExpiryDaysPreset = (days: number | null) => {
    if (days === null) {
      setFormTokenExpiresAt('');
      return;
    }
    const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    setFormTokenExpiresAt(toDatetimeLocal(target.toISOString()));
  };

  const handleInspectToken = async () => {
    const token = formAccessToken.trim();
    if (!token) {
      showToast('Hãy dán Access Token trước khi tự động lấy thông tin.', 'error');
      return;
    }
    setInspectingToken(true);
    try {
      const info = await apiClient.inspectSocialToken({
        platform: formPlatform,
        access_token: token,
      });
      if (!editingAccount) {
        setFormExternalId(info.externalId);
      }
      setFormAccountName(info.accountName);
      if (formPlatform === 'threads' && !formTokenExpiresAt.trim()) {
        setExpiryDaysPreset(60);
      }
      showToast(`Đã nhận diện ${info.accountName} (ID: ${info.externalId}).`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể đọc thông tin từ Access Token này.',
        'error',
      );
    } finally {
      setInspectingToken(false);
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = formAccountName.trim();
    const trimmedExtId = formExternalId.trim();
    const trimmedToken = formAccessToken.trim();

    if (!trimmedName) {
      showToast('Vui lòng nhập tên tài khoản / Facebook Page.', 'error');
      return;
    }

    let tokenExpiresIso: string | null = null;
    if (formTokenExpiresAt.trim()) {
      const parsed = new Date(formTokenExpiresAt);
      if (Number.isNaN(parsed.getTime())) {
        showToast('Ngày hết hạn token không hợp lệ.', 'error');
        return;
      }
      tokenExpiresIso = parsed.toISOString();
    }

    setSaving(true);
    try {
      if (editingAccount) {
        const updated = await apiClient.updateSocialAccount(editingAccount.id, {
          account_name: trimmedName,
          ...(trimmedToken ? { access_token: trimmedToken } : {}),
          token_expires_at: tokenExpiresIso,
          is_active: formIsActive,
        });
        setAccounts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        showToast(`Đã cập nhật tài khoản "${updated.accountName}".`, 'success');
      } else {
        if (!trimmedExtId) {
          showToast('Vui lòng nhập External ID (FB Page ID hoặc Threads User ID).', 'error');
          setSaving(false);
          return;
        }
        if (!trimmedToken) {
          showToast('Vui lòng nhập Access Token.', 'error');
          setSaving(false);
          return;
        }

        const saved = await apiClient.upsertSocialAccount({
          platform: formPlatform,
          account_name: trimmedName,
          external_id: trimmedExtId,
          access_token: trimmedToken,
          token_expires_at: tokenExpiresIso,
          is_active: formIsActive,
        });
        setAccounts((prev) => {
          const exists = prev.some((a) => a.id === saved.id);
          const next = exists ? prev.map((a) => (a.id === saved.id ? saved : a)) : [...prev, saved];
          return next.sort((a, b) =>
            a.platform === b.platform
              ? a.accountName.localeCompare(b.accountName, 'vi')
              : a.platform.localeCompare(b.platform),
          );
        });
        showToast(`Đã kết nối tài khoản "${saved.accountName}".`, 'success');
      }
      closeForm();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lưu tài khoản thất bại.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (account: SocialAccount) => {
    setTogglingId(account.id);
    try {
      const updated = await apiClient.updateSocialAccount(account.id, {
        is_active: !account.isActive,
      });
      setAccounts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      showToast(
        updated.isActive
          ? `Đã bật tài khoản "${updated.accountName}".`
          : `Đã tắt tài khoản "${updated.accountName}".`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể đổi trạng thái tài khoản.', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await apiClient.deleteSocialAccount(pendingDelete.id);
      setAccounts((prev) => prev.filter((a) => a.id !== pendingDelete.id));
      showToast(`Đã xóa tài khoản "${pendingDelete.accountName}".`, 'success');
      setPendingDelete(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể xóa tài khoản.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div style={{ maxWidth: 1060, margin: '0 auto' }}>
      <header className="calm-header">
        <div className="calm-header-title">
          <h1 className="page-title" style={{ fontSize: 22 }}>
            Tài khoản mạng xã hội
          </h1>
          <span className="count-pill">{stats.total}</span>
        </div>

        <div className="calm-header-controls">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void loadAccounts()}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            Làm mới
          </button>

          <button type="button" className="btn btn-sm btn-accent" onClick={openCreateForm}>
            <Plus size={14} />
            Thêm tài khoản / Page
          </button>
        </div>
      </header>

      <div className="social-kpi-grid">
        <div className="card social-kpi-card">
          <span className="text-muted" style={{ fontSize: 12 }}>
            Tổng tài khoản kết nối
          </span>
          <strong className="social-kpi-value">{stats.total}</strong>
        </div>
        <div className="card social-kpi-card">
          <span className="text-muted" style={{ fontSize: 12 }}>
            Đang hoạt động
          </span>
          <strong className="social-kpi-value text-success">{stats.active}</strong>
        </div>
        <div className="card social-kpi-card">
          <span className="text-muted" style={{ fontSize: 12 }}>
            Đang tắt
          </span>
          <strong className="social-kpi-value">{stats.inactive}</strong>
        </div>
        <div className="card social-kpi-card">
          <span className="text-muted" style={{ fontSize: 12 }}>
            Token cần chú ý (≤ 7 ngày / hết hạn)
          </span>
          <strong className={`social-kpi-value${stats.attention > 0 ? ' text-danger' : ''}`}>
            {stats.attention}
          </strong>
        </div>
      </div>

      {showForm && (
        <section className="card social-form-card" aria-label="Biểu mẫu tài khoản mạng xã hội">
          <div className="section-header" style={{ marginBottom: 14 }}>
            <div>
              <h2 className="section-title">
                {editingAccount
                  ? `Chỉnh sửa: ${editingAccount.accountName}`
                  : 'Kết nối Facebook Page / Threads mới'}
              </h2>
              <p className="section-subtitle" style={{ marginTop: 2 }}>
                Access token được mã hóa AES-256-GCM khi lưu vào cơ sở dữ liệu và không bao giờ hiển
                thị lại qua API.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-ghost btn-icon"
              onClick={closeForm}
              aria-label="Đóng biểu mẫu"
            >
              <X size={16} />
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmitForm(e)} className="social-form-grid">
            <label className="form-field">
              <span className="mp-field-label">Nền tảng</span>
              <select
                className="select"
                value={formPlatform}
                disabled={Boolean(editingAccount)}
                onChange={(e) => setFormPlatform(e.target.value as SocialPlatform)}
              >
                <option value="facebook">Facebook Page</option>
                <option value="threads">Threads</option>
              </select>
            </label>

            <label className="form-field">
              <span className="mp-field-label">Tên hiển thị (Page / Tài khoản)</span>
              <input
                type="text"
                className="input"
                placeholder={formPlatform === 'facebook' ? 'VD: NCC Official Page' : 'VD: @ncc_threads'}
                value={formAccountName}
                onChange={(e) => setFormAccountName(e.target.value)}
                required
              />
            </label>

            <label className="form-field">
              <span className="mp-field-label">
                {formPlatform === 'facebook' ? 'Facebook Page ID' : 'Threads User ID'}
              </span>
              <input
                type="text"
                className="input"
                placeholder={formPlatform === 'facebook' ? 'VD: 1029384756123' : 'VD: 9876543210'}
                value={formExternalId}
                disabled={Boolean(editingAccount)}
                onChange={(e) => setFormExternalId(e.target.value)}
                required={!editingAccount}
              />
            </label>

            <div className="form-field">
              <span className="mp-field-label">
                Access Token {editingAccount ? '(để trống nếu giữ token cũ)' : ''}
              </span>
              <div className="token-input-wrap">
                <input
                  type={showToken ? 'text' : 'password'}
                  className="input"
                  placeholder={editingAccount ? '••••••••••••••••' : 'Nhập Page Access Token / Long-Lived Token'}
                  value={formAccessToken}
                  onChange={(e) => setFormAccessToken(e.target.value)}
                  required={!editingAccount}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-ghost btn-icon token-eye-btn"
                  onClick={() => setShowToken((prev) => !prev)}
                  aria-label={showToken ? 'Ẩn token' : 'Hiện token'}
                >
                  {showToken ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              <div className="token-preset-row">
                <button
                  type="button"
                  className="ai-preset-chip"
                  disabled={inspectingToken || !formAccessToken.trim()}
                  onClick={() => void handleInspectToken()}
                >
                  {inspectingToken ? (
                    <Loader2 size={12} className="spin" />
                  ) : (
                    <Sparkles size={12} />
                  )}
                  Tự lấy ID &amp; Tên từ Token
                </button>
              </div>
            </div>

            <div className="form-field">
              <span className="mp-field-label">Thời hạn Token (tùy chọn)</span>
              <input
                type="datetime-local"
                className="input"
                value={formTokenExpiresAt}
                onChange={(e) => setFormTokenExpiresAt(e.target.value)}
              />
              <div className="token-preset-row">
                <button
                  type="button"
                  className="ai-preset-chip"
                  onClick={() => setExpiryDaysPreset(60)}
                >
                  +60 ngày (Threads)
                </button>
                <button
                  type="button"
                  className="ai-preset-chip"
                  onClick={() => setExpiryDaysPreset(null)}
                >
                  Không đặt hạn (FB Page)
                </button>
              </div>
            </div>

            <div className="form-field" style={{ justifyContent: 'center' }}>
              <label className="mp-checkbox-label" style={{ marginTop: 18 }}>
                <input
                  type="checkbox"
                  checked={formIsActive}
                  onChange={(e) => setFormIsActive(e.target.checked)}
                  style={{ accentColor: 'var(--accent)', width: 16, height: 16, margin: 0 }}
                />
                <span style={{ fontWeight: 600, fontSize: 13 }}>
                  Kích hoạt ngay để nhận lịch đăng bài
                </span>
              </label>
            </div>

            <div className="social-form-actions">
              <button type="button" className="btn btn-sm" onClick={closeForm} disabled={saving}>
                Hủy
              </button>
              <button type="submit" className="btn btn-sm btn-accent" disabled={saving}>
                {saving ? (
                  <>
                    <Loader2 size={14} className="spin" /> Đang lưu...
                  </>
                ) : editingAccount ? (
                  'Lưu thay đổi'
                ) : (
                  'Lưu tài khoản'
                )}
              </button>
            </div>
          </form>
        </section>
      )}

      <div className="toolbar-row" style={{ marginBottom: 14 }}>
        <div className="status-tabs" role="tablist" aria-label="Lọc theo nền tảng">
          {(
            [
              { value: 'all', label: `Tất cả (${accounts.length})` },
              {
                value: 'facebook',
                label: `Facebook (${accounts.filter((a) => a.platform === 'facebook').length})`,
              },
              {
                value: 'threads',
                label: `Threads (${accounts.filter((a) => a.platform === 'threads').length})`,
              },
            ] as Array<{ value: PlatformTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={platformTab === tab.value}
              className={`tab-btn${platformTab === tab.value ? ' active' : ''}`}
              onClick={() => setPlatformTab(tab.value)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <EmptyState
          icon={<AlertTriangle size={20} className="text-danger" />}
          title="Không thể tải danh sách tài khoản"
          description={error}
          action={
            <button type="button" className="btn btn-sm" onClick={() => void loadAccounts()}>
              <RefreshCw size={14} /> Thử lại
            </button>
          }
        />
      ) : loading ? (
        <div className="card" style={{ padding: 28, textAlign: 'center' }}>
          <Loader2 size={20} className="spin text-muted" />
          <p className="text-muted" style={{ margin: '8px 0 0', fontSize: 13 }}>
            Đang tải danh sách tài khoản mạng xã hội...
          </p>
        </div>
      ) : filteredAccounts.length === 0 ? (
        <EmptyState
          icon={<Globe size={20} />}
          title="Chưa có tài khoản nào được kết nối"
          description="Thêm Facebook Page hoặc tài khoản Threads để duyệt lịch đăng tự động từ Dashboard."
          action={
            <button type="button" className="btn btn-sm btn-accent" onClick={openCreateForm}>
              <Plus size={14} /> Thêm tài khoản đầu tiên
            </button>
          }
        />
      ) : (
        <div className="social-accounts-grid">
          {filteredAccounts.map((account) => {
            const tokenStatus = getTokenStatus(account);
            const isToggling = togglingId === account.id;

            return (
              <article
                key={account.id}
                className={`card social-account-card${!account.isActive ? ' is-inactive' : ''}`}
              >
                <div className="social-account-top">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <span className={`mp-platform-pill mp-${account.platform}`}>
                      {PLATFORM_LABELS[account.platform]}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <h3 className="social-account-name">{account.accountName}</h3>
                      <div className="social-account-id">ID: {account.externalId}</div>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={account.isActive}
                    aria-label={
                      account.isActive
                        ? `Tắt tài khoản ${account.accountName}`
                        : `Bật tài khoản ${account.accountName}`
                    }
                    className={`toggle-switch${account.isActive ? ' on' : ''}`}
                    disabled={isToggling}
                    onClick={() => void handleToggleActive(account)}
                    title={account.isActive ? 'Đang bật — bấm để tắt' : 'Đang tắt — bấm để bật'}
                  >
                    <span className="toggle-switch-knob" />
                  </button>
                </div>

                <div className="social-account-meta">
                  <div className="social-meta-row">
                    <span className="social-meta-label">
                      <KeyRound size={13} /> Trạng thái Token
                    </span>
                    <span className={`token-expiry-badge token-${tokenStatus.kind}`} title={tokenStatus.detail}>
                      {tokenStatus.kind === 'ok' || tokenStatus.kind === 'never' ? (
                        <ShieldCheck size={12} />
                      ) : tokenStatus.kind === 'expiring' ? (
                        <Clock size={12} />
                      ) : (
                        <AlertTriangle size={12} />
                      )}
                      {tokenStatus.label}
                    </span>
                  </div>

                  <div className="social-meta-detail">{tokenStatus.detail}</div>

                  <div className="social-meta-row" style={{ marginTop: 4 }}>
                    <span className="social-meta-label">
                      <CheckCircle2 size={13} /> Trạng thái kết nối
                    </span>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: account.isActive ? 'var(--success)' : 'var(--text-muted)',
                      }}
                    >
                      {account.isActive ? 'Đang hoạt động' : 'Tạm tắt'}
                    </span>
                  </div>
                </div>

                <div className="social-account-footer">
                  <span className="text-muted" style={{ fontSize: 11.5 }}>
                    Cập nhật: {formatDateTime(account.updatedAt)}
                  </span>

                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => openEditForm(account)}
                    >
                      <Edit3 size={13} /> Sửa
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost-danger"
                      onClick={() => setPendingDelete(account)}
                    >
                      <Trash2 size={13} /> Xóa
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Xóa tài khoản mạng xã hội?"
        description={
          pendingDelete
            ? `Tài khoản "${pendingDelete.accountName}" (${PLATFORM_LABELS[pendingDelete.platform]}) sẽ bị xóa. Lịch sử bài đã đăng vẫn được giữ lại.`
            : ''
        }
        confirmLabel="Xác nhận xóa"
        confirmVariant="danger"
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
