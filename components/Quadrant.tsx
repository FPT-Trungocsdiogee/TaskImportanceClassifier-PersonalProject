import type { ReactNode } from 'react';
import type { QuadrantMeta } from '../utils/quadrants';

interface Props {
  meta: QuadrantMeta;
  count: number;
  children: ReactNode;
}

export default function Quadrant({ meta, count, children }: Props) {
  return (
    <section className={`rounded-2xl border p-3 sm:p-4 flex flex-col min-h-[12rem] ${meta.classes.panel}`}>
      <header className="mb-3">
        <div className="flex items-center gap-2">
          <h2 className={`text-base font-bold ${meta.classes.header}`}>{meta.title}</h2>
          <span className={`rounded-full px-2 text-xs font-semibold leading-5 ${meta.classes.badge}`}>{count}</span>
        </div>
        <p className="text-xs text-slate-500">
          {meta.axes} — {meta.hint}
        </p>
      </header>
      <div className="flex-1 space-y-2">
        {count === 0 ? <p className="text-sm text-slate-400 italic">Không có công việc.</p> : children}
      </div>
    </section>
  );
}
