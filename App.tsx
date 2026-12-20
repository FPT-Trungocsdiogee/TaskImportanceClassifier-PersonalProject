import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_SETTINGS, type GoogleAccount, type Settings, type Task } from './types';
import { groupByQuadrant, isDone } from './utils/classify';
import { QUADRANTS, QUADRANT_ORDER } from './utils/quadrants';
import { newId, useLocalStorage } from './utils/storage';
import { downloadAllIcs } from './utils/calendarEvent';
import {
  deleteEvent,
  hasValidToken,
  loadGis,
  getAccessToken,
  isGoogleLoginEnabled,
  signIn,
  signOut,
  upsertEvent,
} from './services/googleCalendar';
import Quadrant from './components/Quadrant';
import TaskCard from './components/TaskCard';
import TaskForm from './components/TaskForm';
import SettingsModal from './components/SettingsModal';

const TICK_MS = 30_000;
const HOUR = 3_600_000;

type Toast = { text: string; kind: 'ok' | 'error' };
type FormState = { open: false } | { open: true; task: Task | null };

/** Phần nội dung của công việc, để biết có thay đổi trong lúc đang đồng bộ hay không */
function contentKey(task: Task): string {
  const { title, deadline, importance, checklist, completed } = task;
  return JSON.stringify({ title, deadline, importance, checklist, completed });
}

function sampleTasks(): Task[] {
  const at = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
  const items = (...texts: string[]) => texts.map((text) => ({ id: newId(), text, done: false }));
  const base = { completed: false, createdAt: new Date().toISOString() };
  return [
    { ...base, id: newId(), title: 'Nộp báo cáo quý', deadline: at(20), importance: 9, checklist: items('Tổng hợp số liệu', 'Viết nhận xét', 'Gửi trưởng phòng duyệt') },
    { ...base, id: newId(), title: 'Ôn thi chứng chỉ IELTS', deadline: at(24 * 20), importance: 8, checklist: items('Luyện Listening', 'Viết 2 bài Writing Task 2', 'Thi thử') },
    { ...base, id: newId(), title: 'Trả lời email nhà cung cấp', deadline: at(5), importance: -2, checklist: items('Kiểm tra báo giá', 'Gửi phản hồi') },
    { ...base, id: newId(), title: 'Sắp xếp lại ảnh trong điện thoại', deadline: at(24 * 10), importance: -6, checklist: [] },
  ];
}

