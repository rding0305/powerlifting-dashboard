/**
 * A number box that keeps what's typed ("1.", "272.") while reporting the number it means, so
 * decimals can be typed one key at a time. A change from outside (a +5 button) replaces the text.
 */
import { useState, type InputHTMLAttributes } from 'react';

export function NumberInput({
  value,
  onValue,
  integer = false,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: number | null;
  onValue: (value: number | null) => void;
  integer?: boolean;
}) {
  const [text, setText] = useState(value === null ? '' : String(value));
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    // Changed from outside: show the new value.
    setShown(value);
    setText(value === null ? '' : String(value));
  }
  return (
    <input
      {...props}
      inputMode={integer ? 'numeric' : 'decimal'}
      value={text}
      onChange={(e) => {
        const raw = e.target.value.replace(',', '.');
        if (!(integer ? /^\d*$/ : /^\d*\.?\d*$/).test(raw)) return;
        const parsed = raw === '' || raw === '.' ? null : Number(raw);
        setText(raw);
        setShown(parsed);
        onValue(parsed);
      }}
    />
  );
}
