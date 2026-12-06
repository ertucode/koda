/**
 * Formatting helpers shared by the JavaScript and native directory listings.
 */

/**
 * Format file permissions as a Unix-style string (e.g., "rwxr-xr-x")
 */
export function formatPermissions(mode: number): string {
  const perms = mode & 0o777
  const owner = (perms >> 6) & 7
  const group = (perms >> 3) & 7
  const others = perms & 7

  const format = (n: number) => {
    return (n & 4 ? 'r' : '-') + (n & 2 ? 'w' : '-') + (n & 1 ? 'x' : '-')
  }

  return format(owner) + format(group) + format(others)
}

const dateOptions: Intl.DateTimeFormatOptions = {
  day: '2-digit',
  month: 'short', // "May"
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false, // 24-hour format
}

// `Date#toLocaleString(locale, options)` creates a new Intl formatter on every
// call. Keep one around instead; it is safe to reuse for the whole process.
const dateFormatter = new Intl.DateTimeFormat('tr-TR', dateOptions)

// The formatted value only shows the local wall-clock minute, so every
// timestamp with the same year/month/day/hour/minute produces the same string.
// Cache on those components instead of milliseconds: folders commonly contain
// many files created in the same minute, and this also stays correct for
// timezones whose historical offsets are not whole minutes.
const MAX_FORMATTED_DATES = 10_000
const formattedDates = new Map<number, string>()

function minuteKey(mtime: Date) {
  return (
    mtime.getFullYear() * 100_000_000 +
    (mtime.getMonth() + 1) * 1_000_000 +
    mtime.getDate() * 10_000 +
    mtime.getHours() * 100 +
    mtime.getMinutes()
  )
}

export function formatModifiedAt(mtime: Date | undefined | null): string | undefined {
  if (!mtime) return undefined

  const key = minuteKey(mtime)
  const cached = formattedDates.get(key)
  if (cached !== undefined) return cached

  const formatted = dateFormatter.format(mtime)
  if (formattedDates.size >= MAX_FORMATTED_DATES) {
    // Plain FIFO eviction is enough: an entry is cheap to rebuild.
    const oldestKey = formattedDates.keys().next().value
    if (oldestKey !== undefined) formattedDates.delete(oldestKey)
  }
  formattedDates.set(key, formatted)
  return formatted
}
