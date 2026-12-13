import * as React from "react";
import { cn } from "../../lib/utils";

export interface NigerianPhoneInputProps {
  id?: string;
  value: string;
  onChange: (fullPhone: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
  className?: string;
}

/**
 * Displays a locked `+234` Nigerian country-code prefix and manages the 10-digit
 * subscriber portion cleanly (accepting pastes like `08012345678` or `+2348012345678`).
 * Emits canonical `+234XXXXXXXXXX` when digits are present (or empty string if cleared).
 */
export function NigerianPhoneInput({
  id,
  value,
  onChange,
  onBlur,
  disabled,
  className,
}: NigerianPhoneInputProps) {
  const localDigits = React.useMemo(() => {
    const cleaned = value.replace(/\D/g, "");
    if (cleaned.startsWith("234")) {
      const rest = cleaned.slice(3);
      return rest.startsWith("0") ? rest.slice(1, 11) : rest.slice(0, 10);
    }
    if (cleaned.startsWith("0")) {
      return cleaned.slice(1, 11);
    }
    return cleaned.slice(0, 10);
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digitsOnly = e.target.value.replace(/\D/g, "");
    let normalizedLocal = digitsOnly;
    if (normalizedLocal.startsWith("234") && normalizedLocal.length > 10) {
      normalizedLocal = normalizedLocal.slice(3);
    }
    if (normalizedLocal.startsWith("0")) {
      normalizedLocal = normalizedLocal.slice(1);
    }
    normalizedLocal = normalizedLocal.slice(0, 10);
    onChange(normalizedLocal ? `+234${normalizedLocal}` : "");
  };

  return (
    <div
      className={cn(
        "flex h-10 w-full overflow-hidden rounded-lg border border-slate-200 bg-white focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20",
        disabled && "opacity-50",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="flex items-center gap-1.5 border-r border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 select-none"
      >
        <span>NG</span>
        <span className="font-mono">+234</span>
      </span>
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        placeholder="8012345678"
        maxLength={11}
        value={localDigits}
        onChange={handleChange}
        onBlur={onBlur}
        disabled={disabled}
        className="flex-1 bg-transparent px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
      />
    </div>
  );
}
