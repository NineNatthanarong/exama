import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Exam from './Exam';
import { Loading } from './ui';
import { CandidateService } from './examService';
import { requestFullscreen } from './antiCheat';
import {
  countAnswered, formatCode, formatDateTime, getAnswer, isValidCode, MAX_VIOLATIONS, normalizeCode
} from './session';
import { clearDraft, loadDraft, toPayload } from './useExamSession';
import './Home.css';

const ACTIVE_CODE_KEY = 'exama:active-code';

const MESSAGES = {
  incomplete: 'รหัสเข้าสอบต้องมี 12 ตัว',
  unknown: 'ไม่พบรหัสนี้ กรุณาตรวจสอบแล้วลองใหม่',
  completed: 'รหัสนี้ส่งข้อสอบแล้ว ใช้เข้าสอบอีกไม่ได้',
  inactive: 'การสอบนี้ยังไม่เปิดหรือปิดรับแล้ว กรุณาติดต่อผู้คุมสอบ',
  otherDevice: 'รหัสนี้ถูกใช้บนอุปกรณ์อื่นแล้ว หากเป็นรหัสของคุณ ให้ผู้คุมสอบปลดอุปกรณ์เดิมก่อน',
  released: 'รหัสนี้ถูกปลดจากอุปกรณ์นี้แล้ว หากต้องการทำต่อที่นี่ ให้ใส่รหัสอีกครั้งหรือติดต่อผู้คุมสอบ',
  crowded: 'มีผู้เข้าสอบจากเครือข่ายนี้จำนวนมาก กรุณาแจ้งผู้คุมสอบ',
  network: 'เชื่อมต่ออินเทอร์เน็ตไม่ได้ กรุณาตรวจสอบแล้วลองใหม่',
  other: 'เกิดข้อผิดพลาด กรุณาลองใหม่ หากยังไม่ได้ให้ติดต่อผู้คุมสอบ'
};

const REASON_MESSAGES = {
  timeout: 'ระบบส่งให้อัตโนมัติเพราะหมดเวลา',
  violations: `ระบบส่งให้อัตโนมัติเพราะทำผิดกติกาครบ ${MAX_VIOLATIONS} ครั้ง`,
  admin: 'ผู้คุมสอบเป็นผู้ปิดการสอบนี้'
};

const errorMessage = (error) => {
  if (error.code === 'permission-denied') return MESSAGES.otherDevice;
  if (['unavailable', 'deadline-exceeded', 'auth/network-request-failed'].includes(error.code)) return MESSAGES.network;
  console.error(error);
  return error.code === 'auth/too-many-requests' ? MESSAGES.crowded : MESSAGES.other;
};

const CodeInput = ({ code, onChange, ...props }) => {
  const handleChange = (e) => {
    const input = e.target;
    const next = normalizeCode(input.value);
    const beforeCaret = normalizeCode(input.value.slice(0, input.selectionStart));
    // Writing the value here, not only in state, keeps React from moving the caret to the end.
    input.value = formatCode(next);
    const caret = formatCode(beforeCaret).length;
    input.setSelectionRange(caret, caret);
    onChange(next);
  };
  return <input {...props} type="text" value={formatCode(code)} onChange={handleChange} />;
};

const CodeForm = ({ code, onChange, onSubmit, busy, error }) => (
  <main className="home">
    <div className="home-column">
      <h1>เข้าสอบ</h1>
      <p className="muted">ใส่รหัสเข้าสอบที่ได้รับจากผู้คุมสอบ</p>
      <form className="panel" onSubmit={onSubmit} noValidate>
        <div className="form-group">
          <label htmlFor="exam-code">รหัสเข้าสอบ</label>
          <CodeInput
            id="exam-code"
            className="input code home-code"
            code={code}
            onChange={onChange}
            readOnly={busy}
            aria-invalid={Boolean(error)}
            aria-describedby="exam-code-hint exam-code-error"
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
          />
          <p id="exam-code-hint" className="hint">ตัวอักษรและตัวเลข 12 ตัว ไม่ต้องพิมพ์ขีด</p>
          <p id="exam-code-error" className="error-message" role="alert">{error}</p>
        </div>
        <button type="submit" className="btn btn-primary home-wide" disabled={busy}>
          {busy ? 'กำลังตรวจสอบ…' : 'ตรวจสอบรหัส'}
        </button>
      </form>
      <p className="home-admin small"><Link reloadDocument to="/admin">สำหรับผู้ดูแลระบบ</Link></p>
    </div>
  </main>
);

