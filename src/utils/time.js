'use strict';

/**
 * Time-zone helpers. The database and the server work in UTC; the
 * institution's time zone (APP_TIMEZONE) is used only to decide where a
 * calendar day starts and ends, and for display.
 */

/** True if `timeZone` is an IANA zone name this Node.js build understands. */
function isValidTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

function zonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const value = (type) => Number(parts.find((p) => p.type === type).value);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

/** Milliseconds the zone is ahead of UTC at the given instant. */
function zoneOffsetMs(date, timeZone) {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - (date.getTime() - date.getMilliseconds());
}

/** The UTC instant at which local wall-clock midnight of (year, month, day) occurs in `timeZone`. */
function zonedMidnight(year, month, day, timeZone) {
  const wallClock = Date.UTC(year, month - 1, day);
  // Two passes settle the offset correctly across DST transitions.
  let instant = wallClock - zoneOffsetMs(new Date(wallClock), timeZone);
  instant = wallClock - zoneOffsetMs(new Date(instant), timeZone);
  return new Date(instant);
}

/**
 * The calendar day containing `now` in `timeZone`, as a half-open UTC range
 * [start, end). Days may be 23 or 25 hours long across DST changes.
 * @returns {{ date: string, start: Date, end: Date }} date is YYYY-MM-DD in the zone
 */
function zonedDayRange(now, timeZone) {
  const { year, month, day } = zonedParts(now, timeZone);
  const start = zonedMidnight(year, month, day, timeZone);
  // Date.UTC normalises day + 1 past the end of the month.
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const end = zonedMidnight(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), timeZone);
  return { date: dateKey(year, month, day), start, end };
}

function dateKey(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The YYYY-MM-DD calendar date of an instant in `timeZone`. */
function zonedDateKey(date, timeZone) {
  const { year, month, day } = zonedParts(date, timeZone);
  return dateKey(year, month, day);
}

/**
 * The last `count` calendar days up to and including today in `timeZone`,
 * oldest first, each as a half-open UTC range.
 * @returns {Array<{ date: string, start: Date, end: Date }>}
 */
function zonedRecentDays(now, timeZone, count) {
  const today = zonedParts(now, timeZone);
  const days = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const day = new Date(Date.UTC(today.year, today.month - 1, today.day - offset));
    const next = new Date(Date.UTC(today.year, today.month - 1, today.day - offset + 1));
    days.push({
      date: dateKey(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()),
      start: zonedMidnight(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), timeZone),
      end: zonedMidnight(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), timeZone),
    });
  }
  return days;
}

module.exports = { isValidTimeZone, zonedDayRange, zonedDateKey, zonedRecentDays };
