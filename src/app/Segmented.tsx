/** A row of mutually exclusive choices (a radio group drawn as buttons), at least 44 px tall. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  hideLabel = true,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
  hideLabel?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      {!hideLabel && <span className="text-small text-iron-2">{label}</span>}
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1">
        {options.map(([key, text]) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={value === key}
            onClick={() => {
              onChange(key);
            }}
            className={`min-h-11 rounded-md border px-3 text-body ${
              value === key
                ? 'border-iron bg-iron font-semibold text-on-iron'
                : 'border-hairline bg-surface'
            }`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
