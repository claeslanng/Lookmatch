import { ensureRegions, refreshLut, resetParams } from '../../state/actions';
import { setParams, useStore } from '../../state/store';
import { Slider } from '../../ui/Slider';
import { Toggle } from '../../ui/Toggle';
import { IconReset } from '../../ui/icons';

/** Fine-tune controls. LUT-affecting changes (skin, adaptive, exposure) rebuild in the worker. */
export function FineTune({ part = 'all' }: { part?: 'all' | 'options' }) {
  const p = useStore((s) => s.params);
  const exposureUsed = useStore((s) => s.exposureUsed);
  const hasPhotoStats = useStore((s) => !!s.photos.find((x) => x.id === s.activeId)?.source);
  const rebuild = () => void refreshLut();
  const fixedLut = useStore((s) => !!s.reference && !s.reference.analysis);
  const refRegion = useStore((s) => s.reference?.regionState ?? (s.reference?.analysis?.regions ? 'found' : undefined));
  const photoRegion = useStore((s) => s.photos.find((x) => x.id === s.activeId)?.regionState);
  const regionsActive = useStore((s) => !!s.regionLuts);
  const regionsOn = p.regions !== false;
  const regionHint = !regionsOn
    ? 'Off: one grade for the whole picture'
    : regionsActive
      ? 'On: you, your skin and the background are each matched to the reference'
      : refRegion === 'finding' || photoRegion === 'finding'
        ? 'Finding the person… (the first time downloads the on-device model, about 27 MB)'
        : refRegion === 'none'
          ? 'No person found in the reference, so one grade is used for the whole picture'
          : photoRegion === 'none'
            ? 'No person found in your photo, so one grade is used for the whole picture'
            : refRegion === 'error' || photoRegion === 'error'
              ? "Couldn't run person detection on this device"
              : 'Matches you, your skin and the background separately';

  return (
    <div className="space-y-2" data-testid="finetune">
      {part === 'all' && <>
      <Slider label="Color" value={p.color} defaultValue={100} onChange={(v) => setParams({ color: v })} testId="slider-color" />
      <Slider label="Tone / Contrast" value={p.tone} defaultValue={100} onChange={(v) => setParams({ tone: v })} testId="slider-tone" />
      <Slider label="Saturation" value={p.saturation} defaultValue={100} onChange={(v) => setParams({ saturation: v })} testId="slider-saturation" />
      <Slider label="Grain" value={p.grain} defaultValue={0} onChange={(v) => setParams({ grain: v })} testId="slider-grain" />
      <Slider label="Vignette" value={p.vignette} defaultValue={0} onChange={(v) => setParams({ vignette: v })} testId="slider-vignette" />
      <Slider label="Glow" value={p.bloom} defaultValue={0} onChange={(v) => setParams({ bloom: v })} testId="slider-bloom" />
      </>}

      {fixedLut && (
        <p className={`text-[12px] text-white/60 ${part === 'all' ? 'mt-3 border-t border-white/10 pt-3' : ''}`}>
          Imported LUT: applied as-is, so adapting to your photo and skin protection aren't available.
        </p>
      )}
      <div className={`${part === 'all' ? 'mt-3 border-t border-white/10 pt-2' : ''} ${fixedLut ? 'hidden' : ''}`}>
        <Toggle
          label="Smart match"
          hint={p.adaptive ? 'Adapts light and colour to your photo, so very different scenes stay balanced' : 'Off: the portable look, the same as the .cube export'}
          checked={p.adaptive}
          onChange={(v) => { setParams({ adaptive: v }); rebuild(); }}
          testId="toggle-adaptive"
        />
        {p.adaptive && (
          <div className="pb-1">
            <Toggle
              label="Exposure match: auto"
              hint={
                p.exposureMatch === 'auto'
                  ? exposureUsed !== null && hasPhotoStats
                    ? `Matching ${Math.round(exposureUsed * 100)}% of the reference's brightness`
                    : 'Decided from how different the two scenes are'
                  : 'Manual: 0 keeps your brightness, 100 matches the reference'
              }
              checked={p.exposureMatch === 'auto'}
              onChange={(v) => { setParams({ exposureMatch: v ? 'auto' : Math.round((exposureUsed ?? 0.5) * 100) }); rebuild(); }}
              testId="toggle-exposure-auto"
            />
            {p.exposureMatch !== 'auto' && (
              <Slider label="Exposure match" value={p.exposureMatch} defaultValue={50} onChange={(v) => setParams({ exposureMatch: v })} onCommit={rebuild} testId="slider-exposure" />
            )}
          </div>
        )}
        {p.adaptive && (
          <Toggle
            label="Smart regions"
            hint={regionHint}
            checked={regionsOn}
            onChange={(v) => { setParams({ regions: v }); if (v) ensureRegions(); rebuild(); }}
            testId="toggle-regions"
          />
        )}
        <Toggle
          label="Protect skin tones"
          hint="Limits how far skin hues can shift"
          checked={p.skinProtect}
          onChange={(v) => { setParams({ skinProtect: v }); rebuild(); }}
          testId="toggle-skin"
        />
        {p.skinProtect && (
          <Slider label="Skin protection strength" value={p.skinStrength} defaultValue={70} onChange={(v) => setParams({ skinStrength: v })} onCommit={rebuild} testId="slider-skin" />
        )}
      </div>
      {part === 'all' && (
        <button onClick={resetParams} className="mt-2 flex min-h-11 items-center gap-2 text-[13px] text-white/65 hover:text-white">
          <IconReset width={16} height={16} /> Reset to the look's values
        </button>
      )}
    </div>
  );
}
