import { useId } from "react";

interface Props {
  label: string;
  value: string;
  onChange: (text: string) => void;
  help?: string;
}

/** Whole numbers only. The text is kept as typed so it can be empty while editing. */
export function NumberField({ label, value, onChange, help }: Props) {
  const id = useId();
  return (
    <div className="number-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} inputMode="numeric" autoComplete="off" value={value} aria-describedby={help ? `${id}-help` : undefined} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 7))} />
      {help && (
        <p className="help" id={`${id}-help`}>
          {help}
        </p>
      )}
    </div>
  );
}
