function pluralHours(hours: number): string {
  const mod10 = hours % 10;
  const mod100 = hours % 100;
  if (mod10 === 1 && mod100 !== 11) return 'час';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'часа';
  return 'часов';
}

/** «2,5 часа» для 150 минут (подпись «длительность слота ...»). */
export function formatSlotDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '2,5 часа';
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} ${pluralHours(hours)}`;
  }
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${String(hours).replace('.', ',')} часа`;
}
