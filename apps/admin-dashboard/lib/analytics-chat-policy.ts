export function responseBudget(question: string) {
  return /overview|comprehensive|compare|recommend|acquir|improv|engagement|performance|buod|paano/i.test(question) ? 1100 : 650;
}

export function compactAnalytics<T extends { dailySessions: { day: string; sessions: number }[]; definitions: string }>(analytics: T) {
  // Hour/day rankings already describe timing. Keep a bounded daily trend for
  // broad periods rather than sending up to 366 dates on every request.
  const { dailySessions, ...rest } = analytics;
  const compact = { ...rest } as Record<string, unknown>;
  for (const key of ["mostUsed", "leastUsed"]) {
    if (Array.isArray(compact[key])) compact[key] = compact[key].slice(0, 8).map(({ cover, author, ...book }: Record<string, unknown>) => book);
  }
  return { ...rest, ...compact, dailySessions: dailySessions.length <= 31 ? dailySessions : undefined,
    dailyTrendOmitted: dailySessions.length > 31 || undefined };
}

export function followUps(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string").map(item => item.trim()).filter(item => item.length > 3 && item.length <= 100))].slice(0, 3) : [];
}
