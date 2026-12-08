import { formatVnd, parseVnd } from '../artworks/units';

/** Ô nhập tiền VND: hiển thị "1.500.000", trả về số (null khi để trống). */
export function MoneyInput({
  value,
  onChange,
  id,
  placeholder,
  ariaLabel,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  id?: string;
  placeholder?: string;
  ariaLabel?: string;
}) {
  return (
    <div className="money-input">
      <input
        id={id}
        className="input"
        inputMode="numeric"
        placeholder={placeholder}
        aria-label={ariaLabel}
        value={formatVnd(value)}
        onChange={(e) => onChange(parseVnd(e.target.value))}
      />
      <span aria-hidden="true">₫</span>
    </div>
  );
}
