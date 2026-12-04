import { Field } from "./ui";

export function PrismNumberField({ count, value, onChange, disabled }: {
  count: number;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <Field label={`Número do prisma (1 a ${count})`}>
      <input
        type="number"
        min={1}
        max={count}
        step={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      />
    </Field>
  );
}
