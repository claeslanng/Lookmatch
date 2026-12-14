import { setParams, useStore } from '../../state/store';
import { Slider } from '../../ui/Slider';

/** The look's strength (0 = your photo as it is). `compact`: the phone editor's one-line version. */
export function Intensity({ compact = false }: { compact?: boolean }) {
  const v = useStore((s) => s.params.intensity);
  if (compact) {
    return (
      <div className="flex items-center gap-2.5">
        <div className="min-w-0 flex-1">
          <Slider label="Strength" value={v} defaultValue={75} onChange={(x) => setParams({ intensity: x })} showLabel={false} size="lg" testId="slider-intensity" />
        </div>
        <span className="w-7 text-right text-[13px] tabular-nums text-white/85" data-testid="intensity-value">{v}</span>
      </div>
    );
  }
  return (
    <div className="pb-1">
      <div className="mb-0.5 flex items-baseline justify-between text-[13px]">
        <span className="font-medium text-white/80">Strength</span>
        <span className="tabular-nums text-white" data-testid="intensity-value">{v}</span>
      </div>
      <Slider label="Strength" value={v} defaultValue={75} onChange={(x) => setParams({ intensity: x })} showLabel={false} size="lg" testId="slider-intensity" />
    </div>
  );
}
