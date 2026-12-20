/**
 * Nội dung sự kiện lịch của một công việc, dùng chung cho Google Calendar, link "Thêm vào lịch" và file .ics.
 */
import type { Settings, Task } from '../types';
import { classify, isDone, reminderMinutes } from './classify';
import { buildIcs, icsFileName, type IcsEvent } from './ics';
import { QUADRANTS } from './quadrants';

/** Sự kiện bắt đầu đúng giờ deadline, kéo dài 30 phút */
export const EVENT_LENGTH_MS = 30 * 60_000;

export function eventSummary(task: Task): string {
  return isDone(task) ? `✅ ${task.title}` : `⏰ Hạn chót: ${task.title}`;
}

export function eventDescription(task: Task, settings: Settings, now: number): string {
  const lines: string[] = [];
  lines.push(`Mức quan trọng: ${task.importance}/10`);
  if (!isDone(task)) {
    lines.push(`Nhóm hiện tại: ${QUADRANTS[classify(task, settings, now)].title}`);
  }
  if (task.checklist.length > 0) {
    lines.push('', 'Checklist:');
    for (const item of task.checklist) lines.push(`${item.done ? '☑' : '☐'} ${item.text}`);
  }
  lines.push('', 'Tạo từ app Ma trận Eisenhower.');
  return lines.join('\n');
}

/** Việc đã xong thì không nhắc nữa */
export function eventReminders(task: Task, settings: Settings): number[] {
  return isDone(task) ? [] : reminderMinutes(task, settings);
}

export function eventTimes(task: Task): { start: Date; end: Date } {
  const start = new Date(task.deadline);
  return { start, end: new Date(start.getTime() + EVENT_LENGTH_MS) };
}

function taskToIcsEvent(task: Task, settings: Settings, now: number): IcsEvent {
  const { start, end } = eventTimes(task);
  return {
    uid: `${task.id}@ma-tran-eisenhower`,
    start,
    end,
    summary: eventSummary(task),
    description: eventDescription(task, settings, now),
    alarmMinutes: eventReminders(task, settings),
  };
}

export function tasksToIcs(tasks: Task[], settings: Settings, now = Date.now()): string {
  return buildIcs(
    tasks.map((task) => taskToIcsEvent(task, settings, now)),
    new Date(now)
  );
}

function downloadIcs(content: string, fileName: string): void {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Tải file .ics của một công việc; trên điện thoại Samsung, mở file sẽ được Samsung Calendar nhập vào */
export function downloadTaskIcs(task: Task, settings: Settings): void {
  downloadIcs(tasksToIcs([task], settings), icsFileName(task.title));
}

/** Tải một file .ics chứa nhiều công việc, ví dụ ma-tran-eisenhower-2026-12-20.ics */
export function downloadAllIcs(tasks: Task[], settings: Settings): void {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  downloadIcs(tasksToIcs(tasks, settings, now.getTime()), `ma-tran-eisenhower-${date}.ics`);
}
