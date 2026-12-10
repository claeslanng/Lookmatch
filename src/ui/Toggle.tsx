interface ToggleProps {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
  testId?: string;
}

export function Toggle({ label, checked, onChange, hint, testId }: ToggleProps) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-[13px]">
      <span>
        <span className="text-white/85">{label}</span>
        {hint && <span className="block text-[11px] text-white/45">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        data-testid={testId}
        onClick={() => onChange(!checked)}
        className={`relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors duration-200 ${checked ? 'bg-accent' : 'bg-white/20'}`}
      >
        <span className={`absolute top-[3px] left-[3px] size-5 rounded-full bg-white shadow transition-transform duration-200 ease-out-soft ${checked ? 'translate-x-[18px]' : ''}`} />
      </button>
    </label>
  );
}
