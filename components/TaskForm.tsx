import { useMemo, useState, type FormEvent } from 'react';
import type { ChecklistItem, Settings, Task } from '../types';
import { classify, clampImportance, formatTimeLeft } from '../utils/classify';
import { QUADRANTS } from '../utils/quadrants';
import { fromLocalInput, newId, toLocalInput } from '../utils/storage';

interface Props {
  initial: Task | null;
  settings: Settings;
  /** Mô tả lịch sẽ nhận nhắc nhở, null nếu chưa đăng nhập Google hoặc tài khoản không có lịch */
  calendarTarget: string | null;
  /** Đang bật gửi tự động: không cần ô tích, việc luôn được gửi lên lịch */
  autoSync: boolean;
  onCancel: () => void;
  onSave: (task: Task, syncCalendar: boolean) => void;
}

function defaultDeadline(): string {
  const d = new Date(Date.now() + 2 * 24 * 3_600_000);
  d.setMinutes(0, 0, 0);
  return d.toISOString();
}

function importanceLabel(value: number): string {
  if (value >= 8) return 'Rất quan trọng';
  if (value >= 4) return 'Quan trọng';
  if (value >= 1) return 'Hơi quan trọng';
  if (value === 0) return 'Trung lập';
  if (value >= -4) return 'Ít quan trọng';
  if (value >= -7) return 'Không quan trọng';
  return 'Hoàn toàn không quan trọng';
}

