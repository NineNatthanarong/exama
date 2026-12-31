import { displayCode, getPointError, getViolations, isGradable, isStale, matchesSearch, parseNames } from './adminView';

test('a blank score is never accepted as 0', () => {
  expect(getPointError('', 10)).not.toBe('');
  expect(getPointError('  ', 10)).not.toBe('');
  expect(getPointError('0', 10)).toBe('');
});

test('scores stay in range and in steps of 0.5, with the full mark always allowed', () => {
  expect(getPointError('7.5', 10)).toBe('');
  expect(getPointError('2.25', 2.25)).toBe('');
  ['-1', '10.5', '7.3', 'abc'].forEach((value) => expect(getPointError(value, 10)).not.toBe(''));
});

test('names are read one per line without blanks', () => {
  expect(parseNames(' ก \r\n\n ข ')).toEqual(['ก', 'ข']);
});

test('older and hostile sessions do not crash', () => {
  const legacy = { id: 'randomDocId', sessionId: 'AB12', isCompleted: false, responses: { 0: { answer: 'x' } } };
  expect(displayCode(legacy)).toBe('AB12');
  expect(displayCode({ id: 'x' })).toBe('x');
  expect(isGradable(legacy)).toBe(true);
  expect(isGradable({ ...legacy, responses: { 0: 5 } })).toBe(false);
  expect(getViolations({ antiCheatFlags: { tabSwitches: {}, focusLost: 2, suspiciousKeystrokes: 9 } })).toBe(2);
  expect(getViolations({})).toBe(0);
});

test('search finds a code with or without dashes and Thai text does not match every code', () => {
  const session = { id: 'ABCD2345EFGH', sessionId: 'ABCD2345EFGH', studentName: 'สมชาย' };
  expect(matchesSearch(session, 'abcd-2345')).toBe(true);
  expect(matchesSearch(session, 'สมหญิง')).toBe(false);
});

test('a score is stale only when an answer changed after grading', () => {
  const at = (ms) => ({ toMillis: () => ms });
  const session = { responses: { 0: { answer: 'a', timestamp: at(5) }, 1: 'hostile', 2: { timestamp: 'x' } } };
  expect(isStale(session, { gradedAt: at(9) })).toBe(false);
  expect(isStale(session, { gradedAt: at(4) })).toBe(true);
  expect(isStale(session, { gradedAt: null })).toBe(false);
  expect(isStale(session, undefined)).toBe(false);
});
