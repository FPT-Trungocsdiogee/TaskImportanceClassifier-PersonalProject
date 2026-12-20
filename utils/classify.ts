import type { QuadrantId, Settings, Task } from '../types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Google Calendar chỉ nhận nhắc nhở tối đa 4 tuần trước sự kiện */
const MAX_REMINDER_MINUTES = 40_320;
const MAX_REMINDERS = 5;

export function msLeft(task: Task, now: number): number {
  return Date.parse(task.deadline) - now;
}

export function isUrgent(task: Task, settings: Settings, now: number): boolean {
  return msLeft(task, now) <= settings.urgentHours * HOUR;
}

export function isImportant(task: Task, settings: Settings): boolean {
  return task.importance > settings.importanceThreshold;
}

export function classify(task: Task, settings: Settings, now: number): QuadrantId {
  const urgent = isUrgent(task, settings, now);
  const important = isImportant(task, settings);
  if (urgent && important) return 'do';
  if (important) return 'schedule';
  if (urgent) return 'delegate';
  return 'eliminate';
}

export function isDone(task: Task): boolean {
  if (task.completed) return true;
  return task.checklist.length > 0 && task.checklist.every((item) => item.done);
}

export function progress(task: Task): { done: number; total: number } {
  return {
    done: task.checklist.filter((item) => item.done).length,
    total: task.checklist.length,
  };
}

/** Deadline gần hơn lên trước; cùng deadline thì việc quan trọng hơn lên trước */
export function compareTasks(a: Task, b: Task): number {
  const byDeadline = Date.parse(a.deadline) - Date.parse(b.deadline);
  if (byDeadline !== 0) return byDeadline;
  return b.importance - a.importance;
}

export function groupByQuadrant(
  tasks: Task[],
  settings: Settings,
  now: number
): { quadrants: Record<QuadrantId, Task[]>; done: Task[] } {
  const quadrants: Record<QuadrantId, Task[]> = {
    do: [],
    schedule: [],
    delegate: [],
    eliminate: [],
  };
  const done: Task[] = [];
  for (const task of tasks) {
    if (isDone(task)) done.push(task);
    else quadrants[classify(task, settings, now)].push(task);
  }
  for (const list of Object.values(quadrants)) list.sort(compareTasks);
  done.sort(compareTasks);
  return { quadrants, done };
}

/** Ví dụ: "còn 2 ngày 3 giờ", "còn 45 phút", "quá hạn 1 giờ 5 phút" */
export function formatTimeLeft(ms: number): string {
  const overdue = ms < 0;
  let rest = Math.abs(ms);
  const days = Math.floor(rest / DAY);
  rest -= days * DAY;
  const hours = Math.floor(rest / HOUR);
  rest -= hours * HOUR;
  const minutes = Math.floor(rest / MINUTE);

  let text: string;
  if (days > 0) text = hours > 0 ? `${days} ngày ${hours} giờ` : `${days} ngày`;
  else if (hours > 0) text = minutes > 0 ? `${hours} giờ ${minutes} phút` : `${hours} giờ`;
  else text = `${Math.max(minutes, overdue ? 1 : 0)} phút`;

  return overdue ? `quá hạn ${text}` : `còn ${text}`;
}

/**
 * Các mốc nhắc nhở (số phút trước deadline) gửi lên Google Calendar.
 * Mốc đầu tiên là lúc việc chuyển sang nhóm "khẩn cấp" trong ma trận.
 */
export function reminderMinutes(task: Task, settings: Settings): number[] {
  const enterUrgent = Math.round(settings.urgentHours * 60);
  const marks = isImportant(task, settings)
    ? [enterUrgent, 24 * 60, 3 * 60, 30, 0]
    : [enterUrgent, 60, 0];
  const unique = [...new Set(marks)]
    .filter((m) => m >= 0 && m <= MAX_REMINDER_MINUTES)
    .sort((a, b) => b - a);
  // Nếu nhiều hơn 5 mốc, bỏ bớt mốc sớm nhất nhưng luôn giữ mốc sát deadline
  return unique.slice(-MAX_REMINDERS);
}

export function clampImportance(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.max(-10, Math.min(10, Math.round(value)));
}
