import React, { useEffect, useRef, useState } from 'react';
import { ConfirmDialog, Dialog } from './ui';
import { requestFullscreen } from './antiCheat';
import { FLAG_LABELS, formatDuration, getPoints, MAX_VIOLATIONS } from './session';
import { useExamSession } from './useExamSession';
import './Exam.css';

const SAVE_LABELS = {
  saved: 'บันทึกแล้ว',
  saving: 'กำลังบันทึก',
  offline: 'ออฟไลน์ คำตอบเก็บในเครื่องนี้',
  failed: 'บันทึกไม่สำเร็จ'
};

const SUBMITTING_LABELS = {
  manual: 'กำลังส่งข้อสอบ',
  timeout: 'หมดเวลา กำลังส่งข้อสอบ',
  violations: `ทำผิดกติกาครบ ${MAX_VIOLATIONS} ครั้ง กำลังส่งข้อสอบ`
};

const Timer = ({ deadline, serverNow, onExpire }) => {
  const [remaining, setRemaining] = useState(() => deadline - serverNow());
  const expire = useRef(onExpire);
  expire.current = onExpire;

  useEffect(() => {
    const tick = () => {
      const left = deadline - serverNow();
      setRemaining(left);
      if (left <= 0) expire.current();
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [deadline, serverNow]);

  const warning = remaining <= 60000 ? 'เหลือเวลาไม่เกิน 1 นาที'
    : remaining <= 300000 ? 'เหลือเวลาไม่เกิน 5 นาที' : '';
  return (
    <div className={`exam-timer ${warning ? 'exam-timer-low' : ''}`}>
      <span className="small">เวลาที่เหลือ</span>
      <strong className="num">{formatDuration(remaining)}</strong>
      {/* Changes only at the two thresholds, so it is not read out every second. */}
      <span className="exam-timer-warning small" role="status">{warning}</span>
    </div>
  );
};

const FullscreenNotice = () => {
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  useEffect(() => {
    const update = () => setIsFullscreen(Boolean(document.fullscreenElement));
    update();
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  return (
    <div role="status">
      {!isFullscreen && document.fullscreenEnabled && (
        <div className="notice notice-warning exam-fullscreen">
          <span>หน้าสอบไม่ได้อยู่ในโหมดเต็มจอ</span>
          <button type="button" className="btn btn-secondary btn-small" onClick={requestFullscreen}>
            เปิดเต็มจอ
          </button>
        </div>
      )}
    </div>
  );
};

const questionNumbers = (indexes) => indexes.map((index) => index + 1).join(', ');

const Exam = ({ run, onFinished, onReleased }) => {
  const { questions } = run;
  const exam = useExamSession(run, { onFinished, onReleased });
  const { answers, phase, violations } = exam;
  const isAnswered = (index) => answers[index].trim() !== '';
  const indexes = questions.map((_, index) => index);

  const [current, setCurrent] = useState(() => Math.max(0, indexes.findIndex((index) => !isAnswered(index))));
  const [marked, setMarked] = useState({});
  const [confirming, setConfirming] = useState(false);
  const headingRef = useRef(null);
  const shouldFocus = useRef(false);

  useEffect(() => {
    if (shouldFocus.current) headingRef.current?.focus();
    shouldFocus.current = false;
  }, [current]);

  const goTo = (index) => {
    exam.flush();
    shouldFocus.current = true;
    setCurrent(index);
  };

  if (phase !== 'running') {
    const failed = phase === 'failed';
    return (
      <main className="exam-closing">
        <div className="panel" role="status">
          <h1>{failed ? 'ส่งข้อสอบไม่สำเร็จ' : SUBMITTING_LABELS[exam.submitReason] ?? 'กำลังปิดการสอบ'}</h1>
          <p>
            {failed
              ? 'คำตอบทั้งหมดยังอยู่ในเครื่องนี้ กรุณาลองส่งอีกครั้ง หากยังไม่ได้ให้แจ้งผู้คุมสอบ'
              : exam.online
                ? 'อย่าเพิ่งปิดหน้านี้จนกว่าจะส่งเสร็จ'
                : 'ขาดการเชื่อมต่ออินเทอร์เน็ต เปิดหน้านี้ไว้ ระบบจะส่งให้ทันทีที่เชื่อมต่อได้'}
          </p>
          {failed && (
            <div className="exam-closing-actions">
              <button type="button" className="btn btn-primary" onClick={() => exam.submit(exam.submitReason)}>
                ส่งอีกครั้ง
              </button>
              {exam.submitReason === 'manual' && (
                <button type="button" className="btn btn-secondary" onClick={exam.resume}>กลับไปทำข้อสอบ</button>
              )}
            </div>
          )}
        </div>
      </main>
    );
  }

  const closeDialogs = () => {
    setConfirming(false);
    exam.dismissViolation();
  };

  const question = questions[current];
  const answeredCount = indexes.filter(isAnswered).length;
  const unanswered = indexes.filter((index) => !isAnswered(index));
  const markedIndexes = indexes.filter((index) => marked[index]);
  const hasSaveProblem = exam.saveState === 'offline' || exam.saveState === 'failed';

  return (
    <div className="exam">
      <header className="exam-header">
        <div className="exam-header-inner">
          <h1 className="exam-title" title={run.session.examTitle}>{run.session.examTitle}</h1>
          <Timer deadline={exam.deadline} serverNow={exam.serverNow} onExpire={() => exam.submit('timeout')} />
          <div className="exam-meta small">
            <span className="num">ตอบแล้ว {answeredCount}/{questions.length}</span>
            <span className={`num ${violations > 0 ? 'exam-meta-danger' : ''}`}>
              ผิดกติกา {violations}/{MAX_VIOLATIONS}
            </span>
            <span className={hasSaveProblem ? 'exam-meta-danger' : ''}>{SAVE_LABELS[exam.saveState]}</span>
          </div>
        </div>
        {/* Only problems are announced; saving happens too often to read out. */}
        <span className="exam-sr-only" role="status">{hasSaveProblem ? SAVE_LABELS[exam.saveState] : ''}</span>
      </header>

      <div className="exam-layout">
        <main className="exam-main">
          <FullscreenNotice />
          <section className="panel exam-paper" aria-labelledby="question-heading">
            <div className="exam-question-head">
              <h2 id="question-heading" ref={headingRef} tabIndex={-1}>
                ข้อ {current + 1} จาก {questions.length}
              </h2>
              <span className="muted num">{getPoints(question)} คะแนน</span>
            </div>
            <p className="exam-question">{question.question}</p>

            <label className="exam-answer-label" htmlFor="answer">คำตอบข้อ {current + 1}</label>
            <textarea
              key={current}
              id="answer"
              className="exam-answer"
              value={answers[current]}
              onChange={(e) => exam.edit(current, e.target.value)}
              aria-describedby="answer-count"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
            />
            <p id="answer-count" className="muted small num">{answers[current].length.toLocaleString('th-TH')} ตัวอักษร</p>

            <div className="exam-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => goTo(current - 1)}
                disabled={current === 0}
              >
                ข้อก่อนหน้า
              </button>
              <button
                type="button"
                className="btn btn-secondary exam-mark"
                aria-pressed={Boolean(marked[current])}
                onClick={() => setMarked((prev) => ({ ...prev, [current]: !prev[current] }))}
              >
                {marked[current] ? 'ทำเครื่องหมายไว้แล้ว' : 'ทำเครื่องหมายไว้ทบทวน'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => goTo(current + 1)}
                disabled={current === questions.length - 1}
              >
                ข้อถัดไป
              </button>
            </div>
          </section>
        </main>

        <nav className="panel exam-nav" aria-labelledby="nav-heading">
          <h2 id="nav-heading">ข้อสอบทั้งหมด</h2>
          <ol className="exam-nav-list">
            {indexes.map((index) => (
              <li key={index}>
                <button
                  type="button"
                  className={`exam-nav-item num ${isAnswered(index) ? 'is-answered' : ''} ${marked[index] ? 'is-marked' : ''}`}
                  aria-current={index === current ? 'step' : undefined}
                  aria-label={`ข้อ ${index + 1} ${isAnswered(index) ? 'ตอบแล้ว' : 'ยังไม่ตอบ'}${marked[index] ? ' ทำเครื่องหมายไว้' : ''}`}
                  onClick={() => goTo(index)}
                >
                  {index + 1}
                </button>
              </li>
            ))}
          </ol>
          <ul className="exam-legend small muted" aria-hidden="true">
            <li><span className="exam-nav-item is-answered" />ตอบแล้ว</li>
            <li><span className="exam-nav-item" />ยังไม่ตอบ</li>
            <li><span className="exam-nav-item is-marked" />ไว้ทบทวน</li>
            <li><span className="exam-nav-item is-current" />ข้อที่กำลังทำ</li>
          </ul>
          <button type="button" className="btn btn-primary exam-submit" onClick={() => setConfirming(true)}>
            ส่งข้อสอบ
          </button>
        </nav>
      </div>

      {/* One dialog at a time: a violation takes over from the submit confirmation. */}
      {exam.lastViolation ? (
        <Dialog title="ตรวจพบการทำผิดกติกา" onClose={closeDialogs}>
          <div role="status">
            <p>ระบบตรวจพบ: {FLAG_LABELS[exam.lastViolation]}</p>
            <p>
              ครั้งที่ {violations} จาก {MAX_VIOLATIONS} หากเกิดขึ้นอีก {MAX_VIOLATIONS - violations} ครั้ง
              ระบบจะส่งข้อสอบทันที
            </p>
          </div>
          <div className="dialog-actions">
            <button type="button" className="btn btn-primary" onClick={closeDialogs}>กลับไปทำข้อสอบ</button>
          </div>
        </Dialog>
      ) : confirming && (
        <ConfirmDialog
          title="ส่งข้อสอบ"
          confirmLabel="ส่งข้อสอบ"
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            exam.submit('manual');
          }}
        >
          <div className="exam-confirm">
            {answeredCount === 0 ? (
              <p className="notice notice-danger">คุณยังไม่ได้ตอบข้อใดเลย</p>
            ) : unanswered.length > 0 ? (
              <p className="notice notice-warning">ยังไม่ตอบ {unanswered.length} ข้อ: ข้อ {questionNumbers(unanswered)}</p>
            ) : (
              <p>ตอบครบทั้ง {questions.length} ข้อแล้ว</p>
            )}
            {markedIndexes.length > 0 && (
              <p className="notice notice-warning">ทำเครื่องหมายไว้ทบทวน: ข้อ {questionNumbers(markedIndexes)}</p>
            )}
            <p>เมื่อส่งแล้วจะกลับมาแก้คำตอบไม่ได้</p>
          </div>
        </ConfirmDialog>
      )}
    </div>
  );
};

export default Exam;
