import type { QuadrantId } from '../types';

export interface QuadrantMeta {
  id: QuadrantId;
  title: string;
  axes: string;
  hint: string;
  /** Màu sự kiện trên Google Calendar (colorId) */
  calendarColorId: string;
  classes: {
    panel: string;
    header: string;
    badge: string;
    accent: string;
  };
}

export const QUADRANTS: Record<QuadrantId, QuadrantMeta> = {
  do: {
    id: 'do',
    title: 'Làm ngay',
    axes: 'Quan trọng · Khẩn cấp',
    hint: 'Tập trung xử lý trước tiên.',
    calendarColorId: '11',
    classes: {
      panel: 'bg-rose-50 border-rose-200',
      header: 'text-rose-700',
      badge: 'bg-rose-600 text-white',
      accent: 'bg-rose-500',
    },
  },
  schedule: {
    id: 'schedule',
    title: 'Lên lịch',
    axes: 'Quan trọng · Chưa khẩn cấp',
    hint: 'Đặt thời gian cụ thể để làm, đừng để dồn đến sát hạn.',
    calendarColorId: '9',
    classes: {
      panel: 'bg-sky-50 border-sky-200',
      header: 'text-sky-700',
      badge: 'bg-sky-600 text-white',
      accent: 'bg-sky-500',
    },
  },
  delegate: {
    id: 'delegate',
    title: 'Giao việc',
    axes: 'Ít quan trọng · Khẩn cấp',
    hint: 'Nhờ người khác làm hoặc xử lý thật nhanh.',
    calendarColorId: '5',
    classes: {
      panel: 'bg-amber-50 border-amber-200',
      header: 'text-amber-700',
      badge: 'bg-amber-500 text-white',
      accent: 'bg-amber-500',
    },
  },
  eliminate: {
    id: 'eliminate',
    title: 'Loại bỏ',
    axes: 'Ít quan trọng · Chưa khẩn cấp',
    hint: 'Cân nhắc bỏ hẳn hoặc để sau cùng.',
    calendarColorId: '8',
    classes: {
      panel: 'bg-slate-50 border-slate-200',
      header: 'text-slate-600',
      badge: 'bg-slate-500 text-white',
      accent: 'bg-slate-400',
    },
  },
};

/** Thứ tự hiển thị: hàng trên là "quan trọng", cột trái là "khẩn cấp" */
export const QUADRANT_ORDER: QuadrantId[] = ['do', 'schedule', 'delegate', 'eliminate'];
