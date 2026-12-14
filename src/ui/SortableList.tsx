import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

interface SortableListProps<T> {
  items: T[];
  getId: (item: T) => string;
  onReorder: (ids: string[]) => void;
  /** Render a row. `handle` must be placed in the row: dragging starts from it. */
  render: (item: T, handle: ReactNode, dragging: boolean) => ReactNode;
  rowGap?: number;
}

/**
 * Vertical list reordered by dragging a handle. Pointer events, so it works with touch and
 * mouse alike (HTML5 drag-and-drop doesn't work on iOS). Arrow keys on a focused handle move it.
 */
export function SortableList<T>({ items, getId, onReorder, render, rowGap = 8 }: SortableListProps<T>) {
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const [drag, setDrag] = useState<{ id: string; startY: number; dy: number; from: number; height: number } | null>(null);

  const target = (() => {
    if (!drag) return -1;
    const step = drag.height + rowGap;
    return Math.max(0, Math.min(items.length - 1, drag.from + Math.round(drag.dy / step)));
  })();

  const onDown = (id: string, index: number) => (e: PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const h = rowRefs.current.get(id)?.getBoundingClientRect().height ?? 72;
    setDrag({ id, startY: e.clientY, dy: 0, from: index, height: h });
  };
  const onMove = (e: PointerEvent) => {
    if (drag) setDrag({ ...drag, dy: e.clientY - drag.startY });
  };
  const onUp = () => {
    if (!drag) return;
    const ids = items.map(getId);
    if (target !== drag.from) {
      const [moved] = ids.splice(drag.from, 1);
      ids.splice(target, 0, moved);
      onReorder(ids);
    }
    setDrag(null);
  };
  const onKey = (index: number) => (e: KeyboardEvent) => {
    const to = e.key === 'ArrowUp' ? index - 1 : e.key === 'ArrowDown' ? index + 1 : -1;
    if (to < 0 || to >= items.length) return;
    e.preventDefault();
    const ids = items.map(getId);
    const [moved] = ids.splice(index, 1);
    ids.splice(to, 0, moved);
    onReorder(ids);
  };

  return (
    <div className="flex flex-col" style={{ gap: rowGap }}>
      {items.map((item, i) => {
        const id = getId(item);
        const isDragged = drag?.id === id;
        let offset = 0;
        if (drag && !isDragged) {
          const step = drag.height + rowGap;
          if (drag.from < target && i > drag.from && i <= target) offset = -step;
          if (drag.from > target && i < drag.from && i >= target) offset = step;
        }
        const handle = (
          <button
            type="button"
            aria-label="Drag to reorder"
            title="Drag to reorder (or use arrow keys)"
            className="grid size-11 shrink-0 cursor-grab touch-none place-items-center text-white/60 active:cursor-grabbing"
            onPointerDown={onDown(id, i)}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onKeyDown={onKey(i)}
            data-testid="drag-handle"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
              {[3, 8, 13].flatMap((y) => [5, 11].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.4" />))}
            </svg>
          </button>
        );
        return (
          <div
            key={id}
            ref={(el) => {
              if (el) rowRefs.current.set(id, el);
              else rowRefs.current.delete(id);
            }}
            className={isDragged ? 'relative z-10' : 'transition-transform duration-200 ease-out-soft'}
            style={{ transform: `translateY(${isDragged ? drag!.dy : offset}px)` }}
          >
            {render(item, handle, isDragged)}
          </div>
        );
      })}
    </div>
  );
}
