/**
 * Tạo file lịch iCalendar (.ics, RFC 5545).
 * Samsung Calendar, Google Calendar, Outlook, Apple Calendar đều mở được.
 * File này không phụ thuộc phần nào khác của app để dễ kiểm thử.
 */

export interface IcsEvent {
  /** UID cố định cho mỗi công việc: nhập lại file thì lịch hiểu là cùng một sự kiện */
  uid: string;
  start: Date;
  end: Date;
  summary: string;
  description: string;
  /** Số phút trước giờ bắt đầu để nhắc; 0 = đúng lúc bắt đầu */
  alarmMinutes: number[];
}

const CRLF = '\r\n';
const MAX_LINE_OCTETS = 75;
const encoder = new TextEncoder();

/** 2027-01-09T14:28:56.652Z → 20270109T142856Z */
export function formatUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Thoát các ký tự đặc biệt trong giá trị TEXT */
export function escapeText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Gấp dòng dài hơn 75 byte (UTF-8), dòng tiếp theo bắt đầu bằng một dấu cách; không cắt giữa ký tự */
export function foldLine(line: string): string {
  const parts: string[] = [];
  let current = '';
  let currentOctets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    const limit = parts.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1;
    if (currentOctets + size > limit) {
      parts.push(current);
      current = '';
      currentOctets = 0;
    }
    current += char;
    currentOctets += size;
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

function trigger(minutes: number): string {
  return minutes <= 0 ? 'PT0S' : `-PT${Math.round(minutes)}M`;
}

export function buildIcs(events: IcsEvent[], now: Date = new Date()): string {
  const stamp = formatUtc(now);
  // SEQUENCE tăng theo thời gian để bản tải sau được coi là bản mới hơn
  const sequence = Math.floor(now.getTime() / 1000);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Ma tran Eisenhower//VI',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  for (const event of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${event.uid}`,
      `DTSTAMP:${stamp}`,
      `SEQUENCE:${sequence}`,
      `DTSTART:${formatUtc(event.start)}`,
      `DTEND:${formatUtc(event.end)}`,
      `SUMMARY:${escapeText(event.summary)}`,
      `DESCRIPTION:${escapeText(event.description)}`
    );
    for (const minutes of event.alarmMinutes) {
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeText(event.summary)}`,
        `TRIGGER:${trigger(minutes)}`,
        'END:VALARM'
      );
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}

/** Tên file an toàn: bỏ dấu tiếng Việt, chỉ giữ chữ, số và gạch ngang */
export function icsFileName(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 60);
  return `${slug || 'cong-viec'}.ics`;
}
