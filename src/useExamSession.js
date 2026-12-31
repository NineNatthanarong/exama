import { useCallback, useEffect, useRef, useState } from 'react';
import { CandidateService } from './examService';
import { AntiCheatMonitor } from './antiCheat';
import { getAnswer, getDeadline, MAX_VIOLATIONS } from './session';

const SAVE_DELAY_MS = 1500;
const MAX_SAVE_WAIT_MS = 15000; // non-stop typing must still reach the server
const REPEAT_MS = 1000;

const draftKey = (code) => `exama:draft:${code}`;

const writeDraft = (code, answers, at) => {
  try {
    localStorage.setItem(draftKey(code), JSON.stringify({ answers, at }));
  } catch {
    // Storage full or blocked: typing must go on, the server copy still gets saved.
  }
};

export const clearDraft = (code) => localStorage.removeItem(draftKey(code));

// Unsaved answers this browser holds for the session: { [questionIndex]: text }.
// keptOwnership: this browser never lost the code, so its draft is the latest edit. Otherwise
// another device may have written since, and only a draft newer than the saved answer counts.
export const loadDraft = (session, keptOwnership) => {
  let draft;
  try {
    draft = JSON.parse(localStorage.getItem(draftKey(session.id)));
  } catch {
    return {};
  }
  return Object.fromEntries(Object.entries(draft?.answers ?? {}).filter(([index, text]) =>
    Number(index) < session.questionCount
    && typeof text === 'string'
    && text !== getAnswer(session, index)
    && (keptOwnership || draft.at > (session.responses?.[index]?.timestamp?.toMillis?.() ?? 0))));
};

export const toPayload = (answers, keystrokeData = null) =>
  Object.fromEntries(Object.entries(answers).map(([index, answer]) => [index, { answer, keystrokeData }]));