const PreCheck = ({ session, onStart, onBack, busy, error }) => {
  const [accepted, setAccepted] = useState(false);
  const headingRef = useRef(null);
  useEffect(() => headingRef.current.focus(), []);
  return (
    <main className="home">
      <div className="home-column home-column-wide panel">
        <h1 ref={headingRef} tabIndex={-1}>{session.examTitle}</h1>
        {session.examDescription && <p className="home-description">{session.examDescription}</p>}
        <dl className="home-facts">
          {session.studentName && <div><dt>ผู้เข้าสอบ</dt><dd>{session.studentName}</dd></div>}
          <div><dt>จำนวนข้อ</dt><dd className="num">{session.questionCount} ข้อ</dd></div>
          <div>
            <dt>เวลาสอบ</dt>
            <dd className="num">{Number(session.timeLimit) + Number(session.extraMinutes || 0)} นาที</dd>
          </div>
        </dl>

        {session.startTime && (
          <p className="notice notice-warning">การสอบนี้เริ่มไปแล้ว และเวลายังเดินอยู่</p>
        )}

        <h2>กติกาการสอบ</h2>
        <ul className="home-rules">
          <li>ห้ามสลับแท็บ ออกจากหน้าต่างสอบ คัดลอก วางข้อความ หรือเปิดเครื่องมือนักพัฒนา ทำผิดครบ {MAX_VIOLATIONS} ครั้ง ระบบจะส่งข้อสอบทันที</li>
          <li>เวลาเริ่มเดินเมื่อกดเริ่ม และเดินต่อแม้ปิดหน้านี้ หมดเวลาแล้วระบบจะส่งให้เอง</li>
          <li>รีเฟรชหน้าได้ คำตอบที่พิมพ์ไว้ไม่หาย</li>
          <li>ตอบด้วยการพิมพ์เท่านั้น</li>
          <li>ถ้าใช้โทรศัพท์หรือแท็บเล็ต ให้ปิดการล็อกหน้าจออัตโนมัติก่อนเริ่ม</li>
        </ul>

        <label className="home-consent">
          <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
          <span>ฉันอ่านและยอมรับกติกาการสอบ</span>
        </label>
        <p className="error-message" role="alert">{error}</p>
        <div className="home-actions">
          <button type="button" className="btn btn-primary" onClick={onStart} disabled={!accepted || busy}>
            {busy ? 'กำลังเปิดข้อสอบ…' : session.startTime ? 'ทำข้อสอบต่อ' : 'เริ่มทำข้อสอบ'}
          </button>
          <button type="button" className="btn btn-quiet" onClick={onBack} disabled={busy}>ใช้รหัสอื่น</button>
        </div>
      </div>
    </main>
  );
};

const Finished = ({ session, late, onRestart }) => {
  const headingRef = useRef(null);
  useEffect(() => headingRef.current.focus(), []);
  return (
    <main className="home">
      <div className="home-column panel">
        <h1 ref={headingRef} tabIndex={-1}>ส่งข้อสอบแล้ว</h1>
        <p>{REASON_MESSAGES[session.submitReason] ?? 'ระบบได้รับข้อสอบของคุณแล้ว'}</p>
        <dl className="home-facts">
          <div><dt>การสอบ</dt><dd>{session.examTitle}</dd></div>
          {/* Missing when the final copy could not be read back. */}
          {session.isCompleted && (
            <>
              <div>
                <dt>ตอบแล้ว</dt>
                <dd className="num">{countAnswered(session)} จาก {session.questionCount} ข้อ</dd>
              </div>
              <div><dt>เวลาที่ส่ง</dt><dd className="num">{formatDateTime(session.completedAt)}</dd></div>
            </>
          )}
        </dl>
        {late.length > 0 ? (
          <section className="home-late">
            <p className="notice notice-warning">
              คำตอบด้านล่างมาถึงหลังปิดรับ จึงไม่ถูกบันทึก แสดงหน้านี้ให้ผู้คุมสอบดูก่อนปิด
            </p>
            {late.map(([index, text]) => (
              <div key={index}>
                <h2>ข้อ {Number(index) + 1}</h2>
                <p className="home-late-answer">{text || 'ลบคำตอบทั้งหมด'}</p>
              </div>
            ))}
          </section>
        ) : <p>ปิดหน้าต่างนี้ได้เลย</p>}
        <button type="button" className="btn btn-quiet home-restart" onClick={onRestart}>ใส่รหัสอื่น</button>
      </div>
    </main>
  );
};

