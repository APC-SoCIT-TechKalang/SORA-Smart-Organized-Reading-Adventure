"use client";
import { bookConditions } from '../../lib/book-registration-defaults';

export function BookConditionSelect({ value, onChange, className }: { value: string; onChange: (value: string) => void; className: string }) {
  const custom = value && !bookConditions.some(condition => condition === value);
  return <select aria-label="Book condition" value={value} onChange={event => onChange(event.target.value)} className={className}>
    <option value="">Not specified</option>
    {custom && <option value={value}>{value} (imported)</option>}
    {bookConditions.map(condition => <option key={condition} value={condition}>{condition}</option>)}
  </select>;
}
