interface Props {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
}

// Reason box shown inside a confirm dialog before voiding or reversing a financial record.
export default function VoidReasonField({ value, onChange, label = 'Reason (required)', placeholder = 'For example: entered twice, wrong amount, cheque bounced' }: Props) {
  return (
    <label className="mt-3 block space-y-1.5 text-sm text-[var(--text)]">
      <span className="font-medium">{label}</span>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={2}
        maxLength={500}
        className="input-shell w-full resize-none"
        placeholder={placeholder}
      />
    </label>
  );
}