const Home = () => {
  const [code, setCode] = useState(() => localStorage.getItem(ACTIVE_CODE_KEY) ?? '');
  // name: restoring | code | check | exam | finished
  const [stage, setStage] = useState(() => ({ name: code ? 'restoring' : 'code' }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const showCodeForm = (message = '') => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    setError(message);
    setStage({ name: 'code' });
  };

  const forgetCode = (message) => {
    localStorage.removeItem(ACTIVE_CODE_KEY);
    showCodeForm(message);
  };

  const forgetSession = (id) => {
    localStorage.removeItem(ACTIVE_CODE_KEY);
    clearDraft(id);
  };

  // unsent: answers the server did not confirm, compared with what it really holds.
  const showFinished = async (session, unsent = {}) => {
    const final = await CandidateService.getSession(session.id).catch(() => null) ?? session;
    const late = Object.entries(unsent).filter(([index, text]) => getAnswer(final, index) !== text);
    // Late answers exist nowhere else, so keep the code and draft: a reload shows them again.
    if (late.length === 0) forgetSession(session.id);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    setStage({ name: 'finished', session: final, late });
  };

  // Starts or resumes. The rules decide whether the exam may run, not the local clock.
  const begin = async (session) => {
    try {
      const run = await CandidateService.start(session);
      localStorage.setItem(ACTIVE_CODE_KEY, session.id);
      setStage({ name: 'exam', run: { ...run, keptOwnership: Boolean(session.studentUid) } });
      return;
    } catch (startError) {
      if (startError.code !== 'permission-denied') throw startError;
    }

    const latest = await CandidateService.getSession(session.id);
    if (!latest) return forgetCode(MESSAGES.unknown);
    if (latest.isCompleted) return showFinished(latest);
    if (!latest.studentUid) return showCodeForm(MESSAGES.inactive);
    // An earlier attempt claimed the code but its reply was lost: resume as the owner.
    if (!session.studentUid) return begin(latest);

    // Ours, still open, yet refused: out of time or out of violations, so it can only be closed.
    const unsent = loadDraft(latest, true);
    const reason = latest.violationCount >= MAX_VIOLATIONS ? 'violations' : 'timeout';
    const accepted = await CandidateService.submit(latest.id, toPayload(unsent), reason);
    return showFinished(latest, accepted ? {} : unsent);
  };

  const open = async (target, isRestoring, isCancelled = () => false) => {
    const session = await CandidateService.getSession(target);
    if (isCancelled()) return undefined;
    if (!session) return forgetCode(MESSAGES.unknown);
    if (session.isCompleted) {
      return isRestoring ? showFinished(session, loadDraft(session, true)) : showCodeForm(MESSAGES.completed);
    }
    if (session.studentUid) return begin(session); // readable and claimed means it is ours
    return setStage({ name: 'check', session });
  };

  useEffect(() => {
    if (stage.name !== 'restoring') return undefined;
    let cancelled = false;
    open(code, true, () => cancelled).catch((openError) => {
      if (cancelled) return;
      if (openError.code === 'permission-denied') forgetCode(MESSAGES.otherDevice);
      else showCodeForm(errorMessage(openError)); // the code stays stored for the next try
    });
    return () => { cancelled = true; };
    // Runs once, for the code found in storage at load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const attempt = async (action) => {
    setBusy(true);
    setError('');
    try {
      // Firestore writes wait forever offline, which would leave the button spinning.
      if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'unavailable' });
      await action();
    } catch (actionError) {
      setError(errorMessage(actionError));
    } finally {
      setBusy(false);
    }
  };

  const handleCode = (e) => {
    e.preventDefault();
    if (!isValidCode(code)) return setError(MESSAGES.incomplete);
    return attempt(() => open(code, false));
  };

  const handleStart = () => {
    requestFullscreen(); // must run inside the click, before anything is awaited
    attempt(() => begin(stage.session));
  };

  const handleRestart = () => {
    if (stage.name === 'finished') forgetSession(stage.session.id); // may be a shared computer
    setCode('');
    showCodeForm();
  };

  switch (stage.name) {
    case 'restoring':
      return <Loading label="กำลังเปิดข้อสอบที่ทำค้างไว้…" />;
    case 'check':
      return <PreCheck session={stage.session} onStart={handleStart} onBack={handleRestart} busy={busy} error={error} />;
    case 'exam':
      return (
        <Exam
          run={stage.run}
          onFinished={(unsent) => showFinished(stage.run.session, unsent)}
          onReleased={() => forgetCode(MESSAGES.released)}
        />
      );
    case 'finished':
      return <Finished session={stage.session} late={stage.late} onRestart={handleRestart} />;
    default:
      return <CodeForm code={code} onChange={(next) => { setCode(next); setError(''); }} onSubmit={handleCode} busy={busy} error={error} />;
  }
};

export default Home;
