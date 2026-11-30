export function inManilaMonth(timestamp: string, now = new Date()) {
  const month = (value: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit' }).format(value);
  return month(new Date(timestamp)) === month(now);
}
