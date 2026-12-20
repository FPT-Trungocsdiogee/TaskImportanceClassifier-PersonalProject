import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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

/** "A", "B", "C" và 2 việc khác */
function listNames(titles: string[]): string {
  const names = titles.slice(0, 3).map((n) => `"${n}"`).join(', ');
  return titles.length > 3 ? `${names} và ${titles.length - 3} việc khác` : names;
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
  /** Tiến độ khi gửi hàng loạt (tự động) hoặc xoá toàn bộ sự kiện */
  const [bulk, setBulk] = useState<{ action: 'send' | 'delete'; done: number; total: number } | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const accountRef = useRef(account);
  accountRef.current = account;
  const inflight = useRef(new Set<string>());
  const resyncAfter = useRef(new Set<string>());
  const bulkRunning = useRef(false);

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

  /** Ghi danh sách công việc mới; cập nhật ref ngay để các bước đồng bộ sau đọc được bản mới nhất */
  function commitTasks(next: Task[]) {
    tasksRef.current = next;
    setTasks(next);
  }

  /** Đã đăng nhập tài khoản có lịch đang chọn (đọc từ ref để dùng được ngay sau khi đăng nhập) */
  function calendarReadyNow(): boolean {
    const acc = accountRef.current;
    return isGoogleLoginEnabled() && Boolean(acc?.calendars.some((c) => c.id === settingsRef.current.calendarId));
  }

  /**
   * Gửi một công việc lên lịch; trả về true nếu thành công.
   * Nếu công việc đang được gửi dở, lần gửi này được xếp hàng để chạy ngay sau đó (tránh tạo sự kiện trùng).
   */
  async function syncTask(taskId: string, interactive: boolean): Promise<boolean> {
    const task = tasksRef.current.find((t) => t.id === taskId);
    if (!task) return false;
    if (inflight.current.has(taskId)) {
      resyncAfter.current.add(taskId);
      return true;
    }
    inflight.current.add(taskId);
    setSyncing(taskId, true);
    const sentKey = contentKey(task);
    try {
      const { eventId, calendarId } = await upsertEvent(
        task,
        settingsRef.current,
        interactive,
        accountRef.current?.email
      );
      commitTasks(
        tasksRef.current.map((t) =>
          t.id === taskId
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
      inflight.current.delete(taskId);
      setSyncing(taskId, false);
      if (resyncAfter.current.delete(taskId) && hasValidToken()) void syncTask(taskId, false);
    }
  }

  /** Việc cần gửi: việc chưa xong chưa có trên lịch, và mọi việc có trên lịch nhưng đã thay đổi */
  function pendingOf(list: Task[]): Task[] {
    return list.filter((t) => (t.calendarEventId ? t.calendarDirty : !isDone(t)));
  }

  /**
   * Gửi tự động mọi việc đang chờ. interactive = true thì mở cửa sổ Google nếu phiên đã hết hạn
   * (chỉ gọi từ thao tác bấm của người dùng); false thì chỉ chạy khi phiên còn hạn.
   */
  async function syncPending(interactive: boolean) {
    if (bulkRunning.current || !calendarReadyNow()) return;
    const ids = pendingOf(tasksRef.current).map((t) => t.id);
    if (ids.length === 0) return;
    if (interactive) {
      try {
        await getAccessToken(true, accountRef.current?.email);
        setConnected(true);
      } catch (err) {
        setConnected(hasValidToken());
        setToast({ kind: 'error', text: (err as Error).message });
        return;
      }
    } else if (!hasValidToken()) {
      return;
    }
    bulkRunning.current = true;
    const failed: string[] = [];
    setBulk({ action: 'send', done: 0, total: ids.length });
    try {
      for (let i = 0; i < ids.length; i++) {
        const task = tasksRef.current.find((t) => t.id === ids[i]);
        if (task && !(await syncTask(task.id, false))) failed.push(task.title);
        setBulk({ action: 'send', done: i + 1, total: ids.length });
      }
    } finally {
      bulkRunning.current = false;
      setBulk(null);
    }
    const sent = ids.length - failed.length;
    if (failed.length === 0) {
      setToast({ kind: 'ok', text: `Đã tự động gửi ${sent} công việc lên Google Calendar.` });
    } else {
      setToast({ kind: 'error', text: `Đã gửi ${sent}/${ids.length} việc. Chưa gửi được ${listNames(failed)}.` });
    }
  }

  /** Xoá mọi sự kiện app đã tạo trên Google Calendar; công việc trong app vẫn giữ nguyên */
  async function deleteAllEvents() {
    if (bulkRunning.current) return;
    const synced = tasksRef.current.filter((t) => t.calendarEventId);
    if (synced.length === 0) return;
    const autoNote = settingsRef.current.autoSync
      ? '\n\nApp sẽ tắt "Tự động gửi lên Google Calendar" để không gửi lại. Bạn có thể bật lại trong Cài đặt.'
      : '';
    const ok = window.confirm(
      `Xoá ${synced.length} sự kiện nhắc việc mà app đã tạo trên Google Calendar?\n\n` +
        `Các công việc trong app vẫn được giữ nguyên. Không thể hoàn tác.${autoNote}`
    );
    if (!ok) return;
    try {
      await getAccessToken(true, accountRef.current?.email);
      setConnected(true);
    } catch (err) {
      setConnected(hasValidToken());
      setToast({ kind: 'error', text: (err as Error).message });
      return;
    }
    if (settingsRef.current.autoSync) applySettings({ ...settingsRef.current, autoSync: false });

    bulkRunning.current = true;
    const failed: string[] = [];
    setBulk({ action: 'delete', done: 0, total: synced.length });
    try {
      for (let i = 0; i < synced.length; i++) {
        const task = synced[i];
        setSyncing(task.id, true);
        try {
          await deleteEvent(task, settingsRef.current, accountRef.current?.email);
          commitTasks(
            tasksRef.current.map((t) =>
              t.id === task.id
                ? { ...t, calendarEventId: undefined, calendarId: undefined, calendarSyncedAt: undefined, calendarDirty: false }
                : t
            )
          );
        } catch {
          failed.push(task.title);
        } finally {
          setSyncing(task.id, false);
        }
        setBulk({ action: 'delete', done: i + 1, total: synced.length });
      }
    } finally {
      bulkRunning.current = false;
      setBulk(null);
    }
    const removed = synced.length - failed.length;
    if (failed.length === 0) {
      setToast({ kind: 'ok', text: `Đã xoá ${removed} sự kiện khỏi Google Calendar.` });
    } else {
      setToast({ kind: 'error', text: `Đã xoá ${removed}/${synced.length} sự kiện. Chưa xoá được ${listNames(failed)}.` });
    }
  }

  /** Đổi cài đặt; nếu đổi lịch hoặc ngưỡng phân loại thì các sự kiện đã gửi cần cập nhật */
  function applySettings(next: Settings) {
    const prev = settingsRef.current;
    settingsRef.current = next;
    setSettings(next);
    const affectsEvents =
      next.calendarId !== prev.calendarId ||
      next.urgentHours !== prev.urgentHours ||
      next.importanceThreshold !== prev.importanceThreshold;
    if (affectsEvents && tasksRef.current.some((t) => t.calendarEventId)) {
      commitTasks(tasksRef.current.map((t) => (t.calendarEventId ? { ...t, calendarDirty: true } : t)));
    }
    const turnedOn = next.autoSync && !prev.autoSync;
    if (next.autoSync && (affectsEvents || turnedOn)) void syncPending(false);
  }

  async function handleSignIn(next: Settings, hint?: string) {
    setSigningIn(true);
    try {
      const acc = await signIn(hint);
      accountRef.current = acc;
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
      if (settingsRef.current.autoSync) void syncPending(false);
    } catch (err) {
      setConnected(hasValidToken());
      setToast({ kind: 'error', text: (err as Error).message });
    } finally {
      setSigningIn(false);
    }
  }

  function handleSignOut() {
    signOut();
    accountRef.current = null;
    setAccount(null);
    setConnected(false);
  }

  /** Sửa một công việc; đang bật gửi tự động thì gửi ngầm lên lịch nếu phiên Google còn hạn */
  function updateTask(id: string, change: (task: Task) => Task) {
    const current = tasksRef.current.find((t) => t.id === id);
    if (!current) return;
    let updated = change(current);
    if (updated.calendarEventId) updated = { ...updated, calendarDirty: true };
    commitTasks(tasksRef.current.map((t) => (t.id === id ? updated : t)));
    const shouldSend = updated.calendarEventId || !isDone(updated);
    if (settingsRef.current.autoSync && calendarReadyNow() && shouldSend && hasValidToken()) {
      void syncTask(id, false);
    }
  }

  function saveTask(task: Task, wantCalendar: boolean) {
    const exists = tasksRef.current.some((t) => t.id === task.id);
    const saved: Task = task.calendarEventId ? { ...task, calendarDirty: true } : task;
    commitTasks(exists ? tasksRef.current.map((t) => (t.id === task.id ? saved : t)) : [...tasksRef.current, saved]);
    setForm({ open: false });

    if (settingsRef.current.autoSync) {
      // Bấm Lưu là thao tác của người dùng nên được phép mở cửa sổ đăng nhập lại nếu cần
      if (calendarReady && (saved.calendarEventId || !isDone(saved))) void syncTask(saved.id, true);
      return;
    }
    if (wantCalendar && calendarReady) {
      void syncTask(saved.id, true);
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
      commitTasks(
        tasksRef.current.map((t) =>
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
    commitTasks(tasksRef.current.filter((t) => t.id !== task.id));
  }

  const pendingTasks = pendingOf(tasks);
  const syncedCount = tasks.filter((t) => t.calendarEventId).length;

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
        onSync={(t) => void syncTask(t.id, true)}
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
          {bulk && (
            <span className="text-xs text-slate-500" role="status">
              {bulk.action === 'send' ? 'Đang gửi lên lịch' : 'Đang xoá sự kiện'} {bulk.done}/{bulk.total}…
            </span>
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

        {calendarReady && settings.autoSync && pendingTasks.length > 0 && !bulk && syncingIds.size === 0 && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-sm flex flex-wrap items-center gap-2">
            <span className="flex-1">
              {pendingTasks.length} việc chưa được gửi lên Google Calendar
              {connected ? '.' : ' vì phiên đăng nhập Google đã hết hạn.'}
            </span>
            <button
              type="button"
              onClick={() => void syncPending(true)}
              className="rounded-lg bg-white border border-amber-300 px-3 py-1 font-medium hover:bg-amber-100"
            >
              {connected ? 'Gửi lại' : 'Đăng nhập lại để gửi'}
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
                onClick={() => commitTasks(sampleTasks())}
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
          autoSync={settings.autoSync}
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
          busy={signingIn || bulk !== null}
          syncedCount={syncedCount}
          deleteProgress={bulk?.action === 'delete' ? bulk : null}
          onDeleteAll={() => void deleteAllEvents()}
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