export default function App() {
  const [tasks, setTasks] = useLocalStorage<Task[]>('eisenhower.tasks', []);
  const [settings, setSettings] = useLocalStorage<Settings>('eisenhower.settings', DEFAULT_SETTINGS);
  const [account, setAccount] = useLocalStorage<GoogleAccount | null>('eisenhower.account', null);
  const [now, setNow] = useState(() => Date.now());
  const [form, setForm] = useState<FormState>({ open: false });
  const [showSettings, setShowSettings] = useState(false);
  const [syncingIds, setSyncingIds] = useState<Set<string>>(() => new Set());
  const [connected, setConnected] = useState(hasValidToken());
  const [signingIn, setSigningIn] = useState(false);
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const accountRef = useRef(account);
  accountRef.current = account;

  const googleEnabled = isGoogleLoginEnabled();
  const selectedCalendar = account?.calendars.find((c) => c.id === settings.calendarId) ?? null;
  const calendarReady = Boolean(googleEnabled && account && selectedCalendar);

  // Phân loại lại theo thời gian thực
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      setNow(Date.now());
      setConnected(hasValidToken());
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Tải sẵn thư viện Google để cửa sổ đăng nhập mở ngay khi bấm (tránh bị chặn popup)
  useEffect(() => {
    if (googleEnabled) loadGis().catch(() => {});
  }, [googleEnabled]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const { quadrants, done } = useMemo(() => groupByQuadrant(tasks, settings, now), [tasks, settings, now]);
  /** Công việc chưa hoàn thành, theo thứ tự ô rồi deadline (dùng cho nút tải tất cả .ics) */
  const openTasks = useMemo(() => QUADRANT_ORDER.flatMap((id) => quadrants[id]), [quadrants]);
  const overdueCount = useMemo(
    () => tasks.filter((t) => !isDone(t) && Date.parse(t.deadline) < now).length,
    [tasks, now]
  );

  const setSyncing = (id: string, on: boolean) =>
    setSyncingIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  /** Gửi một công việc lên lịch; trả về true nếu thành công */
  const syncTask = useCallback(
    async (task: Task, interactive: boolean): Promise<boolean> => {
      setSyncing(task.id, true);
      const sentKey = contentKey(task);
      try {
        const { eventId, calendarId } = await upsertEvent(
          task,
          settingsRef.current,
          interactive,
          accountRef.current?.email
        );
        setTasks((list) =>
          list.map((t) =>
            t.id === task.id
              ? {
                  ...t,
                  calendarEventId: eventId,
                  calendarId,
                  calendarSyncedAt: new Date().toISOString(),
                  calendarDirty: contentKey(t) !== sentKey,
                }
              : t
          )
        );
        setConnected(true);
        if (interactive) setToast({ kind: 'ok', text: `Đã gửi "${task.title}" lên Google Calendar.` });
        return true;
      } catch (err) {
        setConnected(hasValidToken());
        if (interactive) setToast({ kind: 'error', text: (err as Error).message });
        return false;
      } finally {
        setSyncing(task.id, false);
      }
    },
    [setTasks]
  );

  /** Đổi cài đặt; nếu đổi lịch hoặc ngưỡng phân loại thì các sự kiện đã gửi cần cập nhật */
  function applySettings(next: Settings) {
    const prev = settingsRef.current;
    settingsRef.current = next;
    setSettings(next);
    const affectsEvents =
      next.calendarId !== prev.calendarId ||
      next.urgentHours !== prev.urgentHours ||
      next.importanceThreshold !== prev.importanceThreshold;
    if (!affectsEvents) return;
    const synced = tasksRef.current.filter((t) => t.calendarEventId).map((t) => ({ ...t, calendarDirty: true }));
    if (synced.length === 0) return;
    setTasks((list) => list.map((t) => (t.calendarEventId ? { ...t, calendarDirty: true } : t)));
    if (hasValidToken()) synced.forEach((t) => syncTask(t, false));
  }

  async function handleSignIn(next: Settings, hint?: string) {
    setSigningIn(true);
    try {
      const acc = await signIn(hint);
      setAccount(acc);
      setConnected(true);
      if (acc.calendars.length === 0) {
        setToast({
          kind: 'error',
          text: `Tài khoản ${acc.email} không có Google Calendar nào ghi được. Hãy dùng tài khoản khác.`,
        });
        return;
      }
      // Giữ lịch đang chọn nếu tài khoản này có, không thì dùng lịch chính
      const keep = acc.calendars.some((c) => c.id === next.calendarId);
      applySettings({ ...next, calendarId: keep ? next.calendarId : acc.calendars[0].id });
      setToast({ kind: 'ok', text: `Đã đăng nhập ${acc.email}.` });
    } catch (err) {
      setConnected(hasValidToken());
      setToast({ kind: 'error', text: (err as Error).message });
    } finally {
      setSigningIn(false);
    }
  }

  function handleSignOut() {
    signOut();
    setAccount(null);
    setConnected(false);
  }

  /** Sửa một công việc; nếu đã có trên lịch thì đánh dấu cần cập nhật và đồng bộ ngầm khi có thể */
  function updateTask(id: string, change: (task: Task) => Task) {
    const current = tasksRef.current.find((t) => t.id === id);
    if (!current) return;
    let updated = change(current);
    if (updated.calendarEventId) updated = { ...updated, calendarDirty: true };
    setTasks((list) => list.map((t) => (t.id === id ? updated : t)));
    if (updated.calendarEventId && hasValidToken()) syncTask(updated, false);
  }

  function saveTask(task: Task, wantCalendar: boolean) {
    const exists = tasksRef.current.some((t) => t.id === task.id);
    const saved: Task = task.calendarEventId ? { ...task, calendarDirty: true } : task;
    setTasks((list) => (exists ? list.map((t) => (t.id === task.id ? saved : t)) : [...list, saved]));
    setForm({ open: false });

    if (wantCalendar && calendarReady) {
      syncTask(saved, true);
    } else if (!wantCalendar && task.calendarEventId) {
      if (window.confirm('Bạn đã bỏ chọn nhắc nhở. Xoá sự kiện này khỏi Google Calendar?')) {
        removeEvent(task);
      }
    }
  }

  async function removeEvent(task: Task) {
    if (!task.calendarEventId) return;
    setSyncing(task.id, true);
    try {
      await deleteEvent(task, settings, account?.email);
      setTasks((list) =>
        list.map((t) =>
          t.id === task.id
            ? { ...t, calendarEventId: undefined, calendarId: undefined, calendarSyncedAt: undefined, calendarDirty: false }
            : t
        )
      );
      setConnected(true);
    } catch (err) {
      setToast({ kind: 'error', text: (err as Error).message });
    } finally {
      setSyncing(task.id, false);
    }
  }

  async function deleteTask(task: Task) {
    const withEvent = Boolean(task.calendarEventId && googleEnabled && account);
    const message = withEvent
      ? `Xoá "${task.title}" và cả sự kiện nhắc nhở trên Google Calendar?`
      : `Xoá "${task.title}"?`;
    if (!window.confirm(message)) return;
    if (withEvent) {
      try {
        await deleteEvent(task, settings, account?.email);
      } catch (err) {
        setToast({ kind: 'error', text: `Đã xoá công việc nhưng chưa xoá được sự kiện: ${(err as Error).message}` });
      }
    }
    setTasks((list) => list.filter((t) => t.id !== task.id));
  }

  const dirtyTasks = tasks.filter((t) => t.calendarEventId && t.calendarDirty);
  /** Việc chưa hoàn thành, cộng việc đã xong mà sự kiện trên lịch chưa cập nhật (để đổi thành ✅ và bỏ nhắc) */
  const bulkTargets = tasks.filter((t) => !isDone(t) || (t.calendarEventId && t.calendarDirty));

  /** Gửi tất cả lên Google Calendar: đăng nhập (nếu cần) một lần rồi gửi lần lượt từng việc */
  async function syncAll() {
    const ids = bulkTargets.map((t) => t.id);
    if (ids.length === 0 || bulk) return;
    try {
      await getAccessToken(true, accountRef.current?.email);
      setConnected(true);
    } catch (err) {
      setConnected(hasValidToken());
      setToast({ kind: 'error', text: (err as Error).message });
      return;
    }
    const failed: string[] = [];
    setBulk({ done: 0, total: ids.length });
    for (let i = 0; i < ids.length; i++) {
      const task = tasksRef.current.find((t) => t.id === ids[i]);
      if (task && !(await syncTask(task, false))) failed.push(task.title);
      setBulk({ done: i + 1, total: ids.length });
    }
    setBulk(null);
    const sent = ids.length - failed.length;
    if (failed.length === 0) {
      setToast({ kind: 'ok', text: `Đã gửi ${sent} công việc lên Google Calendar.` });
    } else {
      const names = failed.slice(0, 3).map((n) => `"${n}"`).join(', ');
      const more = failed.length > 3 ? ` và ${failed.length - 3} việc khác` : '';
      setToast({
        kind: 'error',
        text: `Đã gửi ${sent}/${ids.length} việc. Chưa gửi được ${names}${more}, hãy thử lại.`,
      });
    }
  }

  function renderCard(task: Task) {
    return (
      <TaskCard
        key={task.id}
        task={task}
        settings={settings}
        now={now}
        calendarReady={calendarReady}
        syncing={syncingIds.has(task.id)}
        onToggleItem={(taskId, itemId) =>
          updateTask(taskId, (t) => ({
            ...t,
            checklist: t.checklist.map((i) => (i.id === itemId ? { ...i, done: !i.done } : i)),
          }))
        }
        onToggleComplete={(taskId) =>
          updateTask(taskId, (t) => {
            if (isDone(t)) {
              // Mở lại: bỏ cờ hoàn thành; nếu checklist đã xong hết thì bỏ tích mục cuối
              const allDone = t.checklist.length > 0 && t.checklist.every((i) => i.done);
              const checklist = allDone
                ? t.checklist.map((i, idx) => (idx === t.checklist.length - 1 ? { ...i, done: false } : i))
                : t.checklist;
              return { ...t, completed: false, checklist };
            }
            return { ...t, completed: true };
          })
        }
        onEdit={(t) => setForm({ open: true, task: t })}
        onDelete={deleteTask}
        onSync={(t) => syncTask(t, true)}
      />
    );
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[12rem]">
            <h1 className="text-xl font-bold">Ma trận Eisenhower</h1>
            <p className="text-xs text-slate-500">
              Khẩn cấp: còn ≤ {settings.urgentHours} giờ đến deadline · Quan trọng: điểm &gt; {settings.importanceThreshold}
            </p>
          </div>
          {googleEnabled && account && (
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="flex items-center gap-2 rounded-full border border-slate-200 pl-1 pr-3 py-1 text-xs hover:bg-slate-50"
              title={selectedCalendar ? `Nhắc nhở gửi vào lịch "${selectedCalendar.summary}"` : 'Tài khoản chưa có lịch'}
            >
              {account.picture ? (
                <img src={account.picture} alt="" referrerPolicy="no-referrer" className="w-6 h-6 rounded-full" />
              ) : (
                <span className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-semibold">
                  {account.name.charAt(0).toUpperCase()}
                </span>
              )}
              <span className="max-w-[10rem] truncate">{account.email}</span>
              <span className={connected && selectedCalendar ? 'text-emerald-600' : 'text-slate-400'}>●</span>
            </button>
          )}
          {googleEnabled && !account && (
            <button
              type="button"
              disabled={signingIn}
              onClick={() => handleSignIn(settings)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50 disabled:opacity-50"
            >
              {signingIn ? 'Đang đăng nhập…' : 'Đăng nhập Google'}
            </button>
          )}
          {calendarReady && (
            <button
              type="button"
              disabled={bulk !== null || bulkTargets.length === 0}
              onClick={syncAll}
              className="rounded-lg px-3 py-2 text-sm text-indigo-700 hover:bg-indigo-50 disabled:opacity-40 disabled:hover:bg-transparent"
              title="Gửi mọi công việc chưa hoàn thành lên Google Calendar (và cập nhật các sự kiện đã thay đổi), kèm các mốc nhắc"
            >
              {bulk ? `Đang gửi ${bulk.done}/${bulk.total}…` : '📅 Gửi tất cả lên lịch'}
            </button>
          )}
          <button
            type="button"
            disabled={openTasks.length === 0}
            onClick={() => {
              downloadAllIcs(openTasks, settings);
              setToast({ kind: 'ok', text: `Đã tải file lịch gồm ${openTasks.length} công việc chưa hoàn thành.` });
            }}
            className="rounded-lg px-3 py-2 text-sm hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-transparent"
            title="Tải một file .ics chứa mọi công việc chưa hoàn thành, kèm các mốc nhắc. Mở bằng Samsung Calendar, không cần đăng nhập."
          >
            📥 Tải tất cả .ics
          </button>
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="rounded-lg px-3 py-2 text-sm hover:bg-slate-100"
          >
            ⚙ Cài đặt
          </button>
          <button
            type="button"
            onClick={() => setForm({ open: true, task: null })}
            className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-medium"
          >
            + Thêm công việc
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-5 space-y-4">
        {(overdueCount > 0 || quadrants.do.length > 0) && (
          <div className="rounded-xl bg-rose-600 text-white px-4 py-2.5 text-sm">
            {quadrants.do.length > 0 && (
              <span>
                <b>{quadrants.do.length}</b> việc cần làm ngay.{' '}
              </span>
            )}
            {overdueCount > 0 && (
              <span>
                <b>{overdueCount}</b> việc đã quá hạn.
              </span>
            )}
          </div>
        )}

        {dirtyTasks.length > 0 && !connected && calendarReady && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-sm flex flex-wrap items-center gap-2">
            <span className="flex-1">{dirtyTasks.length} việc đã thay đổi nhưng lịch chưa được cập nhật.</span>
            <button
              type="button"
              onClick={async () => {
                for (const t of dirtyTasks) await syncTask(t, true);
              }}
              className="rounded-lg bg-white border border-amber-300 px-3 py-1 font-medium hover:bg-amber-100"
            >
              Đăng nhập lại & cập nhật lịch
            </button>
          </div>
        )}

        {tasks.length === 0 && (
          <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-6 text-center space-y-3">
            <p className="font-medium">Chưa có công việc nào.</p>
            <p className="text-sm text-slate-500">
              Nhập công việc chính, các đầu việc cần làm, deadline và chấm mức quan trọng từ -10 đến 10. App sẽ tự xếp vào 4 ô
              và tự chuyển ô khi deadline đến gần.
            </p>
            <div className="flex justify-center gap-2">
              <button
                type="button"
                onClick={() => setForm({ open: true, task: null })}
                className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-medium"
              >
                + Thêm công việc đầu tiên
              </button>
              <button
                type="button"
                onClick={() => setTasks(sampleTasks())}
                className="rounded-lg px-4 py-2 text-sm hover:bg-slate-100"
              >
                Xem ví dụ
              </button>
            </div>
          </div>
        )}

        <div className="grid gap-3 md:grid-cols-[1.75rem_1fr_1fr]">
          <div className="hidden md:block" />
          <div className="hidden md:block text-center text-xs font-semibold uppercase tracking-wide text-slate-500">
            Khẩn cấp
          </div>
          <div className="hidden md:block text-center text-xs font-semibold uppercase tracking-wide text-slate-500">
            Chưa khẩn cấp
          </div>
          {QUADRANT_ORDER.map((id, index) => (
            <FragmentWithAxis key={id} index={index}>
              <Quadrant meta={QUADRANTS[id]} count={quadrants[id].length}>
                {quadrants[id].map(renderCard)}
              </Quadrant>
            </FragmentWithAxis>
          ))}
        </div>

        {done.length > 0 && (
          <details className="rounded-2xl bg-white border border-slate-200 p-4">
            <summary className="cursor-pointer font-semibold text-emerald-700">Đã hoàn thành ({done.length})</summary>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">{done.map(renderCard)}</div>
          </details>
        )}
      </main>

      {form.open && (
        <TaskForm
          initial={form.task}
          settings={settings}
          calendarTarget={
            calendarReady && account && selectedCalendar ? `lịch "${selectedCalendar.summary}" của ${account.email}` : null
          }
          onCancel={() => setForm({ open: false })}
          onSave={saveTask}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          googleEnabled={googleEnabled}
          account={account}
          connected={connected}
          busy={signingIn}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onSave={applySettings}
          onClose={() => setShowSettings(false)}
        />
      )}

      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] rounded-xl px-4 py-2.5 text-sm shadow-lg ${
            toast.kind === 'ok' ? 'bg-slate-900 text-white' : 'bg-rose-600 text-white'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

/** Đặt nhãn trục dọc "Quan trọng / Ít quan trọng" trước ô đầu mỗi hàng (chỉ trên màn hình rộng) */
function FragmentWithAxis({ index, children }: { index: number; children: ReactNode }) {
  const label = index === 0 ? 'Quan trọng' : index === 2 ? 'Ít quan trọng' : null;
  return (
    <>
      {label && (
        <div className="hidden md:flex items-center justify-center">
          <span className="[writing-mode:vertical-rl] rotate-180 text-xs font-semibold uppercase tracking-wide text-slate-500">
            {label}
          </span>
        </div>
      )}
      {children}
    </>
  );
}
