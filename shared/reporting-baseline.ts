/** A deployment setting changes active rankings without altering historical activity. */
export function afterReportingBaseline(timestamp: string, baseline?: string) {
  const start = Date.parse(baseline ?? '');
  return !Number.isFinite(start) || Date.parse(timestamp) >= start;
}

export function inManilaMonth(timestamp: string, now = new Date()) {
  const month = (value: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit' }).format(value);
  return month(new Date(timestamp)) === month(now);
}
