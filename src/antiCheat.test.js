import { AntiCheatMonitor } from './antiCheat';

let monitor;
let onEvent;
let hidden;

const fire = (target, type, props) => {
  const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), props);
  target.dispatchEvent(event);
  return event;
};
const press = (key, props) => fire(document, 'keydown', { key, ...props });
const setHidden = (value) => {
  hidden = value;
  fire(document, 'visibilitychange');
};

beforeEach(() => {
  jest.useFakeTimers('modern');
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  onEvent = jest.fn();
  monitor = new AntiCheatMonitor(onEvent);
  monitor.startMonitoring();
});

afterEach(() => {
  monitor.stopMonitoring();
  delete document.hidden;
  jest.useRealTimers();
});

describe('leaving the exam', () => {
  test('a tab switch that fires blur and visibilitychange is one event', () => {
    fire(window, 'blur');
    setHidden(true);
    jest.advanceTimersByTime(60000);
    expect(onEvent.mock.calls).toEqual([['tabSwitches', true]]);
  });

  test('late duplicate events in the same departure are ignored', () => {
    fire(window, 'blur');
    jest.advanceTimersByTime(500);
    setHidden(true);
    jest.advanceTimersByTime(60000);
    expect(onEvent.mock.calls).toEqual([['focusLost', true]]);
  });

  test('a blur shorter than 500 ms is ignored', () => {
    fire(window, 'blur');
    jest.advanceTimersByTime(499);
    fire(window, 'focus');
    jest.advanceTimersByTime(60000);
    expect(onEvent).not.toHaveBeenCalled();
  });

  test('a second departure counts again', () => {
    for (let i = 0; i < 2; i += 1) {
      fire(window, 'blur');
      setHidden(true);
      jest.advanceTimersByTime(500);
      setHidden(false);
      fire(window, 'focus');
    }
    expect(onEvent.mock.calls).toEqual([['tabSwitches', true], ['tabSwitches', true]]);
  });
});

test('stopMonitoring removes every listener and the pending timer', () => {
  fire(window, 'blur');
  monitor.stopMonitoring();
  jest.advanceTimersByTime(60000);
  fire(window, 'blur');
  setHidden(true);
  jest.advanceTimersByTime(60000);
  ['copy', 'cut', 'paste', 'drop', 'contextmenu'].forEach((type) => {
    expect(fire(document, type).defaultPrevented).toBe(false);
  });
  expect(press('F12', { code: 'F12' }).defaultPrevented).toBe(false);
  expect(onEvent).not.toHaveBeenCalled();
});

test.each([
  ['copy', 'copyAttempts'], ['cut', 'copyAttempts'], ['paste', 'pasteAttempts'], ['drop', 'pasteAttempts']
])('%s is blocked and counted', (type, flag) => {
  expect(fire(document.body, type).defaultPrevented).toBe(true);
  expect(onEvent.mock.calls).toEqual([[flag, true]]);
});

test('the context menu is blocked but not counted', () => {
  expect(fire(document.body, 'contextmenu').defaultPrevented).toBe(true);
  expect(onEvent).not.toHaveBeenCalled();
});

describe('typing', () => {
  const type = (count, gap, props) => {
    for (let i = 0; i < count; i += 1) {
      press('a', props);
      jest.advanceTimersByTime(gap);
    }
  };

  test('a held key is not analysed', () => {
    press('a');
    type(100, 10, { repeat: true });
    expect(onEvent).not.toHaveBeenCalled();
    expect(monitor.getKeystrokeAnalysis()).toBeNull();
  });

  test('a fast burst is reported once and is not a violation', () => {
    type(20, 10);
    expect(onEvent).not.toHaveBeenCalled();
    type(1, 10);
    expect(onEvent.mock.calls).toEqual([['suspiciousKeystrokes', false]]);
  });

  test('normal typing is only measured', () => {
    type(31, 150);
    expect(onEvent).not.toHaveBeenCalled();
    expect(monitor.getKeystrokeAnalysis()).toEqual({ averageKeystrokeTime: 150, variance: 0, totalKeystrokes: 30 });
  });
});

test('a covered and uncovered window is still one departure until focus returns', () => {
  jest.spyOn(document, 'hasFocus').mockReturnValue(false);
  fire(window, 'blur');
  jest.advanceTimersByTime(600);
  [true, false, true, false].forEach((hidden) => {
    setHidden(hidden);
    jest.advanceTimersByTime(600);
  });
  expect(onEvent).toHaveBeenCalledTimes(1);
  document.hasFocus.mockRestore();
});

describe('developer tools shortcuts', () => {
  test.each([
    ['F12', { code: 'F12' }],
    ['ˆ', { code: 'KeyI', metaKey: true, altKey: true }],
    ['I', { code: 'KeyI', ctrlKey: true, shiftKey: true }],
    ['ณ', { code: 'KeyI', ctrlKey: true, shiftKey: true }], // Thai layout
    ['u', { code: 'KeyU', ctrlKey: true }]
  ])('%s %j is blocked and counted', (key, modifiers) => {
    expect(press(key, modifiers).defaultPrevented).toBe(true);
    expect(onEvent.mock.calls).toEqual([['devTools', true]]);
  });

  test('ordinary keys pass', () => {
    expect(press('i', { code: 'KeyI' }).defaultPrevented).toBe(false);
    expect(press('I', { code: 'KeyI', shiftKey: true }).defaultPrevented).toBe(false);
    expect(onEvent).not.toHaveBeenCalled();
  });
});
