import {
  countAnswered, formatCode, formatDuration, generateCode, getAnswer, getDeadline, getPoints, getStatus,
  isValidCode, normalizeCode, toCsv
} from './session';

// jsdom has no Web Crypto.
beforeAll(() => {
  if (!globalThis.crypto?.getRandomValues) globalThis.crypto = require('crypto').webcrypto;
});

const at = (ms) => ({ toMillis: () => ms });
const MINUTE = 60000;
const session = (overrides) => ({
  id: 'CODE', sessionId: 'CODE', isCompleted: false, startTime: null, timeLimit: 60, extraMinutes: 0, ...overrides
});

describe('codes', () => {
  test('are 12 unambiguous characters and do not repeat', () => {
    const codes = Array.from({ length: 500 }, generateCode);
    codes.forEach((code) => {
      expect(code).toMatch(/^[2-9A-HJKMNP-TV-Z]{12}$/);
      expect(normalizeCode(code)).toBe(code);
    });
    expect(new Set(codes).size).toBe(500);
  });

  test('skip random bytes that would favour some characters', () => {
    const bytes = [255, 240, ...Array(12).fill(0)];
    const spy = jest.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(() => [bytes.shift()]);
    expect(generateCode()).toBe('222222222222');
    expect(bytes).toHaveLength(0);
    spy.mockRestore();
  });

  test('normalise what people type', () => {
    expect(normalizeCode(' abcd-2345 efgh\n')).toBe('ABCD2345EFGH');
    expect(normalizeCode('ABCD2345EFGHXYZ')).toBe('ABCD2345EFGH');
    expect(normalizeCode('../exams/รหัส')).toBe('EXAMS');
    expect(normalizeCode('')).toBe('');
  });

  test('format in groups of four', () => {
    expect(formatCode('ABCD2345EFGH')).toBe('ABCD-2345-EFGH');
    expect(formatCode('ABCDE')).toBe('ABCD-E');
    expect(formatCode('')).toBe('');
  });

  test('are valid only at full length', () => {
    expect(isValidCode('ABCD2345EFGH')).toBe(true);
    expect(isValidCode('ABCD2345EFG')).toBe(false);
    expect(isValidCode('')).toBe(false);
  });
});

describe('getDeadline', () => {
  test('adds the time limit and extra minutes', () => {
    expect(getDeadline(session())).toBeNull();
    expect(getDeadline(session({ startTime: at(1000) }))).toBe(1000 + 60 * MINUTE);
    expect(getDeadline(session({ startTime: at(1000), extraMinutes: 15 }))).toBe(1000 + 75 * MINUTE);
    expect(getDeadline(session({ startTime: at(0), timeLimit: '60', extraMinutes: undefined }))).toBe(60 * MINUTE);
  });
});

describe('getStatus', () => {
  const started = session({ startTime: at(0) });

  test.each([
    ['ready', session(), 0],
    ['in_progress', started, 60 * MINUTE],
    ['expired', started, 60 * MINUTE + 1],
    ['in_progress', { ...started, extraMinutes: 5 }, 60 * MINUTE + 1],
    ['submitted', { ...started, isCompleted: true }, 0],
    ['legacy', session({ id: 'random' }), 0],
    ['legacy', { ...started, id: 'random' }, 0],
    ['submitted', session({ id: 'random', isCompleted: true }), 0]
  ])('%s', (status, value, now) => {
    expect(getStatus(value, now)).toBe(status);
  });
});

test.each([
  [-5000, '00:00'], [0, '00:00'], [1, '00:01'], [59000, '00:59'], [59001, '01:00'], [61000, '01:01'],
  [60 * MINUTE, '1:00:00'], [(10 * 60 + 5) * MINUTE + 9000, '10:05:09']
])('formatDuration(%i) is %s', (ms, text) => {
  expect(formatDuration(ms)).toBe(text);
});

describe('answers from an untrusted document', () => {
  test('getAnswer returns a string whatever is stored', () => {
    expect(getAnswer({ responses: { 0: { answer: 'text' } } }, 0)).toBe('text');
    [undefined, null, 'text', 5, [], {}, { answer: null }, { answer: 5 }, { answer: { a: 1 } }, { answer: ['a'] }]
      .forEach((stored) => expect(getAnswer({ responses: { 0: stored } }, 0)).toBe(''));
    expect(getAnswer({}, 0)).toBe('');
    expect(getAnswer({ responses: null }, 0)).toBe('');
  });

  test('countAnswered ignores blank and malformed answers', () => {
    expect(countAnswered({})).toBe(0);
    expect(countAnswered({
      responses: { 0: { answer: 'a' }, 1: { answer: ' \n' }, 2: { answer: { a: 1 } }, 3: null }
    })).toBe(1);
  });
});

test('getPoints falls back to 10', () => {
  expect([{ points: 5 }, { points: '7' }, {}, { points: 'x' }].map(getPoints)).toEqual([5, 7, 10, 10]);
});

describe('toCsv', () => {
  const cell = (value) => toCsv([[value]]).slice(1);

  test('starts with a BOM and quotes every cell', () => {
    expect(toCsv([['ชื่อ', 1], ['a,b', null]])).toBe('\uFEFF"ชื่อ","1"\r\n"a,b",""');
  });

  test('escapes quotes and keeps line breaks inside the cell', () => {
    expect(cell('say "hi"\nbye')).toBe('"say ""hi""\nbye"');
  });

  test.each(['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1'])('neutralises the formula %j', (text) => {
    expect(cell(text)).toBe(`"'${text}"`);
  });

  test('neutralises a formula that also breaks out of quotes', () => {
    expect(cell('=HYPERLINK("http://x","y")')).toBe('"\'=HYPERLINK(""http://x"",""y"")"');
  });

  test('leaves numbers and ordinary text alone', () => {
    expect(cell(-5)).toBe('"-5"');
    expect(cell('a=b')).toBe('"a=b"');
  });
});
