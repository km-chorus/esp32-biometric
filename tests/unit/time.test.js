'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { zonedDayRange, isValidTimeZone } = require('../../src/utils/time');

test('UTC day boundaries', () => {
  const range = zonedDayRange(new Date('2026-12-10T15:30:00Z'), 'UTC');
  assert.equal(range.date, '2026-12-10');
  assert.equal(range.start.toISOString(), '2026-12-10T00:00:00.000Z');
  assert.equal(range.end.toISOString(), '2026-12-11T00:00:00.000Z');
});

test('a zone ahead of UTC: the local day starts the previous UTC evening', () => {
  // 22:30 UTC on the 10th is 01:30 on the 11th in Nairobi (UTC+3).
  const range = zonedDayRange(new Date('2026-12-10T22:30:00Z'), 'Africa/Nairobi');
  assert.equal(range.date, '2026-12-11');
  assert.equal(range.start.toISOString(), '2026-12-10T21:00:00.000Z');
  assert.equal(range.end.toISOString(), '2026-12-11T21:00:00.000Z');
});

test('a zone behind UTC', () => {
  const range = zonedDayRange(new Date('2026-12-10T03:00:00Z'), 'America/New_York');
  assert.equal(range.date, '2026-12-09');
  assert.equal(range.start.toISOString(), '2026-12-09T05:00:00.000Z');
  assert.equal(range.end.toISOString(), '2026-12-10T05:00:00.000Z');
});

test('daylight-saving days are 23 and 25 hours long', () => {
  const spring = zonedDayRange(new Date('2026-03-29T12:00:00Z'), 'Europe/London');
  assert.equal(spring.start.toISOString(), '2026-03-29T00:00:00.000Z');
  assert.equal(spring.end.getTime() - spring.start.getTime(), 23 * 3600 * 1000);

  const autumn = zonedDayRange(new Date('2026-10-25T12:00:00Z'), 'Europe/London');
  assert.equal(autumn.start.toISOString(), '2026-10-24T23:00:00.000Z');
  assert.equal(autumn.end.getTime() - autumn.start.getTime(), 25 * 3600 * 1000);
});

test('month and year ends roll over', () => {
  const range = zonedDayRange(new Date('2026-12-31T12:00:00Z'), 'UTC');
  assert.equal(range.end.toISOString(), '2027-01-01T00:00:00.000Z');
});

test('time zone names are validated', () => {
  assert.equal(isValidTimeZone('Africa/Nairobi'), true);
  assert.equal(isValidTimeZone('UTC'), true);
  assert.equal(isValidTimeZone('Mars/Olympus'), false);
});

const { zonedDateKey, zonedRecentDays } = require('../../src/utils/time');

test('zonedDateKey gives the local calendar date', () => {
  assert.equal(zonedDateKey(new Date('2026-12-10T22:30:00Z'), 'Africa/Nairobi'), '2026-12-11');
  assert.equal(zonedDateKey(new Date('2026-12-10T22:30:00Z'), 'UTC'), '2026-12-10');
});

test('zonedRecentDays returns consecutive local days, oldest first, ending today', () => {
  const days = zonedRecentDays(new Date('2026-03-01T10:00:00Z'), 'UTC', 3);
  assert.deepEqual(days.map((d) => d.date), ['2026-02-27', '2026-02-28', '2026-03-01']);
  for (let i = 1; i < days.length; i += 1) assert.equal(days[i].start.getTime(), days[i - 1].end.getTime());
});

test('zonedRecentDays handles the daylight-saving change', () => {
  const days = zonedRecentDays(new Date('2026-03-30T12:00:00Z'), 'Europe/London', 3);
  assert.equal(days[1].date, '2026-03-29');
  assert.equal(days[1].end.getTime() - days[1].start.getTime(), 23 * 3600 * 1000);
});
