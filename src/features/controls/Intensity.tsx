import { setParams, useStore } from '../../state/store';
import { Slider } from '../../ui/Slider';

export function Intensity({ compact = false }: { compact?: boolean }) {
  const v = useStore((s) => s.params.intensity);
  return (
    <div className={compact ? '' : 'pb-1'}>
      <div className="mb-0.5 flex items-baseline justify-between text-[13px]">
        <span className="font-medium text-white/80">Intensity</span>
        <span className="tabular-nums text-white" data-testid="intensity-value">{v}</span>
      </div>
      <Slider label="Intensity" value={v} defaultValue={75} onChange={(x) => setParams({ intensity: x })} showLabel={false} size="lg" testId="slider-intensity" />
    </div>
  );
}
