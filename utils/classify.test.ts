import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classify,
  formatTimeLeft,
  groupByQuadrant,
  isDone,
  reminderMinutes,
} from './classify.ts';
import type { Settings, Task } from '../types';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-20T12:00:00Z');
const settings: Settings = { urgentHours: 48, importanceThreshold: 0, googleClientId: '', calendarId: 'primary' };

function task(hoursFromNow: number, importance: number, extra: Partial<Task> = {}): Task {
  return {
    id: Math.random().toString(36),
    title: 't',
    deadline: new Date(NOW + hoursFromNow * HOUR).toISOString(),
    importance,
    checklist: [],
    completed: false,
    createdAt: new Date(NOW).toISOString(),
    ...extra,
  };
}

test('bốn ô theo thời gian còn lại và điểm quan trọng', () => {
  assert.equal(classify(task(10, 8), settings, NOW), 'do');
  assert.equal(classify(task(100, 8), settings, NOW), 'schedule');
  assert.equal(classify(task(10, -3), settings, NOW), 'delegate');
  assert.equal(classify(task(100, -3), settings, NOW), 'eliminate');
});

test('ranh giới: đúng 48 giờ là khẩn cấp, điểm 0 là không quan trọng', () => {
  assert.equal(classify(task(48, 1), settings, NOW), 'do');
  assert.equal(classify(task(48.01, 1), settings, NOW), 'schedule');
  assert.equal(classify(task(10, 0), settings, NOW), 'delegate');
});

test('việc quá hạn vẫn là khẩn cấp', () => {
  assert.equal(classify(task(-5, 5), settings, NOW), 'do');
});

test('việc tự chuyển sang "Làm ngay" khi thời gian trôi qua', () => {
  const t = task(72, 6);
  assert.equal(classify(t, settings, NOW), 'schedule');
  assert.equal(classify(t, settings, NOW + 30 * HOUR), 'do');
});

test('xong hết checklist thì coi là hoàn thành', () => {
  const t = task(10, 5, {
    checklist: [
      { id: 'a', text: 'a', done: true },
      { id: 'b', text: 'b', done: true },
    ],
  });
  assert.equal(isDone(t), true);
  assert.equal(isDone(task(10, 5)), false);
  const grouped = groupByQuadrant([t, task(10, 5)], settings, NOW);
  assert.equal(grouped.done.length, 1);
  assert.equal(grouped.quadrants.do.length, 1);
});

test('định dạng thời gian còn lại', () => {
  assert.equal(formatTimeLeft(51 * HOUR), 'còn 2 ngày 3 giờ');
  assert.equal(formatTimeLeft(45 * 60_000), 'còn 45 phút');
  assert.equal(formatTimeLeft(-(HOUR + 5 * 60_000)), 'quá hạn 1 giờ 5 phút');
});

test('mốc nhắc nhở gồm lúc chuyển sang khẩn cấp và tối đa 5 mốc', () => {
  assert.deepEqual(reminderMinutes(task(100, 5), settings), [2880, 1440, 180, 30, 0]);
  assert.deepEqual(reminderMinutes(task(100, -5), settings), [2880, 60, 0]);
  const sameAsDay = { ...settings, urgentHours: 24 };
  assert.deepEqual(reminderMinutes(task(100, 5), sameAsDay), [1440, 180, 30, 0]);
});
