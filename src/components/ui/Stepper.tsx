/**
 * − value + control with 44px buttons. With `pickable`, tapping the value
 * opens a native picker (the iOS wheel) so long ranges are one tap away.
 */
export function Stepper({
  label,
  value,
  min,
  max,
  disabled,
  pickable,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  pickable?: boolean;
  onChange: (n: number) => void;
}) {
  const btn = 'min-h-11 min-w-11 rounded-lg text-base font-semibold text-text-secondary disabled:opacity-40';
  return (
    <div className="flex flex-1 items-center justify-between rounded-xl bg-control px-1">
      <button type="button" className={btn} disabled={disabled || value <= min} onClick={() => onChange(value - 1)} aria-label={`Fewer ${label}`}>
        −
      </button>
      <div className="relative min-h-11 flex-1 text-center">
        <div className="text-[10px] text-text-muted">{label}</div>
        <div className="numeric-display text-sm font-medium">{value}</div>
        {pickable && (
          <select
            aria-label={label}
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(Number(e.target.value))}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          >
            {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        )}
      </div>
      <button type="button" className={btn} disabled={disabled || value >= max} onClick={() => onChange(value + 1)} aria-label={`More ${label}`}>
        +
      </button>
    </div>
  );
}