export default function TaskForm({ initial, settings, calendarTarget, autoSync, onCancel, onSave }: Props) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [deadline, setDeadline] = useState(toLocalInput(initial?.deadline ?? defaultDeadline()));
  const [importance, setImportance] = useState(initial?.importance ?? 5);
  const [checklist, setChecklist] = useState<ChecklistItem[]>(initial?.checklist ?? []);
  const [newItem, setNewItem] = useState('');
  const [syncCalendar, setSyncCalendar] = useState(
    initial ? Boolean(initial.calendarEventId) : Boolean(calendarTarget)
  );
  const [error, setError] = useState('');

  const preview = useMemo(() => {
    if (!deadline) return null;
    const iso = fromLocalInput(deadline);
    if (Number.isNaN(Date.parse(iso))) return null;
    const draft = { deadline: iso, importance } as Task;
    const now = Date.now();
    return {
      quadrant: QUADRANTS[classify(draft, settings, now)],
      timeLeft: formatTimeLeft(Date.parse(iso) - now),
    };
  }, [deadline, importance, settings]);

  function addItem() {
    const text = newItem.trim();
    if (!text) return;
    setChecklist((list) => [...list, { id: newId(), text, done: false }]);
    setNewItem('');
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError('Hãy nhập tên công việc.');
    if (!deadline || !preview) return setError('Hãy chọn deadline hợp lệ.');
    const pending = newItem.trim();
    const items = pending ? [...checklist, { id: newId(), text: pending, done: false }] : checklist;
    const task: Task = {
      id: initial?.id ?? newId(),
      createdAt: initial?.createdAt ?? new Date().toISOString(),
      completed: initial?.completed ?? false,
      calendarEventId: initial?.calendarEventId,
      calendarId: initial?.calendarId,
      calendarSyncedAt: initial?.calendarSyncedAt,
      title: title.trim(),
      deadline: fromLocalInput(deadline),
      importance: clampImportance(importance),
      checklist: items.filter((i) => i.text.trim()),
    };
    onSave(task, syncCalendar);
  }

  const importanceColor =
    importance > settings.importanceThreshold ? 'text-indigo-700' : 'text-slate-500';

  return (
    <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-slate-900/40 p-0 sm:p-4">
      <form
        onSubmit={submit}
        className="w-full sm:max-w-lg max-h-[95vh] overflow-y-auto bg-white rounded-t-2xl sm:rounded-2xl shadow-xl p-5 space-y-5"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{initial ? 'Sửa công việc' : 'Thêm công việc'}</h2>
          <button type="button" onClick={onCancel} className="text-slate-400 hover:text-slate-700 text-2xl leading-none" aria-label="Đóng">
            ×
          </button>
        </div>

        <label className="block">
          <span className="text-sm font-medium">Công việc chính</span>
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ví dụ: Nộp báo cáo quý"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </label>

        <label className="block">
          <span className="text-sm font-medium">Deadline</span>
          <input
            type="datetime-local"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </label>

        <div>
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-medium">Mức độ quan trọng</span>
            <span className={`text-sm font-semibold ${importanceColor}`}>
              {importance > 0 ? `+${importance}` : importance} · {importanceLabel(importance)}
            </span>
          </div>
          <input
            type="range"
            min={-10}
            max={10}
            step={1}
            value={importance}
            onChange={(e) => setImportance(Number(e.target.value))}
            className="mt-2 w-full"
            aria-label="Mức độ quan trọng từ -10 đến 10"
          />
          <div className="flex justify-between text-xs text-slate-400">
            <span>-10</span>
            <span>0</span>
            <span>+10</span>
          </div>
        </div>

        <div>
          <span className="text-sm font-medium">Checklist đầu việc</span>
          <ul className="mt-2 space-y-2">
            {checklist.map((item, index) => (
              <li key={item.id} className="flex items-center gap-2">
                <span className="text-xs text-slate-400 w-5 text-right">{index + 1}.</span>
                <input
                  value={item.text}
                  onChange={(e) =>
                    setChecklist((list) =>
                      list.map((i) => (i.id === item.id ? { ...i, text: e.target.value } : i))
                    )
                  }
                  className="flex-1 rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setChecklist((list) => list.filter((i) => i.id !== item.id))}
                  className="text-slate-400 hover:text-rose-600 px-1"
                  aria-label="Xoá đầu việc"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            <input
              value={newItem}
              onChange={(e) => setNewItem(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addItem();
                }
              }}
              placeholder="Thêm đầu việc rồi nhấn Enter"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <button type="button" onClick={addItem} className="rounded-lg bg-slate-100 hover:bg-slate-200 px-3 text-sm font-medium">
              Thêm
            </button>
          </div>
        </div>

        {autoSync && calendarTarget && (
          <p className="text-xs text-slate-500">
            📅 Khi lưu, công việc được tự động gửi vào {calendarTarget}. Tắt gửi tự động trong Cài đặt nếu muốn tự chọn.
          </p>
        )}

        {!autoSync && (
          <label className={`flex items-start gap-2 ${calendarTarget ? '' : 'opacity-60'}`}>
            <input
              type="checkbox"
              checked={syncCalendar && Boolean(calendarTarget)}
              disabled={!calendarTarget}
              onChange={(e) => setSyncCalendar(e.target.checked)}
              className="mt-1"
            />
            <span className="text-sm">
              Gửi nhắc nhở sang Google Calendar
              <span className="block text-xs text-slate-500">
                {calendarTarget
                  ? `Gửi vào ${calendarTarget}. Samsung Calendar sẽ hiện nhắc nhở nếu điện thoại đồng bộ tài khoản này.`
                  : 'Đăng nhập tài khoản Google có Google Calendar (nút ở góc trên) để bật.'}
              </span>
            </span>
          </label>
        )}

        {preview && (
          <div className={`rounded-xl border px-3 py-2 text-sm ${preview.quadrant.classes.panel}`}>
            Sẽ xếp vào <strong className={preview.quadrant.classes.header}>{preview.quadrant.title}</strong>{' '}
            <span className="text-slate-500">({preview.quadrant.axes}, {preview.timeLeft})</span>
          </div>
        )}

        {error && <p className="text-sm text-rose-600">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded-lg px-4 py-2 text-sm hover:bg-slate-100">
            Huỷ
          </button>
          <button type="submit" className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-medium">
            Lưu
          </button>
        </div>
      </form>
    </div>
  );
}
