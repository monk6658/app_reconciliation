const nextDay = date => {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
};
const previousDay = date => {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
};

export function coverageStatus(imports, range) {
  const intervals = imports.flatMap(item => {
    const match = String(item.coverage ?? '').match(/起始时间：\[(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\]\s*终止时间：\[(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\]/);
    if (!match) return [];
    const start = match[2] === '00:00:00' ? match[1] : nextDay(match[1]);
    const end = match[4] === '23:59:59' ? match[3] : previousDay(match[3]);
    return start <= end ? [{ start, end }] : [];
  }).sort((a, b) => a.start.localeCompare(b.start));
  if (!intervals.length) return 'unknown';
  let coveredUntil = previousDay(range.start);
  for (const interval of intervals) {
    if (interval.start > nextDay(coveredUntil)) break;
    if (interval.end > coveredUntil) coveredUntil = interval.end;
    if (coveredUntil >= range.end) return 'complete';
  }
  return 'partial';
}
