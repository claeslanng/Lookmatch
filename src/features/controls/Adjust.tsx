import { useState } from 'react';
import type { LookParams } from '../../engine/types';
import { resetParams } from '../../state/actions';
import { set, setParams, useStore } from '../../state/store';
import { Slider } from '../../ui/Slider';
import { FineTune } from './FineTune';

type Tool = { id: keyof LookParams; label: string; def: number; testId: string };

const TOOLS: Tool[] = [
  { id: 'intensity', label: 'Strength', def: 75, testId: 'slider-intensity' },
  { id: 'color', label: 'Color', def: 100, testId: 'slider-color' },
  { id: 'tone', label: 'Contrast', def: 100, testId: 'slider-tone' },
  { id: 'saturation', label: 'Saturation', def: 100, testId: 'slider-saturation' },
  { id: 'grain', label: 'Grain', def: 0, testId: 'slider-grain' },
  { id: 'vignette', label: 'Vignette', def: 0, testId: 'slider-vignette' },
  { id: 'bloom', label: 'Glow', def: 0, testId: 'slider-bloom' },
];

/**
 * Phone Adjust: one tool at a time, like the Photos editor. Pick a chip, drag the one big slider; the
 * photo above stays fully in view. Smart match and skin options sit below.
 */
export function AdjustPanel() {
  const [tool, setTool] = useState<Tool>(TOOLS[0]);
  const params = useStore((s) => s.params);
  const value = params[tool.id] as number;
  const close = () => set({ sheet: null });
  return (
    <div className="pb-safe animate-fade-in flex max-h-[46dvh] flex-col bg-[#0b0b0b]" data-testid="sheet-finetune" role="dialog" aria-label="Adjust">
      <div className="flex h-11 shrink-0 items-center justify-between px-4">
        <button onClick={resetParams} className="min-h-11 pr-3 text-[15px] text-white/70" data-testid="adjust-reset">Reset</button>
        <h2 className="text-[15px] font-semibold">Adjust</h2>
        <button onClick={close} className="min-h-11 pl-3 text-[15px] font-semibold text-accent" data-testid="adjust-done">Done</button>
      </div>
      <div className="flex shrink-0 items-center gap-3 px-5">
        <div className="min-w-0 flex-1">
          <Slider key={tool.id} label={tool.label} value={value} defaultValue={tool.def} onChange={(v) => setParams({ [tool.id]: v })}
            showLabel={false} size="lg" testId={tool.testId} />
        </div>
        <span className="w-9 text-right text-[15px] font-semibold tabular-nums" data-testid={tool.id === 'intensity' ? 'intensity-value' : 'adjust-value'}>{value}</span>
      </div>
      <div className="flex shrink-0 gap-1.5 overflow-x-auto px-4 pt-1 pb-2 [scrollbar-width:none]" role="tablist" aria-label="Adjustment">
        {TOOLS.map((t) => {
          const on = t.id === tool.id;
          const changed = (params[t.id] as number) !== t.def && t.id !== 'intensity';
          return (
            <button key={t.id} role="tab" aria-selected={on} onClick={() => setTool(t)} data-testid={`tool-${t.id}`}
              className={`relative h-9 shrink-0 rounded-full border px-3.5 text-[13px] transition-colors duration-150 ${on ? 'border-white bg-white font-semibold text-black' : 'border-white/15 text-white/80'}`}>
              {t.label}
              {changed && !on && <span className="absolute top-1 right-1.5 size-1.5 rounded-full bg-accent" />}
            </button>
          );
        })}
      </div>
      <div className="min-h-0 overflow-y-auto border-t border-white/8 px-5 pt-1 pb-3">
        <FineTune part="options" />
      </div>
    </div>
  );
}
