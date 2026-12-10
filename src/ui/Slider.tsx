import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

interface SliderProps {
  label: string;
  value: number;
  onChange: (v: number) => void;
  /** Fires once when the user lets go (for expensive work). */
  onCommit?: (v: number) => void;
  min?: number;
  max?: number;
  /** Value restored on double-tap / double-click. */
  defaultValue?: number;
  /** Show the label row above the track (false for overlay sliders). */
  showLabel?: boolean;
  /** Large, for the main intensity control. */
  size?: 'md' | 'lg';
  disabled?: boolean;
  testId?: string;
  suffix?: string;
}

/**
 * Pointer-driven slider with a large hit area (whole row), a floating 0–100 value while
 * dragging, keyboard support and double-tap to reset. Relative dragging so a touch on the
 * track never makes the value jump.
 */
export function Slider({
  label, value, onChange, onCommit, min = 0, max = 100, defaultValue, showLabel = true, size = 'md', disabled, testId, suffix = '',
}: SliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; v: number; id: number; moved: boolean } | null>(null);
  const lastTap = useRef(0);
  const [active, setActive] = useState(false);
  const pct = ((value - min) / (max - min)) * 100;

  const clampV = useCallback((v: number) => Math.round(Math.min(max, Math.max(min, v))), [min, max]);

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    const track = trackRef.current!;
    const rect = track.getBoundingClientRect();
    const now = performance.now();
    if (now - lastTap.current < 300 && defaultValue !== undefined) {
      onChange(defaultValue);
      onCommit?.(defaultValue);
      lastTap.current = 0;
      return;
    }
    lastTap.current = now;
    // Mouse: jump to the clicked point. Touch: relative drag from the current value.
    let start = value;
    if (e.pointerType === 'mouse') {
      start = clampV(min + ((e.clientX - rect.left) / rect.width) * (max - min));
      onChange(start);
    }
    drag.current = { x: e.clientX, v: start, id: e.pointerId, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setActive(true);
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const rect = trackRef.current!.getBoundingClientRect();
    const dv = ((e.clientX - d.x) / rect.width) * (max - min);
    if (Math.abs(e.clientX - d.x) > 2) d.moved = true;
    onChange(clampV(d.v + dv));
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    drag.current = null;
    setActive(false);
    onCommit?.(value);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 1;
    let v: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') v = value + step;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') v = value - step;
    else if (e.key === 'Home') v = min;
    else if (e.key === 'End') v = max;
    if (v !== null) {
      e.preventDefault();
      e.stopPropagation();
      onChange(clampV(v));
      onCommit?.(clampV(v));
    }
  };

  const lg = size === 'lg';
  return (
    <div className={`select-none ${disabled ? 'opacity-40' : ''}`}>
      {showLabel && (
        <div className="flex items-baseline justify-between text-[13px] mb-1">
          <span className="text-white/70">{label}</span>
          <span className="tabular-nums text-white/90">{value}{suffix}</span>
        </div>
      )}
      <div
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        tabIndex={disabled ? -1 : 0}
        data-testid={testId}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
        className={`relative flex items-center cursor-pointer touch-none outline-none focus-visible:ring-2 focus-visible:ring-accent/60 rounded-full ${lg ? 'h-11' : 'h-9'}`}
      >
        <div ref={trackRef} className={`relative w-full rounded-full bg-white/15 ${lg ? 'h-1.5' : 'h-1'}`}>
          <div className="absolute inset-y-0 left-0 rounded-full bg-white" style={{ width: `${pct}%` }} />
          <div
            className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_1px_6px_rgba(0,0,0,0.5)] transition-transform duration-150 ${lg ? 'size-6' : 'size-[18px]'} ${active ? 'scale-110' : ''}`}
            style={{ left: `${pct}%` }}
          />
          {active && (
            <div
              className="absolute -top-10 -translate-x-1/2 rounded-md bg-white px-2 py-0.5 text-[13px] font-semibold tabular-nums text-black shadow-lg animate-fade-in"
              style={{ left: `${pct}%` }}
              data-testid={testId ? `${testId}-bubble` : undefined}
            >
              {value}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
