import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, escapeText, foldLine, icsFileName } from './ics.ts';

const encoder = new TextEncoder();

test('thoát ký tự đặc biệt', () => {
  assert.equal(escapeText('a;b,c\\d\ne'), 'a\\;b\\,c\\\\d\\ne');
});

test('gấp dòng dài theo byte UTF-8, không cắt giữa ký tự có dấu', () => {
  const line = 'SUMMARY:' + 'Chuẩn bị thuyết trình dự án '.repeat(6);
  const folded = foldLine(line);
  const physical = folded.split('\r\n');
  assert.ok(physical.length > 1);
  for (const part of physical) assert.ok(encoder.encode(part).length <= 75);
  // Bỏ CRLF + dấu cách thì phải ra đúng dòng gốc
  assert.equal(folded.replace(/\r\n /g, ''), line);
});

test('file có sự kiện và các mốc nhắc', () => {
  const ics = buildIcs(
    [
      {
        uid: 'abc@ma-tran-eisenhower',
        start: new Date('2027-01-09T14:00:00Z'),
        end: new Date('2027-01-09T14:30:00Z'),
        summary: '⏰ Hạn chót: Ôn thi',
        description: 'Dòng 1\nDòng 2',
        alarmMinutes: [2880, 30, 0],
      },
    ],
    new Date('2026-12-20T12:00:00Z')
  );
  const unfolded = ics.replace(/\r\n /g, '');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.match(unfolded, /\r\nUID:abc@ma-tran-eisenhower\r\n/);
  assert.match(unfolded, /\r\nDTSTART:20270109T140000Z\r\n/);
  assert.match(unfolded, /\r\nDTEND:20270109T143000Z\r\n/);
  assert.match(unfolded, /\r\nDESCRIPTION:Dòng 1\\nDòng 2\r\n/);
  assert.deepEqual(
    [...unfolded.matchAll(/TRIGGER:([^\r]+)/g)].map((m) => m[1]),
    ['-PT2880M', '-PT30M', 'PT0S']
  );
  assert.equal(unfolded.match(/BEGIN:VALARM/g)?.length, 3);
});

test('nhiều công việc trong một file, mỗi việc một sự kiện riêng', () => {
  const event = (uid: string, alarms: number[]) => ({
    uid,
    start: new Date('2027-01-09T14:00:00Z'),
    end: new Date('2027-01-09T14:30:00Z'),
    summary: uid,
    description: '',
    alarmMinutes: alarms,
  });
  const ics = buildIcs([event('a@x', [60, 0]), event('b@x', [30]), event('c@x', [])]);
  assert.equal(ics.match(/BEGIN:VCALENDAR/g)?.length, 1);
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length, 3);
  assert.equal(ics.match(/END:VEVENT/g)?.length, 3);
  assert.deepEqual(
    [...ics.matchAll(/UID:([^\r]+)/g)].map((m) => m[1]),
    ['a@x', 'b@x', 'c@x']
  );
  assert.equal(ics.match(/BEGIN:VALARM/g)?.length, 3);
});

test('tên file bỏ dấu tiếng Việt', () => {
  assert.equal(icsFileName('Đặt lịch họp: Dự án #2'), 'dat-lich-hop-du-an-2.ics');
  assert.equal(icsFileName('!!!'), 'cong-viec.ics');
});
