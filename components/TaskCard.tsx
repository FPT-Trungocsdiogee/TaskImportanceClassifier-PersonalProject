import { useState } from 'react';
import type { Settings, Task } from '../types';
import { classify, formatTimeLeft, isDone, msLeft, progress } from '../utils/classify';
import { QUADRANTS } from '../utils/quadrants';
import { formatDeadline } from '../utils/storage';
import { templateUrl } from '../services/googleCalendar';
import { downloadTaskIcs } from '../utils/calendarEvent';

interface Props {
  task: Task;
  settings: Settings;
  now: number;
  /** Đã đăng nhập tài khoản Google có lịch: gửi thẳng lên lịch. Chưa thì dùng link "Thêm vào lịch". */
  calendarReady: boolean;
  syncing: boolean;
  onToggleItem: (taskId: string, itemId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
  onSync: (task: Task) => void;
}

export default function TaskCard({
  task,
  settings,
  now,
  calendarReady,
  syncing,
  onToggleItem,
  onToggleComplete,
  onEdit,
  onDelete,
  onSync,
}: Props) {
  const done = isDone(task);
  const [open, setOpen] = useState(!done && task.checklist.length > 0 && task.checklist.length <= 4);
  const left = msLeft(task, now);
  const overdue = left < 0;
  const { done: doneCount, total } = progress(task);
  const quadrant = QUADRANTS[classify(task, settings, now)];
  const percent = total ? Math.round((doneCount / total) * 100) : 0;

  let calendarLabel = 'Gửi lên lịch';
  if (syncing) calendarLabel = 'Đang gửi…';
  else if (task.calendarEventId && task.calendarDirty) calendarLabel = 'Cập nhật lịch';
  else if (task.calendarEventId) calendarLabel = 'Đã có trên lịch';

  return (
    <article className={`rounded-xl bg-white border border-slate-200 shadow-sm p-3 ${done ? 'opacity-70' : ''}`}>
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <h3 className={`font-medium leading-snug break-words ${done ? 'line-through text-slate-500' : ''}`}>
            {task.title}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {formatDeadline(task.deadline)} ·{' '}
            <span className={overdue && !done ? 'text-rose-600 font-semibold' : 'font-medium text-slate-700'}>
              {formatTimeLeft(left)}
            </span>
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
            task.importance > settings.importanceThreshold ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-600'
          }`}
          title="Mức độ quan trọng"
        >
          {task.importance > 0 ? `+${task.importance}` : task.importance}
        </span>
      </div>

      {total > 0 && (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="w-full flex items-center gap-2 text-xs text-slate-600"
            aria-expanded={open}
          >
            <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div className={`h-full ${done ? 'bg-emerald-500' : quadrant.classes.accent}`} style={{ width: `${percent}%` }} />
            </div>
            <span className="tabular-nums">
              {doneCount}/{total}
            </span>
            <span className="text-slate-400">{open ? '▲' : '▼'}</span>
          </button>
          {open && (
            <ul className="mt-2 space-y-1">
              {task.checklist.map((item) => (
                <li key={item.id}>
                  <label className="flex items-start gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={item.done}
                      onChange={() => onToggleItem(task.id, item.id)}
                      className="mt-0.5"
                    />
                    <span className={item.done ? 'line-through text-slate-400' : ''}>{item.text}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
        <button
          type="button"
          onClick={() => onToggleComplete(task.id)}
          className={`rounded-md px-2 py-1 font-medium ${
            done ? 'bg-slate-100 hover:bg-slate-200' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
          }`}
        >
          {done ? 'Mở lại' : 'Hoàn thành'}
        </button>
        <button type="button" onClick={() => onEdit(task)} className="rounded-md px-2 py-1 hover:bg-slate-100">
          Sửa
        </button>
        {calendarReady ? (
          <button
            type="button"
            disabled={syncing}
            onClick={() => onSync(task)}
            className={`rounded-md px-2 py-1 ${
              task.calendarEventId && !task.calendarDirty
                ? 'text-emerald-700 hover:bg-emerald-50'
                : 'text-indigo-700 hover:bg-indigo-50'
            } disabled:opacity-50`}
            title="Gửi deadline và các mốc nhắc nhở lên Google Calendar"
          >
            📅 {calendarLabel}
          </button>
        ) : (
          <a
            href={templateUrl(task, settings)}
            target="_blank"
            rel="noreferrer"
            className="rounded-md px-2 py-1 text-indigo-700 hover:bg-indigo-50"
            title="Mở Google Calendar để thêm sự kiện (dùng nhắc nhở mặc định)"
          >
            📅 Thêm vào lịch
          </a>
        )}
        <button
          type="button"
          onClick={() => downloadTaskIcs(task, settings)}
          className="rounded-md px-2 py-1 text-indigo-700 hover:bg-indigo-50"
          title="Tải file lịch .ics kèm các mốc nhắc, mở bằng Samsung Calendar hoặc ứng dụng lịch bất kỳ, không cần đăng nhập"
        >
          📥 Tải .ics
        </button>
        <button
          type="button"
          onClick={() => onDelete(task)}
          className="ml-auto rounded-md px-2 py-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
        >
          Xoá
        </button>
      </div>
    </article>
  );
}
