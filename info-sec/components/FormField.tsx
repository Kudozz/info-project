import type { ReactNode } from "react";

interface FormFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  type?: string;
  as?: "input" | "textarea" | "select";
  options?: { value: string; label: string }[];
  placeholder?: string;
  min?: string;
  max?: string;
  rows?: number;
  hint?: string;
  disabled?: boolean;
  trailing?: ReactNode;
}

export default function FormField({
  id, label, value, onChange, error, type = "text", as = "input", options = [], placeholder, min, max, rows = 4, hint, disabled, trailing,
}: FormFieldProps) {
  const base = `w-full rounded-lg border bg-white px-3 py-2.5 text-sm disabled:bg-brand-50 disabled:text-brand-700/60 ${error ? "border-berry" : "border-brand-200"} focus:border-brand-600`;
  const common = { id, disabled, "aria-invalid": !!error, "aria-describedby": error ? `${id}-error` : undefined };

  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-brand-700">{label}</label>
      <div className="relative">
        {as === "textarea" ? (
          <textarea {...common} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={base} />
        ) : as === "select" ? (
          <select {...common} value={value} onChange={(e) => onChange(e.target.value)} className={base}>
            <option value="">Select…</option>
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        ) : (
          <input {...common} type={type} min={min} max={max} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={`${base} ${trailing ? "pr-20" : ""}`} />
        )}
        {trailing && <div className="absolute inset-y-0 right-2 flex items-center">{trailing}</div>}
      </div>
     
      {hint && !error && <p className="mt-1 text-xs text-brand-700/70">{hint}</p>}
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-berry">{error}</p>}
    </div>
  );
}
