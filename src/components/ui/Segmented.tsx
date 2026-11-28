interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  tone?: 'primary' | 'secondary';
}

/** Pill segmented control with 44px touch targets. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  tone = 'secondary',
}: SegmentedProps<T>) {
  const active = tone === 'primary' ? 'bg-accent-primary text-canvas' : 'bg-accent-secondary-fill text-text-primary';
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-xl bg-control p-1">
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(opt.value)}
            className={`min-h-11 flex-1 rounded-lg px-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
              selected ? active : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
