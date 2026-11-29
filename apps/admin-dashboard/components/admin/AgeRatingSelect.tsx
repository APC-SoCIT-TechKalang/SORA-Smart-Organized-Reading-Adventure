import { ageRatingOptions, normalizeAgeRating } from "../../lib/age-rating";

export function AgeRatingSelect({ value, onChange, className, disabled = false, required = false, ariaLabel = "Age rating" }: {
  value: string | number;
  onChange: (value: string) => void;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  ariaLabel?: string;
}) {
  return <select aria-label={ariaLabel} value={normalizeAgeRating(value)} onChange={event => onChange(event.target.value)} className={className} disabled={disabled} required={required}>
    <option value="">Choose age rating</option>
    {ageRatingOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>;
}
