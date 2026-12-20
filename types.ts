export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Task {
  id: string;
  title: string;
  /** Deadline, dạng ISO 8601 */
  deadline: string;
  /** Mức độ quan trọng do người dùng chấm, từ -10 đến 10 */
  importance: number;
  checklist: ChecklistItem[];
  /** Người dùng bấm "Hoàn thành" thủ công */
  completed: boolean;
  createdAt: string;
  /** ID sự kiện trên Google Calendar, nếu đã đồng bộ */
  calendarEventId?: string;
  /** Lịch chứa sự kiện ('primary' = lịch chính của tài khoản) */
  calendarId?: string;
  calendarSyncedAt?: string;
  /** Công việc đã thay đổi sau lần đồng bộ lịch gần nhất */
  calendarDirty?: boolean;
}

export interface CalendarInfo {
  /** 'primary' cho lịch chính, còn lại là ID lịch của Google */
  id: string;
  summary: string;
  primary: boolean;
  color?: string;
}

/** Tài khoản Google đã đăng nhập (lưu lại để lần sau đăng nhập nhanh) */
export interface GoogleAccount {
  email: string;
  name: string;
  picture?: string;
  /** Các lịch mà tài khoản có quyền ghi; rỗng nghĩa là tài khoản không dùng được Google Calendar */
  calendars: CalendarInfo[];
}

export type QuadrantId = 'do' | 'schedule' | 'delegate' | 'eliminate';

export interface Settings {
  /** Còn ít hơn hoặc bằng số giờ này đến deadline thì coi là khẩn cấp */
  urgentHours: number;
  /** Điểm quan trọng lớn hơn ngưỡng này thì coi là quan trọng */
  importanceThreshold: number;
  /** Lịch nhận nhắc nhở */
  calendarId: string;
  /** Tự động gửi công việc mới và công việc vừa sửa lên Google Calendar */
  autoSync: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  urgentHours: 48,
  importanceThreshold: 0,
  calendarId: 'primary',
  autoSync: true,
};