// run: { session, questions, clockOffset, keptOwnership }
// onFinished(unsentAnswers) and onReleased() each end the exam; exactly one is called, once.
export const useExamSession = (run, { onFinished, onReleased }) => {
  const code = run.session.id;
  const uid = run.session.studentUid;

  const [initialDraft] = useState(() => loadDraft(run.session, run.keptOwnership));
  const [session, setSession] = useState(run.session);
  const [answers, setAnswers] = useState(() => ({
    ...Object.fromEntries(run.questions.map((_, index) => [index, getAnswer(run.session, index)])),
    ...initialDraft
  }));
  const [saveState, setSaveState] = useState('saved'); // saved | saving | failed
  const [online, setOnline] = useState(navigator.onLine);
  const [phase, setPhase] = useState('running'); // running | submitting | failed
  const [submitReason, setSubmitReason] = useState(null);
  const [violations, setViolations] = useState(run.session.violationCount);
  const [lastViolation, setLastViolation] = useState(null);

  const dirty = useRef(initialDraft); // not yet acknowledged by the server, including in flight
  const saving = useRef(false);
  const saveTimer = useRef(null);
  const waitingSince = useRef(null);
  const failures = useRef(0);
  const submitting = useRef(false);
  const ended = useRef(false);
  const violationsRef = useRef(run.session.violationCount);
  const deadline = useRef(null);
  const clockOffset = useRef(run.clockOffset);
  const monitor = useRef(null);
  const lastFlagAt = useRef({});
  const callbacks = useRef();
  const scheduleSaveRef = useRef(); // submit is defined before scheduleSave, which depends on it
  deadline.current = getDeadline(session);
  callbacks.current = { onFinished, onReleased };

  const serverNow = useCallback(() => Date.now() + clockOffset.current, []);
  const payload = useCallback(
    (unsaved) => toPayload(unsaved, monitor.current?.getKeystrokeAnalysis() ?? null),
    []
  );

  const end = useCallback((callback) => {
    if (ended.current) return;
    ended.current = true;
    clearTimeout(saveTimer.current);
    monitor.current?.stopMonitoring();
    setPhase('submitting'); // freezes the page while the next one loads
    callback();
  }, []);
  const finish = useCallback((unsent) => end(() => callbacks.current.onFinished(unsent)), [end]);
  const release = useCallback(() => end(() => callbacks.current.onReleased()), [end]);

  // A refused write can mean the session was closed or moved elsewhere. Returns true if so.
  const endIfClosed = useCallback(async () => {
    let latest = null;
    try {
      latest = await CandidateService.getSession(code);
    } catch (error) {
      if (error.code !== 'permission-denied') return false;
    }
    if (latest?.studentUid !== uid) release();
    else if (latest.isCompleted) finish(dirty.current);
    else return false;
    return true;
  }, [code, uid, finish, release]);

  const isTimeUp = useCallback(async () => {
    try {
      const latest = await CandidateService.sync(code); // waits for the connection when offline
      clockOffset.current = latest.clockOffset;
      setSession(latest.session);
      return serverNow() >= getDeadline(latest.session);
    } catch (error) {
      if (error.code === 'permission-denied') return true;
      throw error;
    }
  }, [code, serverNow]);

  const submit = useCallback(async (reason) => {
    if (submitting.current || ended.current) return;
    submitting.current = true;
    clearTimeout(saveTimer.current);
    monitor.current?.stopMonitoring();
    setLastViolation(null);
    setSubmitReason(reason);
    setPhase('submitting');
    try {
      // The local clock can jump, and extra time granted during an outage has not arrived yet.
      if (reason === 'timeout' && !(await isTimeUp())) {
        submitting.current = false;
        setPhase('running');
        scheduleSaveRef.current();
        return;
      }
      const unsaved = dirty.current;
      const accepted = await CandidateService.submit(code, payload(unsaved), reason);
      if (accepted) dirty.current = {};
      finish(accepted ? {} : unsaved);
    } catch (error) {
      if (error.code === 'permission-denied' && await endIfClosed()) return;
      console.error('Submit failed:', error);
      submitting.current = false;
      setPhase('failed');
    }
  }, [code, payload, finish, endIfClosed, isTimeUp]);

  const flush = useCallback(async () => {
    clearTimeout(saveTimer.current);
    if (saving.current || submitting.current || ended.current) return;
    const batch = dirty.current;
    if (Object.keys(batch).length === 0) return;
    saving.current = true;
    waitingSince.current = null;
    let retryIn = SAVE_DELAY_MS;
    try {
      // Stays pending while offline and settles after reconnecting.
      await CandidateService.saveAnswers(code, payload(batch));
      failures.current = 0;
      // Text typed during the save differs from the batch, so it stays unsaved.
      dirty.current = Object.fromEntries(
        Object.entries(dirty.current).filter(([index, text]) => batch[index] !== text)
      );
      writeDraft(code, dirty.current, serverNow());
      setSaveState(Object.keys(dirty.current).length > 0 ? 'saving' : 'saved');
    } catch (error) {
      setSaveState('failed');
      if (error.code === 'permission-denied' && !submitting.current) {
        if (await endIfClosed()) return;
        submit('timeout'); // asks the server first, so a wrong local clock does no harm
        return;
      }
      console.error('Save failed:', error);
      retryIn = Math.min(30000, 2000 * 2 ** failures.current++);
    } finally {
      saving.current = false;
    }
    if (Object.keys(dirty.current).length > 0 && !submitting.current && !ended.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(flush, retryIn);
    }
  }, [code, payload, serverNow, endIfClosed, submit]);

  const scheduleSave = useCallback(() => {
    waitingSince.current ??= Date.now();
    clearTimeout(saveTimer.current);
    const longestWait = waitingSince.current + MAX_SAVE_WAIT_MS - Date.now();
    saveTimer.current = setTimeout(flush, Math.max(0, Math.min(SAVE_DELAY_MS, longestWait)));
  }, [flush]);
  scheduleSaveRef.current = scheduleSave;

  const edit = (index, text) => {
    if (submitting.current || ended.current) return;
    dirty.current = { ...dirty.current, [index]: text };
    writeDraft(code, dirty.current, serverNow());
    setAnswers((prev) => ({ ...prev, [index]: text }));
    setSaveState('saving');
    scheduleSave();
  };

  // Send edits recovered from the local draft.
  useEffect(() => {
    if (Object.keys(dirty.current).length > 0) {
      setSaveState('saving');
      scheduleSave();
    }
    return () => clearTimeout(saveTimer.current);
  }, [scheduleSave]);

  useEffect(() => CandidateService.watchSession(
    code,
    (latest) => {
      // Every candidate write sets lastUpdated to the server time, which reads as null until the
      // server confirms it. Such a snapshot is our own guess, not the truth.
      if (!latest.lastUpdated || submitting.current || ended.current) return;
      if (latest.studentUid !== uid) {
        release();
      } else if (latest.isCompleted) {
        finish(dirty.current);
      } else {
        setSession(latest);
        violationsRef.current = latest.violationCount;
        setViolations(latest.violationCount);
        if (latest.violationCount >= MAX_VIOLATIONS) submit('violations');
      }
    },
    (error) => {
      if (submitting.current) return; // the submission finds out by itself
      if (error.code === 'permission-denied') release();
      else console.error('Session updates stopped:', error);
    }
  ), [code, uid, finish, release, submit]);

  useEffect(() => {
    if (phase !== 'running') return undefined;
    const current = new AntiCheatMonitor((type, countsAsViolation) => {
      if (submitting.current || ended.current) return;
      // A held Ctrl+V repeats the event many times a second; that is one attempt.
      const now = Date.now();
      const isRepeat = now - (lastFlagAt.current[type] ?? 0) < REPEAT_MS;
      lastFlagAt.current[type] = now;
      if (isRepeat) return;

      CandidateService.recordFlag(code, type, countsAsViolation)
        .catch((error) => console.error('Flag not recorded:', error));
      if (!countsAsViolation) return;
      violationsRef.current += 1;
      setViolations(violationsRef.current);
      if (violationsRef.current >= MAX_VIOLATIONS) submit('violations');
      else setLastViolation(type);
    });
    monitor.current = current;
    current.startMonitoring();
    return () => current.stopMonitoring();
  }, [code, phase, submit]);

  // A phone that locks itself while the candidate reads would count as leaving the page.
  useEffect(() => {
    if (phase !== 'running') return undefined;
    let lock = null;
    let active = true;
    const keepAwake = async () => {
      if (document.hidden) return;
      lock = await navigator.wakeLock?.request('screen').catch(() => null);
      if (!active) lock?.release();
    };
    keepAwake();
    document.addEventListener('visibilitychange', keepAwake); // the browser drops it when hidden
    return () => {
      active = false;
      lock?.release();
      document.removeEventListener('visibilitychange', keepAwake);
    };
  }, [phase]);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    const warnUnsaved = (e) => {
      if (Object.keys(dirty.current).length === 0) return;
      e.preventDefault();
      e.returnValue = ''; // older Chrome and Safari need this
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    window.addEventListener('beforeunload', warnUnsaved);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      window.removeEventListener('beforeunload', warnUnsaved);
    };
  }, []);

  return {
    answers,
    deadline: deadline.current,
    serverNow,
    saveState: saveState !== 'saved' && !online ? 'offline' : saveState,
    online,
    phase,
    submitReason,
    violations,
    lastViolation,
    dismissViolation: () => setLastViolation(null),
    edit,
    flush,
    submit,
    resume: () => {
      setPhase('running');
      scheduleSave();
    }
  };
};
