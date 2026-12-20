import { useEffect, useState } from 'react';
import type { GoogleAccount, Settings } from '../types';

interface Props {
  settings: Settings;
  /** config.ts có Client ID hay không; không có thì ẩn phần đăng nhập Google */
  googleEnabled: boolean;
  account: GoogleAccount | null;
  connected: boolean;
  busy: boolean;
  /** Số công việc đang có sự kiện trên Google Calendar */
  syncedCount: number;
  /** Tiến độ khi đang xoá toàn bộ sự kiện */
  deleteProgress: { done: number; total: number } | null;
  onDeleteAll: () => void;
  onSignIn: (settings: Settings, hint?: string) => void;
  onSignOut: () => void;
  onSave: (settings: Settings) => void;
  onClose: () => void;
}

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export default function SettingsModal({
  settings,
  googleEnabled,
  account,
  connected,
  busy,
  syncedCount,
  deleteProgress,
  onDeleteAll,
  onSignIn,
  onSignOut,
  onSave,
  onClose,
}: Props) {
  const [urgentHours, setUrgentHours] = useState(String(settings.urgentHours));
  const [threshold, setThreshold] = useState(String(settings.importanceThreshold));
  const [calendarId, setCalendarId] = useState(settings.calendarId);
  const [autoSync, setAutoSync] = useState(settings.autoSync);

  // Sau khi đăng nhập, App có thể tự chọn lịch mặc định
  useEffect(() => setCalendarId(settings.calendarId), [settings.calendarId]);
  // Xoá toàn bộ sự kiện sẽ tắt gửi tự động
  useEffect(() => setAutoSync(settings.autoSync), [settings.autoSync]);

  function collect(): Settings {
    const hours = Number(urgentHours);
    const thr = Number(threshold);
    return {
      urgentHours: Number.isFinite(hours) && hours > 0 ? hours : settings.urgentHours,
      importanceThreshold: Number.isFinite(thr) ? Math.max(-10, Math.min(9, Math.round(thr))) : settings.importanceThreshold,
      calendarId,
      autoSync,
    };
  }

  const noCalendar = account !== null && account.calendars.length === 0;

  return (
    <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-slate-900/40 p-0 sm:p-4">
      <div className="w-full sm:max-w-lg max-h-[95vh] overflow-y-auto bg-white rounded-t-2xl sm:rounded-2xl shadow-xl p-5 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Cài đặt</h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 text-2xl leading-none" aria-label="Đóng">
            ×
          </button>
        </div>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-700">Nhắc nhở sang Samsung Calendar</h3>

          {googleEnabled && !account && (
            <div className="space-y-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const next = collect();
                  onSave(next);
                  onSignIn(next);
                }}
                className="w-full flex items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-sm font-medium disabled:opacity-50"
              >
                <GoogleLogo />
                {busy ? 'Đang đăng nhập…' : 'Đăng nhập bằng Google'}
              </button>
              <p className="text-xs text-slate-500">
                Dùng tài khoản Google có Google Calendar. App chỉ xin quyền tạo và sửa sự kiện nhắc việc, đọc danh sách lịch,
                tên và email của bạn.
              </p>
            </div>
          )}

          {googleEnabled && account && (
            <div className="rounded-xl border border-slate-200 p-3 space-y-3">
              <div className="flex items-center gap-3">
                {account.picture ? (
                  <img src={account.picture} alt="" referrerPolicy="no-referrer" className="w-10 h-10 rounded-full" />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-semibold">
                    {account.name.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">{account.name}</p>
                  <p className="text-xs text-slate-500 truncate">{account.email}</p>
                </div>
                <span className={`text-xs ${connected ? 'text-emerald-700' : 'text-slate-400'}`}>
                  {connected ? '● Đang kết nối' : '○ Phiên đã hết hạn'}
                </span>
              </div>

              {noCalendar ? (
                <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
                  Tài khoản này không có Google Calendar nào ghi được (có thể tổ chức đã tắt dịch vụ Lịch). Hãy đổi sang tài
                  khoản Google khác.
                </p>
              ) : (
                <label className="block">
                  <span className="text-sm">Gửi nhắc nhở vào lịch</span>
                  <select
                    value={calendarId}
                    onChange={(e) => setCalendarId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    {account.calendars.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.summary}
                        {c.primary ? ' (lịch chính)' : ''}
                      </option>
                    ))}
                  </select>
                  {!connected && (
                    <span className="text-xs text-slate-500">
                      Lần tới khi gửi lên lịch, Google sẽ hỏi đăng nhập lại nhanh cho {account.email}.
                    </span>
                  )}
                </label>
              )}

              {!noCalendar && (
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={autoSync}
                    onChange={(e) => setAutoSync(e.target.checked)}
                    className="mt-1 h-4 w-4"
                  />
                  <span className="text-sm">
                    Tự động gửi lên Google Calendar
                    <span className="block text-xs text-slate-500">
                      {autoSync
                        ? 'Công việc mới và công việc vừa sửa được gửi lên lịch ngay, không cần bấm nút.'
                        : 'Chỉ gửi khi bạn bấm 📅 Gửi lên lịch trên từng thẻ, hoặc tích ô khi thêm công việc.'}
                    </span>
                  </span>
                </label>
              )}

              <div className="flex flex-wrap gap-2 text-sm">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSignIn(collect(), account.email)}
                  className="rounded-lg px-3 py-1.5 hover:bg-slate-100 disabled:opacity-50"
                >
                  {connected ? 'Làm mới danh sách lịch' : 'Đăng nhập lại'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSignIn(collect())}
                  className="rounded-lg px-3 py-1.5 hover:bg-slate-100 disabled:opacity-50"
                >
                  Đổi tài khoản
                </button>
                <button type="button" onClick={onSignOut} className="ml-auto rounded-lg px-3 py-1.5 text-rose-600 hover:bg-rose-50">
                  Đăng xuất
                </button>
              </div>

              {(syncedCount > 0 || deleteProgress) && (
                <div className="border-t border-slate-200 pt-3 space-y-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onDeleteAll}
                    className="rounded-lg border border-rose-200 px-3 py-1.5 text-sm font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                  >
                    🗑{' '}
                    {deleteProgress
                      ? `Đang xoá ${deleteProgress.done}/${deleteProgress.total}…`
                      : `Xoá tất cả ${syncedCount} sự kiện đã gửi lên lịch`}
                  </button>
                  <p className="text-xs text-slate-500">
                    Chỉ xoá các sự kiện nhắc việc do app tạo từ trình duyệt này; công việc trong app vẫn giữ nguyên.
                  </p>
                </div>
              )}
            </div>
          )}

          <details className="text-xs text-slate-600 rounded-lg bg-slate-50 p-3">
            <summary className="cursor-pointer font-medium">Hiện nhắc nhở trên Samsung Calendar</summary>
            {googleEnabled ? (
              <ol className="mt-2 list-decimal pl-4 space-y-1">
                <li>
                  Trên điện thoại: <b>Cài đặt → Tài khoản và sao lưu → Quản lý tài khoản →</b> chọn tài khoản Google vừa đăng
                  nhập <b>→ Đồng bộ tài khoản</b>, bật <b>Lịch</b>.
                </li>
                <li>
                  Mở <b>Samsung Calendar → ☰</b>, bật hiển thị lịch đã chọn ở trên.
                </li>
                <li>
                  Hoặc không cần đăng nhập: bấm <b>📥 Tải .ics</b> rồi mở file bằng Samsung Calendar.
                </li>
              </ol>
            ) : (
              <p className="mt-2">
                Bấm <b>📥 Tải .ics</b> trên một thẻ (hoặc <b>📥 Tải tất cả .ics</b> ở thanh trên), mở file vừa tải trên điện
                thoại, chọn <b>Samsung Calendar</b> rồi bấm <b>Lưu</b>.
              </p>
            )}
            <p className="mt-2">
              Mỗi công việc thành một sự kiện tại thời điểm deadline, kèm nhắc nhở lúc việc chuyển sang nhóm khẩn cấp và trước
              hạn (1 ngày, 3 giờ, 30 phút với việc quan trọng; 1 giờ với việc ít quan trọng).
            </p>
          </details>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-700">Cách phân loại</h3>
          <label className="block">
            <span className="text-sm">Khẩn cấp khi còn ít hơn hoặc bằng (giờ)</span>
            <input
              type="number"
              min={1}
              value={urgentHours}
              onChange={(e) => setUrgentHours(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            <span className="text-xs text-slate-500">Mặc định 48 giờ (2 ngày). Việc đã quá hạn luôn là khẩn cấp.</span>
          </label>
          <label className="block">
            <span className="text-sm">Quan trọng khi điểm lớn hơn</span>
            <input
              type="number"
              min={-10}
              max={9}
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            <span className="text-xs text-slate-500">Mặc định 0: điểm từ +1 đến +10 là quan trọng, từ -10 đến 0 là ít quan trọng.</span>
          </label>
        </section>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm hover:bg-slate-100">
            Huỷ
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(collect());
              onClose();
            }}
            className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-medium"
          >
            Lưu
          </button>
        </div>
      </div>
    </div>
  );
}
