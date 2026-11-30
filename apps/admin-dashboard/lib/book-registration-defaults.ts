export function registrationDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export const bookConditions = ['New', 'Like new', 'Good', 'Fair', 'Worn', 'Damaged'] as const;
