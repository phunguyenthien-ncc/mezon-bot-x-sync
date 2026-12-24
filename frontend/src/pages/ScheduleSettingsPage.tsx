import {
  AlarmClock,
  Bell,
  BellOff,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiClient } from '../api/client';
import { Toast, type ToastMessage, type ToastVariant } from '../components/common/Toast';
import { AuthorAvatar } from '../components/ui/StatusBadge';
import type { FixedAlarm, MezonContact } from '../types/post';

const DEFAULT_PRESET_TIMES = ['07:00', '09:00', '11:00', '14:00', '17:00', '20:00'];

const WEEKDAYS: Array<{ value: number; label: string }> = [
  { value: 1, label: 'T2' },
  { value: 2, label: 'T3' },
  { value: 3, label: 'T4' },
  { value: 4, label: 'T5' },
  { value: 5, label: 'T6' },
  { value: 6, label: 'T7' },
  { value: 0, label: 'CN' },
];

const WEEKDAY_MAP: Record<number, string> = {
  0: 'CN',
  1: 'T2',
  2: 'T3',
  3: 'T4',
  4: 'T5',
  5: 'T6',
  6: 'T7',
};

export function ScheduleSettingsPage() {
  const [contacts, setContacts] = useState<MezonContact[]>([]);
  const [fixedAlarms, setFixedAlarms] = useState<FixedAlarm[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Contact form & Mezon auto-suggestions
  const [contactUsername, setContactUsername] = useState('');
  const [contactUserId, setContactUserId] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [addingSuggestionId, setAddingSuggestionId] = useState<string | null>(null);
  const [discoveredUsers, setDiscoveredUsers] = useState<Array<{ id: string; name: string }>>([]);
  const [showManualForm, setShowManualForm] = useState(false);

  // Batch Fixed Alarm form
  const [availableTimes, setAvailableTimes] = useState<string[]>(DEFAULT_PRESET_TIMES);
  const [selectedTimes, setSelectedTimes] = useState<string[]>(['07:00', '09:00', '11:00']);
  const [customTimeInput, setCustomTimeInput] = useState('08:00');
  const [repeatMode, setRepeatMode] = useState<'daily' | 'weekdays'>('daily');
  const [repeatDays, setRepeatDays] = useState<number[]>([]);
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [alarmNote, setAlarmNote] = useState('');
  const [savingAlarm, setSavingAlarm] = useState(false);

  // Bulk assign & test DM & delete confirm modal
  const [selectedAlarmIds, setSelectedAlarmIds] = useState<string[]>([]);
  const [bulkAssignContactId, setBulkAssignContactId] = useState<string>('');
  const [bulkAssigning, setBulkAssigning] = useState(false);
  const [testingDmId, setTestingDmId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<
    | { type: 'contact'; contact: MezonContact }
    | { type: 'alarm'; alarm: FixedAlarm }
    | { type: 'bulk-alarms'; count: number }
    | null
  >(null);
  const [deletingModal, setDeletingModal] = useState(false);

  const showToast = useCallback((text: string, variant: ToastVariant = 'info') => {
    setToast({ id: Date.now(), text, variant });
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [contactsData, alarmsData, postsRes] = await Promise.all([
        apiClient.listContacts(),
        apiClient.listFixedAlarms(),
        apiClient.listPosts({ limit: 100 }).catch(() => ({ items: [] })),
      ]);
      setContacts(contactsData);
      setFixedAlarms(alarmsData);

      const userMap = new Map<string, string>();
      for (const item of postsRes.items ?? []) {
        if (item.authorMezonId && !userMap.has(item.authorMezonId)) {
          userMap.set(item.authorMezonId, item.authorName || item.authorMezonId);
        }
      }
      const discovered = Array.from(userMap.entries())
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
      setDiscoveredUsers(discovered);
      if (discovered.length === 0 && contactsData.length === 0) {
        setShowManualForm(true);
      }

      setSelectedContactIds((prev) => {
        const valid = prev.filter((id) => contactsData.some((c) => c.id === id));
        if (valid.length > 0) return valid;
        return contactsData[0] ? [contactsData[0].id] : [];
      });
      setBulkAssignContactId((prev) => {
        if (prev && contactsData.some((c) => c.id === prev)) return prev;
        return contactsData[0]?.id ?? '';
      });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không tải được dữ liệu danh bạ & lịch cố định',
        'error',
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const suggestedUsers = useMemo(() => {
    const existingIds = new Set(contacts.map((c) => c.mezonUserId));
    return discoveredUsers.filter((u) => !existingIds.has(u.id));
  }, [contacts, discoveredUsers]);

  const handleQuickAddSuggestion = async (user: { id: string; name: string }) => {
    setAddingSuggestionId(user.id);
    try {
      const saved = await apiClient.upsertContact({
        username: user.name,
        mezon_user_id: user.id,
      });
      setContacts((prev) => {
        const filtered = prev.filter((c) => c.id !== saved.id);
        return [...filtered, saved].sort((a, b) => a.username.localeCompare(b.username, 'vi'));
      });
      setSelectedContactIds((prev) => (prev.includes(saved.id) ? prev : [...prev, saved.id]));
      setBulkAssignContactId((prev) => prev || saved.id);
      showToast(`Đã thêm nhanh @${saved.username} từ Mezon`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể thêm nhân sự', 'error');
    } finally {
      setAddingSuggestionId(null);
    }
  };

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    const username = contactUsername.trim();
    const mezonUserId = contactUserId.trim();
    if (!username || !mezonUserId) {
      showToast('Vui lòng nhập đầy đủ Tên nhân sự và Mã tài khoản Mezon.', 'error');
      return;
    }
    if (!/^\d{15,20}$/.test(mezonUserId)) {
      showToast(
        'Mã tài khoản Mezon phải là dãy số 15–20 chữ số (vd: 1942867974385831936).',
        'error',
      );
      return;
    }

    setSavingContact(true);
    try {
      const saved = await apiClient.upsertContact({ username, mezon_user_id: mezonUserId });
      setContacts((prev) => {
        const filtered = prev.filter((c) => c.id !== saved.id);
        return [...filtered, saved].sort((a, b) => a.username.localeCompare(b.username, 'vi'));
      });
      setSelectedContactIds((prev) => (prev.includes(saved.id) ? prev : [...prev, saved.id]));
      setBulkAssignContactId((prev) => prev || saved.id);
      setContactUsername('');
      setContactUserId('');
      showToast(
        `Đã thêm @${saved.username} vào danh sách nhân sự`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể lưu người nhận', 'error');
    } finally {
      setSavingContact(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setDeletingModal(true);
    try {
      if (confirmDelete.type === 'contact') {
        const contact = confirmDelete.contact;
        await apiClient.deleteContact(contact.id);
        setContacts((prev) => prev.filter((c) => c.id !== contact.id));
        setSelectedContactIds((prev) => prev.filter((id) => id !== contact.id));
        showToast(`Đã xóa @${contact.username} khỏi danh sách nhân sự`, 'info');
      } else if (confirmDelete.type === 'alarm') {
        const alarm = confirmDelete.alarm;
        await apiClient.deleteFixedAlarm(alarm.id);
        setFixedAlarms((prev) => prev.filter((a) => a.id !== alarm.id));
        setSelectedAlarmIds((prev) => prev.filter((id) => id !== alarm.id));
        showToast(`Đã xóa lịch nhắc lúc ${alarm.alarmTime}`, 'info');
      } else if (confirmDelete.type === 'bulk-alarms') {
        const idsToDelete = [...selectedAlarmIds];
        await Promise.all(idsToDelete.map((id) => apiClient.deleteFixedAlarm(id)));
        const deletedSet = new Set(idsToDelete);
        setFixedAlarms((prev) => prev.filter((a) => !deletedSet.has(a.id)));
        setSelectedAlarmIds([]);
        showToast(`Đã xóa ${idsToDelete.length} lịch nhắc`, 'info');
      }
      setConfirmDelete(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Xóa thất bại', 'error');
    } finally {
      setDeletingModal(false);
    }
  };

  const toggleTimeChip = (time: string) => {
    setSelectedTimes((prev) =>
      prev.includes(time) ? prev.filter((t) => t !== time) : [...prev, time].sort(),
    );
  };

  const handleAddCustomTime = () => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(customTimeInput)) {
      showToast('Giờ phải đúng định dạng HH:mm.', 'error');
      return;
    }
    if (!availableTimes.includes(customTimeInput)) {
      setAvailableTimes((prev) => [...prev, customTimeInput].sort());
    }
    if (!selectedTimes.includes(customTimeInput)) {
      setSelectedTimes((prev) => [...prev, customTimeInput].sort());
    }
  };

  const handleRemoveTimeChip = (time: string) => {
    setAvailableTimes((prev) => prev.filter((t) => t !== time));
    setSelectedTimes((prev) => prev.filter((t) => t !== time));
  };

  const toggleRepeatDay = (day: number) => {
    setRepeatDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b),
    );
  };

  const toggleContactSelection = (contactId: string) => {
    setSelectedContactIds((prev) =>
      prev.includes(contactId) ? prev.filter((id) => id !== contactId) : [...prev, contactId],
    );
  };

  const handleBulkCreateFixedAlarms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedTimes.length === 0) {
      showToast('Vui lòng chọn ít nhất 1 khung giờ.', 'error');
      return;
    }
    if (repeatMode === 'weekdays' && repeatDays.length === 0) {
      showToast('Vui lòng chọn ít nhất 1 thứ (T2–CN) hoặc chọn Hằng ngày.', 'error');
      return;
    }

    const chosenContacts = contacts.filter((c) => selectedContactIds.includes(c.id));
    if (chosenContacts.length === 0) {
      showToast('Vui lòng thêm và chọn ít nhất 1 người nhận trong Danh bạ.', 'error');
      return;
    }

    setSavingAlarm(true);
    try {
      const result = await apiClient.bulkCreateFixedAlarms({
        alarm_times: selectedTimes,
        repeat_days: repeatMode === 'daily' ? [] : repeatDays,
        timezone: 'Asia/Ho_Chi_Minh',
        contacts: chosenContacts.map((c) => ({
          contact_id: c.id,
          target_mezon_user_id: c.mezonUserId,
          target_username: c.username,
        })),
        note: alarmNote.trim() || null,
        is_enabled: true,
      });

      if (result.createdCount > 0) {
        setFixedAlarms((prev) =>
          [...prev, ...result.created].sort((a, b) => a.alarmTime.localeCompare(b.alarmTime)),
        );
        showToast(`Đã tạo ${result.createdCount} khung giờ báo thức cố định`, 'success');
      } else {
        showToast('Các khung giờ cho người nhận đã chọn đều đã tồn tại.', 'info');
      }
      setAlarmNote('');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể tạo giờ báo thức cố định',
        'error',
      );
    } finally {
      setSavingAlarm(false);
    }
  };

  const handleToggleFixedAlarm = async (alarm: FixedAlarm) => {
    try {
      const updated = await apiClient.updateFixedAlarm(alarm.id, {
        is_enabled: !alarm.isEnabled,
      });
      setFixedAlarms((prev) => prev.map((a) => (a.id === alarm.id ? updated : a)));
      showToast(
        updated.isEnabled
          ? `Đã bật báo thức ${updated.alarmTime}`
          : `Đã tắt báo thức ${updated.alarmTime}`,
        'info',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể cập nhật báo thức', 'error');
    }
  };

  const handleReassignFixedAlarm = async (alarm: FixedAlarm, contactId: string) => {
    const contact = contacts.find((c) => c.id === contactId);
    if (!contact) return;

    try {
      const updated = await apiClient.updateFixedAlarm(alarm.id, {
        contact_id: contact.id,
        target_mezon_user_id: contact.mezonUserId,
        target_username: contact.username,
      });
      setFixedAlarms((prev) => prev.map((a) => (a.id === alarm.id ? updated : a)));
      showToast(
        `Đã gán khung giờ ${updated.alarmTime} cho @${updated.targetUsername}`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gán người nhận', 'error');
    }
  };

  const handleTestDm = async (alarm: FixedAlarm) => {
    setTestingDmId(alarm.id);
    try {
      const res = await apiClient.testFixedAlarmDm(alarm.id);
      if (res.sent) {
        showToast(`Bot đã gửi tin nhắn nhắc thử tới @${alarm.targetUsername}!`, 'success');
      } else {
        showToast(
          `Không gửi được tin nhắn tới @${alarm.targetUsername} (kiểm tra lại mã Mezon hoặc kết nối Bot).`,
          'error',
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gửi DM thử nghiệm thất bại', 'error');
    } finally {
      setTestingDmId(null);
    }
  };

  const allAlarmsSelected = useMemo(
    () => fixedAlarms.length > 0 && fixedAlarms.every((a) => selectedAlarmIds.includes(a.id)),
    [fixedAlarms, selectedAlarmIds],
  );

  const toggleSelectAllAlarms = () => {
    if (allAlarmsSelected) {
      setSelectedAlarmIds([]);
    } else {
      setSelectedAlarmIds(fixedAlarms.map((a) => a.id));
    }
  };

  const toggleSelectAlarm = (alarmId: string) => {
    setSelectedAlarmIds((prev) =>
      prev.includes(alarmId) ? prev.filter((id) => id !== alarmId) : [...prev, alarmId],
    );
  };

  const handleBulkAssign = async () => {
    const contact = contacts.find((c) => c.id === bulkAssignContactId);
    if (!contact || selectedAlarmIds.length === 0) return;

    setBulkAssigning(true);
    try {
      const res = await apiClient.bulkAssignFixedAlarms({
        ids: selectedAlarmIds,
        contact_id: contact.id,
        target_mezon_user_id: contact.mezonUserId,
        target_username: contact.username,
      });
      setFixedAlarms((prev) =>
        prev.map((a) =>
          selectedAlarmIds.includes(a.id)
            ? {
                ...a,
                contactId: contact.id,
                targetMezonUserId: contact.mezonUserId,
                targetUsername: contact.username,
              }
            : a,
        ),
      );
      setSelectedAlarmIds([]);
      showToast(`Đã phân công @${contact.username} cho ${res.updatedCount} lịch nhắc`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Phân công hàng loạt thất bại', 'error');
    } finally {
      setBulkAssigning(false);
    }
  };

  const formatRepeatSummary = (days: number[]) => {
    if (!Array.isArray(days) || days.length === 0) return 'Hằng ngày';
    return days.map((d) => WEEKDAY_MAP[d] ?? String(d)).join(', ');
  };

  return (
    <div style={{ maxWidth: 1120, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <header className="calm-header" style={{ marginBottom: 0 }}>
        <div>
          <div className="calm-header-title">
            <h1 className="page-title" style={{ fontSize: 22 }}>
              Nhân sự & Lịch nhắc cố định
            </h1>
            <span className="count-pill">{contacts.length} nhân sự</span>
            <span className="count-pill">{fixedAlarms.length} lịch nhắc</span>
          </div>
          <p className="section-subtitle" style={{ marginTop: 4 }}>
            Quản lý nhân sự phụ trách đăng bài và thiết lập khung giờ bot tự động nhắn nhắc trên Mezon.
          </p>
        </div>
      </header>

      <div className="settings-grid">
        {/* Left Sidebar: Contacts */}
        <section className="card settings-card sticky-col">
          <div className="section-header" style={{ marginBottom: 14 }}>
            <div>
              <h2 className="section-title">
                <Users size={16} />
                Danh sách nhân sự ({contacts.length})
              </h2>
              <p className="section-subtitle">
                Nhân sự được lưu sẽ xuất hiện để chọn nhanh khi tạo lịch nhắc.
              </p>
            </div>
          </div>

          {/* Saved contacts first */}
          {loading ? (
            <div className="text-muted" style={{ fontSize: 13, padding: '8px 0' }}>
              Đang tải danh sách...
            </div>
          ) : contacts.length === 0 ? (
            <div className="contact-empty-hint">
              {suggestedUsers.length > 0
                ? 'Chưa có nhân sự nào — bấm 1 chạm vào gợi ý bên dưới để thêm ngay.'
                : 'Chưa có nhân sự nào. Hãy thêm người đầu tiên bên dưới.'}
            </div>
          ) : (
            <div className="contact-list">
              {contacts.map((contact) => (
                <div key={contact.id} className="contact-row">
                  <div className="contact-row-main">
                    <AuthorAvatar
                      name={contact.username}
                      avatarUrl={contact.avatarUrl}
                      size={32}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div className="contact-name">@{contact.username}</div>
                      <div className="contact-id">{contact.mezonUserId}</div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn btn-sm btn-ghost btn-icon contact-del-btn"
                    onClick={() => setConfirmDelete({ type: 'contact', contact })}
                    title="Xóa nhân sự"
                    aria-label={`Xóa @${contact.username}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {suggestedUsers.length > 0 && (
            <div className="suggested-users-box" style={{ marginTop: 14, marginBottom: 0 }}>
              <div className="suggested-users-title">
                <Sparkles size={13} />
                <span>Chọn nhanh từ Mezon (1 chạm)</span>
              </div>
              <div className="suggested-users-list">
                {suggestedUsers.map((user) => {
                  const busy = addingSuggestionId === user.id;
                  return (
                    <button
                      key={user.id}
                      type="button"
                      className="suggested-user-chip"
                      onClick={() => void handleQuickAddSuggestion(user)}
                      disabled={busy || savingContact}
                      title={`Thêm @${user.name} (${user.id})`}
                    >
                      {busy ? <Loader2 size={12} className="spin" /> : <Plus size={12} />}
                      <span>@{user.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div style={{ marginTop: 14 }}>
            <button
              type="button"
              className="manual-toggle-btn"
              onClick={() => setShowManualForm((prev) => !prev)}
              aria-expanded={showManualForm}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <UserPlus size={14} />
                Thêm nhân sự thủ công
              </span>
              {showManualForm ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {showManualForm && (
              <form
                onSubmit={handleAddContact}
                className="settings-form"
                style={{ marginTop: 12, gap: 12 }}
              >
                <div className="form-field">
                  <label className="field-label" htmlFor="contact-username">
                    Tên nhân sự
                  </label>
                  <input
                    id="contact-username"
                    type="text"
                    className="input"
                    value={contactUsername}
                    onChange={(e) => setContactUsername(e.target.value)}
                    placeholder="vd: phu.nguyenthien"
                    disabled={savingContact}
                    required
                  />
                </div>

                <div className="form-field">
                  <label className="field-label" htmlFor="contact-userid">
                    Mã tài khoản Mezon (User ID)
                  </label>
                  <input
                    id="contact-userid"
                    type="text"
                    className="input"
                    value={contactUserId}
                    onChange={(e) => setContactUserId(e.target.value)}
                    placeholder="15–20 chữ số, vd: 1942867974385831936"
                    disabled={savingContact}
                    required
                  />
                </div>

                <button type="submit" className="btn btn-accent btn-full" disabled={savingContact}>
                  {savingContact ? <Loader2 size={15} className="spin" /> : <UserPlus size={15} />}
                  Lưu nhân sự
                </button>
              </form>
            )}
          </div>
        </section>

        {/* Right Main Area: Fixed Alarms */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Card 1: Create Batch Fixed Alarms */}
          <section className="card settings-card">
            <div className="section-header" style={{ marginBottom: 16 }}>
              <div>
                <h2 className="section-title">
                  <AlarmClock size={16} />
                  Tạo nhanh lịch nhắc cố định
                </h2>
                <p className="section-subtitle">
                  Chọn khung giờ, tần suất và nhân sự phụ trách để tạo nhiều lịch nhắc cùng lúc.
                </p>
              </div>
            </div>

            <form onSubmit={handleBulkCreateFixedAlarms} className="settings-form">
              <div className="form-field">
                <div className="field-label-row">
                  <span className="field-label">Khung giờ nhắc (giờ VN)</span>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() =>
                      setSelectedTimes(
                        selectedTimes.length === availableTimes.length ? [] : [...availableTimes],
                      )
                    }
                  >
                    {selectedTimes.length === availableTimes.length
                      ? 'Bỏ chọn hết'
                      : 'Chọn tất cả'}
                  </button>
                </div>

                <div className="chip-group">
                  {availableTimes.map((time) => {
                    const active = selectedTimes.includes(time);
                    return (
                      <div key={time} className={`time-chip-pill ${active ? 'selected' : ''}`}>
                        <button
                          type="button"
                          className="time-chip-main"
                          onClick={() => toggleTimeChip(time)}
                          disabled={savingAlarm}
                          aria-pressed={active}
                        >
                          {time}
                        </button>
                        <button
                          type="button"
                          className="time-chip-remove"
                          onClick={() => handleRemoveTimeChip(time)}
                          disabled={savingAlarm}
                          title={`Xóa khung giờ ${time}`}
                          aria-label={`Xóa khung giờ ${time}`}
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}

                  <div className="inline-time-adder">
                    <input
                      type="time"
                      className="inline-time-input"
                      value={customTimeInput}
                      onChange={(e) => setCustomTimeInput(e.target.value)}
                      disabled={savingAlarm}
                      aria-label="Thêm khung giờ tùy chỉnh"
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ whiteSpace: 'nowrap' }}
                      onClick={handleAddCustomTime}
                      disabled={savingAlarm}
                    >
                      <Plus size={13} /> Thêm giờ
                    </button>
                  </div>
                </div>
              </div>

              <div className="settings-two-col">
                <div className="form-field">
                  <span className="field-label">Tần suất nhắc</span>
                  <div className="segmented-control">
                    <button
                      type="button"
                      className={`segmented-btn ${repeatMode === 'daily' ? 'active' : ''}`}
                      onClick={() => setRepeatMode('daily')}
                      disabled={savingAlarm}
                    >
                      Hằng ngày
                    </button>
                    <button
                      type="button"
                      className={`segmented-btn ${repeatMode === 'weekdays' ? 'active' : ''}`}
                      onClick={() => setRepeatMode('weekdays')}
                      disabled={savingAlarm}
                    >
                      Theo thứ (T2–CN)
                    </button>
                  </div>

                  {repeatMode === 'weekdays' && (
                    <div className="weekday-grid" style={{ marginTop: 8 }}>
                      {WEEKDAYS.map((day) => {
                        const selected = repeatDays.includes(day.value);
                        return (
                          <button
                            key={day.value}
                            type="button"
                            className={`weekday-chip ${selected ? 'selected' : ''}`}
                            onClick={() => toggleRepeatDay(day.value)}
                            disabled={savingAlarm}
                            aria-pressed={selected}
                          >
                            {day.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="form-field">
                  <div className="field-label-row">
                    <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <UserCheck size={13} />
                      Nhân sự nhận nhắc ({selectedContactIds.length})
                    </span>
                    {contacts.length > 1 && (
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() =>
                          setSelectedContactIds(
                            selectedContactIds.length === contacts.length
                              ? []
                              : contacts.map((c) => c.id),
                          )
                        }
                      >
                        {selectedContactIds.length === contacts.length
                          ? 'Bỏ chọn hết'
                          : 'Chọn tất cả'}
                      </button>
                    )}
                  </div>

                  {contacts.length === 0 ? (
                    <div className="contact-empty-hint" style={{ marginTop: 2 }}>
                      Hãy thêm nhân sự ở cột bên trái trước.
                    </div>
                  ) : (
                    <div className="chip-group">
                      {contacts.map((c) => {
                        const active = selectedContactIds.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            className={`chip-btn ${active ? 'selected' : ''}`}
                            onClick={() => toggleContactSelection(c.id)}
                            disabled={savingAlarm}
                            aria-pressed={active}
                            title={`ID: ${c.mezonUserId}`}
                          >
                            {active && <Check size={13} />}
                            <span>@{c.username}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="settings-submit-row">
                <input
                  id="fixed-alarm-note"
                  type="text"
                  className="input"
                  value={alarmNote}
                  onChange={(e) => setAlarmNote(e.target.value)}
                  placeholder="Lời nhắn nhắc nhở tùy chọn (vd: Nhắc kiểm tra bài chờ đăng buổi sáng)..."
                  disabled={savingAlarm}
                  aria-label="Lời nhắn nhắc nhở"
                />
                <button
                  type="submit"
                  className="btn btn-accent"
                  disabled={
                    savingAlarm || selectedTimes.length === 0 || selectedContactIds.length === 0
                  }
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                >
                  {savingAlarm ? <Loader2 size={15} className="spin" /> : <Plus size={15} />}
                  Tạo {selectedTimes.length * Math.max(1, selectedContactIds.length)} lịch nhắc
                </button>
              </div>
            </form>
          </section>

          {/* Card 2: Active Fixed Alarms + Bulk Assign + Test DM */}
          <section className="card settings-card">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                marginBottom: 14,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <h2 className="section-title" style={{ margin: 0 }}>
                  Lịch nhắc đang hoạt động ({fixedAlarms.length})
                </h2>
                <p className="section-subtitle" style={{ margin: '2px 0 0' }}>
                  Chọn nhiều lịch để đổi người phụ trách hàng loạt, hoặc bấm{' '}
                  <strong>Gửi thử</strong> để kiểm tra tin nhắn.
                </p>
              </div>

              {fixedAlarms.length > 0 && (
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 13,
                    cursor: 'pointer',
                    userSelect: 'none',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={allAlarmsSelected}
                    onChange={toggleSelectAllAlarms}
                  />
                  <span>Chọn tất cả</span>
                </label>
              )}
            </div>

            {selectedAlarmIds.length > 0 && contacts.length > 0 && (
              <div className="bulk-assign-bar">
                <span style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap' }}>
                  Đã chọn {selectedAlarmIds.length} lịch
                </span>
                <select
                  className="select"
                  style={{ padding: '6px 10px', fontSize: 13, width: 'auto', minWidth: 160, flex: '1 1 160px', maxWidth: 240 }}
                  value={bulkAssignContactId}
                  onChange={(e) => setBulkAssignContactId(e.target.value)}
                  disabled={bulkAssigning}
                  aria-label="Chọn người nhận nhắc mới"
                >
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      @{c.username}
                    </option>
                  ))}
                </select>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-accent"
                    onClick={() => void handleBulkAssign()}
                    disabled={bulkAssigning || !bulkAssignContactId}
                  >
                    {bulkAssigning ? 'Đang cập nhật...' : 'Đổi người nhận'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() =>
                      setConfirmDelete({ type: 'bulk-alarms', count: selectedAlarmIds.length })
                    }
                    disabled={bulkAssigning}
                  >
                    <Trash2 size={13} /> Xóa
                  </button>
                </div>
              </div>
            )}

            {loading ? (
              <div className="text-muted" style={{ fontSize: 13 }}>
                Đang tải danh sách khung giờ...
              </div>
            ) : fixedAlarms.length === 0 ? (
              <div className="alarms-empty-state">
                <span className="alarms-empty-icon" aria-hidden="true">
                  <AlarmClock size={20} />
                </span>
                <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text)' }}>
                  Chưa có lịch nhắc cố định nào
                </div>
                <div className="text-muted" style={{ fontSize: 12.5 }}>
                  Chọn khung giờ và bấm <strong>Tạo lịch nhắc</strong> ở bảng phía trên để bắt đầu.
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {fixedAlarms.map((alarm) => {
                  const days = Array.isArray(alarm.repeatDays) ? alarm.repeatDays : [];
                  const isChecked = selectedAlarmIds.includes(alarm.id);
                  const isTesting = testingDmId === alarm.id;

                  return (
                    <div
                      key={alarm.id}
                      className={`alarm-slot-card${isChecked ? ' selected' : ''}${
                        !alarm.isEnabled ? ' disabled' : ''
                      }`}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectAlarm(alarm.id)}
                            aria-label={`Chọn khung giờ ${alarm.alarmTime}`}
                            style={{ width: 16, height: 16, cursor: 'pointer' }}
                          />
                          <strong style={{ fontSize: 18 }}>{alarm.alarmTime}</strong>
                          <span
                            className={`badge ${
                              alarm.isEnabled ? 'badge-scheduled' : 'badge-ignored'
                            }`}
                          >
                            {alarm.isEnabled ? (
                              <>
                                <Bell size={11} /> Đang bật
                              </>
                            ) : (
                              <>
                                <BellOff size={11} /> Đang tắt
                              </>
                            )}
                          </span>
                          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {formatRepeatSummary(days)}
                          </span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <button
                            type="button"
                            className="btn"
                            style={{ padding: '5px 10px', fontSize: 12 }}
                            onClick={() => void handleTestDm(alarm)}
                            disabled={isTesting}
                            title="Gửi thử 1 tin nhắn nhắc nhở qua Mezon ngay bây giờ"
                          >
                            {isTesting ? (
                              <Loader2 size={13} className="spin" />
                            ) : (
                              <Send size={13} />
                            )}
                            {isTesting ? 'Đang gửi...' : 'Gửi thử'}
                          </button>

                          <label className="switch" title="Bật/tắt khung giờ">
                            <input
                              type="checkbox"
                              checked={alarm.isEnabled}
                              onChange={() => void handleToggleFixedAlarm(alarm)}
                            />
                            <span className="switch-slider" />
                          </label>

                          <button
                            type="button"
                            className="btn btn-danger"
                            style={{ padding: '6px 10px', fontSize: 12 }}
                            onClick={() => setConfirmDelete({ type: 'alarm', alarm })}
                            title="Xóa lịch nhắc"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 12,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ fontSize: 13 }}>
                          Nhắc cho:{' '}
                          <strong title={`Mezon ID: ${alarm.targetMezonUserId}`}>
                            @{alarm.targetUsername}
                          </strong>
                        </div>

                        {contacts.length > 0 && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                              Đổi người:
                            </span>
                            <select
                              className="select"
                              style={{ padding: '4px 8px', fontSize: 12, width: 'auto' }}
                              value={alarm.contactId ?? ''}
                              onChange={(e) => {
                                if (e.target.value) {
                                  void handleReassignFixedAlarm(alarm, e.target.value);
                                }
                              }}
                            >
                              <option value="" disabled>
                                Chọn từ danh bạ...
                              </option>
                              {contacts.map((c) => (
                                <option key={c.id} value={c.id}>
                                  @{c.username}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>

                      {alarm.note && (
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          Ghi chú: {alarm.note}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {confirmDelete && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-delete-title"
          onClick={() => {
            if (!deletingModal) setConfirmDelete(null);
          }}
        >
          <div className="modal-dialog" onClick={(event) => event.stopPropagation()}>
            <h2 id="settings-delete-title" style={{ margin: '0 0 8px', fontSize: 18 }}>
              {confirmDelete.type === 'contact'
                ? 'Xác nhận xóa nhân sự'
                : confirmDelete.type === 'alarm'
                  ? 'Xác nhận xóa lịch nhắc'
                  : 'Xác nhận xóa hàng loạt lịch nhắc'}
            </h2>
            <p style={{ margin: '0 0 18px', fontSize: 14, color: 'var(--text-muted)' }}>
              {confirmDelete.type === 'contact'
                ? `Bạn có chắc chắn muốn xóa nhân sự @${confirmDelete.contact.username} khỏi danh sách?`
                : confirmDelete.type === 'alarm'
                  ? `Bạn có chắc chắn muốn xóa lịch nhắc lúc ${confirmDelete.alarm.alarmTime} của @${confirmDelete.alarm.targetUsername}?`
                  : `Bạn có chắc chắn muốn xóa ${confirmDelete.count} lịch nhắc đã chọn? Hành động này không thể hoàn tác.`}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                className="btn"
                onClick={() => setConfirmDelete(null)}
                disabled={deletingModal}
              >
                Hủy
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void handleConfirmDelete()}
                disabled={deletingModal}
              >
                <Trash2 size={14} /> {deletingModal ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
