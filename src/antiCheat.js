// Browser-side integrity signals. A determined candidate can bypass these, so they are
// evidence for the invigilator; time limits and submission are enforced in firestore.rules.

const AWAY_DELAY_MS = 500; // ignores momentary blurs such as the fullscreen prompt
const MAX_KEYSTROKES = 500;

export class AntiCheatMonitor {
  // onEvent(type, countsAsViolation)
  constructor(onEvent) {
    this.onEvent = onEvent;
    this.intervals = [];
    this.burst = [];
    this.lastKeystrokeTime = 0;
    this.isAway = false;
    this.awayTimer = null;
  }

  startMonitoring() {
    document.addEventListener('copy', this.handleCopy);
    document.addEventListener('cut', this.handleCopy);
    document.addEventListener('paste', this.handlePaste);
    document.addEventListener('drop', this.handlePaste);
    document.addEventListener('contextmenu', this.handleContextMenu);
    document.addEventListener('keydown', this.handleKeyDown);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('blur', this.handleLeave);
    window.addEventListener('focus', this.handleReturn);
  }

  stopMonitoring() {
    clearTimeout(this.awayTimer);
    this.awayTimer = null;
    document.removeEventListener('copy', this.handleCopy);
    document.removeEventListener('cut', this.handleCopy);
    document.removeEventListener('paste', this.handlePaste);
    document.removeEventListener('drop', this.handlePaste);
    document.removeEventListener('contextmenu', this.handleContextMenu);
    document.removeEventListener('keydown', this.handleKeyDown);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    window.removeEventListener('blur', this.handleLeave);
    window.removeEventListener('focus', this.handleReturn);
  }

  handleCopy = (e) => {
    e.preventDefault();
    this.onEvent('copyAttempts', true);
  };

  handlePaste = (e) => {
    e.preventDefault();
    this.onEvent('pasteAttempts', true);
  };

  handleContextMenu = (e) => e.preventDefault();

  // Becoming visible is not a return while another window still has the focus.
  handleVisibilityChange = () => {
    if (document.hidden) this.handleLeave();
    else if (document.hasFocus()) this.handleReturn();
  };

  // Leaving fires blur and visibilitychange together; one departure is one violation.
  handleLeave = () => {
    if (this.isAway || this.awayTimer) return;
    this.awayTimer = setTimeout(() => {
      this.awayTimer = null;
      this.isAway = true;
      this.onEvent(document.hidden ? 'tabSwitches' : 'focusLost', true);
    }, AWAY_DELAY_MS);
  };

  handleReturn = () => {
    clearTimeout(this.awayTimer);
    this.awayTimer = null;
    this.isAway = false;
  };

  handleKeyDown = (e) => {
    const modifier = e.ctrlKey || e.metaKey;
    // Physical keys: with a Thai layout e.key is a Thai letter, but the shortcut still works.
    const isShortcut = modifier && (e.code === 'KeyU'
      || ((e.shiftKey || e.altKey) && ['KeyI', 'KeyJ', 'KeyC'].includes(e.code)));
    if (e.code === 'F12' || isShortcut) {
      e.preventDefault();
      this.onEvent('devTools', true);
      return;
    }

    if (e.repeat) return; // a held key is not typing
    const now = Date.now();
    if (this.lastKeystrokeTime) {
      const interval = now - this.lastKeystrokeTime;
      this.intervals = [...this.intervals, interval].slice(-MAX_KEYSTROKES);
      this.burst = [...this.burst, interval].slice(-20);
      if (this.burst.length === 20 && this.burst.reduce((a, b) => a + b) / 20 < 40) {
        this.burst = [];
        this.onEvent('suspiciousKeystrokes', false);
      }
    }
    this.lastKeystrokeTime = now;
  };

  getKeystrokeAnalysis() {
    const total = this.intervals.length;
    if (total < 10) return null;
    const average = this.intervals.reduce((a, b) => a + b) / total;
    const variance = this.intervals.reduce((sum, t) => sum + (t - average) ** 2, 0) / total;
    return { averageKeystrokeTime: Math.round(average), variance: Math.round(variance), totalKeystrokes: total };
  }
}

// A weak hint for the grader, never a violation: these phrases are normal in formal writing.
export function analyzeTextForAI(answer) {
  const text = answer.slice(0, 4000); // the .* patterns are slow on very long input
  const patterns = [
    /as an ai/i, /i don't have personal/i, /i cannot provide/i, /it's important to note/i,
    /it's worth noting/i, /in conclusion/i, /furthermore/i, /nevertheless/i, /subsequently/i,
    /moreover/i, /consequently/i, /additionally/i, /firstly.*secondly.*thirdly/is,
    /on one hand.*on the other hand/is
  ];
  const matches = patterns.map((pattern) => text.match(pattern)?.[0].slice(0, 40)).filter(Boolean);
  return { matches, likelihood: matches.length > 2 ? 'high' : matches.length > 1 ? 'medium' : 'low' };
}

export const requestFullscreen = async () => {
  if (document.fullscreenElement) return;
  // Unsupported on iPhone and refusable everywhere; the exam works without it.
  await document.documentElement.requestFullscreen?.().catch(() => {});
};
