import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExamService } from './examService';
import { analyzeTextForAI } from './antiCheat';
import { MAX_VIOLATIONS, STATUS_LABELS, downloadCsv, formatDateTime, getAnswer, getPoints, getStatus } from './session';
import {
  candidateName,
  csvName,
  displayCode,
  flagSummary,
  getPointError,
  getStartTime,
  getViolations,
  isGradable,
  isStale,
  listFlags,
  roundPoints,
  submitReasonLabel,
  useNow
} from './adminView';
import { ConfirmDialog, Dialog, useToast } from './ui';

const maxTotal = (exam) => roundPoints(exam.questions.reduce((sum, question) => sum + getPoints(question), 0));

const QuestionGrade = ({ number, question, answer, value, error, onChange }) => {
  const max = getPoints(question);
  const hint = useMemo(() => analyzeTextForAI(answer), [answer]);
  const id = `grade-${number}`;
  return (
    <li className="grade-question">
      <h4>ข้อ {number}</h4>
      <p className="grade-text">{String(question.question || '')}</p>
      {answer.trim() ? (
        <div className="grade-answer">{answer}</div>
      ) : (
        <p className="grade-answer grade-blank">ไม่ได้ตอบ</p>
      )}
      {hint.likelihood !== 'low' && (
        <p className="notice notice-warning small grade-hint">
          พบสำนวนที่ควรอ่านประกอบ ไม่ใช่หลักฐานการทุจริต: {hint.matches.join(', ')}
        </p>
      )}
      <div className="grade-points">
        <label htmlFor={id}>คะแนนข้อ {number}</label>
        <input
          id={id}
          className="input num"
          type="number"
          min="0"
          max={max}
          step="0.5"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onWheel={(e) => e.currentTarget.blur()}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        <span className="num">จาก {max}</span>
        {error && <p id={`${id}-error`} className="error-message">{error}</p>}
      </div>
    </li>
  );
};

const Grader = ({ exam, session, score, status, onDirtyChange, onBack, onSaved }) => {
  // Set once on opening: a live update must not replace what the grader is typing.
  const [points, setPoints] = useState(() => exam.questions.map((_, index) => String(score?.points?.[index] ?? '')));
  const [feedback, setFeedback] = useState(() => String(score?.feedback ?? ''));
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(null); // { goNext } when another grader saved first
  const revision = useRef(score?.revision ?? null);
  const formRef = useRef(null);
  const headingRef = useRef(null);
  const toast = useToast();

  useEffect(() => {
    headingRef.current.focus();
    return () => onDirtyChange(false);
  }, [onDirtyChange]);

  const errors = points.map((value, index) => {
    const error = getPointError(value, getPoints(exam.questions[index]));
    // An empty box is only an error once saving was attempted.
    return value.trim() || showErrors ? error : '';
  });
  const scored = points.filter((value, index) => !getPointError(value, getPoints(exam.questions[index])));
  const total = roundPoints(scored.reduce((sum, value) => sum + Number(value), 0));
  const blanks = points
    .map((value, index) => (!value.trim() && !getAnswer(session, index).trim() ? index : -1))
    .filter((index) => index >= 0);

  const changePoints = (next) => {
    setPoints(next);
    onDirtyChange(true);
  };

  const save = async (goNext) => {
    setConflict(null);
    if (scored.length < points.length) {
      setShowErrors(true);
      const invalid = points.findIndex((value, index) => getPointError(value, getPoints(exam.questions[index])));
      formRef.current.querySelector(`#grade-${invalid + 1}`).focus();
      return;
    }
    setSaving(true);
    try {
      revision.current = await ExamService.saveScore(
        session,
        Object.fromEntries(points.map((value, index) => [index, Number(value)])),
        feedback.trim(),
        revision.current
      );
      toast(`บันทึกคะแนนของ ${candidateName(session)} แล้ว`);
      if (!formRef.current) return; // the grader has already left this candidate
      onDirtyChange(false);
      if (goNext) onSaved();
    } catch (error) {
      if (error.code === 'score-conflict' && formRef.current) {
        setConflict({ goNext });
        setSaving(false);
        return;
      }
      console.error('Saving score failed:', error);
      toast('บันทึกคะแนนไม่สำเร็จ คะแนนที่กรอกยังอยู่ กรุณาลองใหม่', 'error');
    }
    setSaving(false);
  };

  return (
    <form
      ref={formRef}
      className="panel"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save(false);
      }}
    >
      <button type="button" className="btn btn-quiet grade-back" onClick={onBack}>กลับไปรายชื่อ</button>
      <h3 ref={headingRef} tabIndex={-1} className="grade-heading">
        {candidateName(session)} <span className="code">{displayCode(session)}</span>
      </h3>

      {!isGradable(session) && (
        <p className="notice notice-warning list-note">ผู้เข้าสอบกลับมาทำข้อสอบต่อ คำตอบอาจเปลี่ยนหลังให้คะแนน</p>
      )}

      {isStale(session, score) && (
        <p className="notice notice-warning list-note">คำตอบเปลี่ยนหลังการตรวจครั้งล่าสุด กรุณาตรวจใหม่</p>
      )}

      <dl className="grade-summary">
        <div><dt>สถานะ</dt><dd>{STATUS_LABELS[status]}</dd></div>
        <div><dt>ส่งโดย</dt><dd>{session.isCompleted ? submitReasonLabel(session) : 'ยังไม่ส่ง'}</dd></div>
        <div><dt>เริ่ม</dt><dd>{formatDateTime(getStartTime(session))}</dd></div>
        <div><dt>ส่งเมื่อ</dt><dd>{formatDateTime(session.completedAt)}</dd></div>
        <div>
          <dt>ผิดกติกา</dt>
          <dd className={getViolations(session) >= MAX_VIOLATIONS ? 'grade-violations' : undefined}>
            {getViolations(session)} ครั้ง
            {listFlags(session).length > 0 && <span className="small"> ({flagSummary(session)})</span>}
          </dd>
        </div>
        {score && (
          <div>
            <dt>ตรวจล่าสุด</dt>
            <dd>{String(score.gradedBy || '-')} {formatDateTime(score.gradedAt)}</dd>
          </div>
        )}
      </dl>

      <fieldset className="grade-fields" disabled={saving}>
        <ol className="grade-questions">
          {exam.questions.map((question, index) => (
            <QuestionGrade
              key={index}
              number={index + 1}
              question={question}
              answer={getAnswer(session, index)}
              value={points[index]}
              error={errors[index]}
              onChange={(value) => changePoints(points.map((old, i) => (i === index ? value : old)))}
            />
          ))}
        </ol>
        <div className="form-group">
          <label htmlFor="grade-feedback">บันทึกของผู้ตรวจ (ไม่บังคับ)</label>
          <textarea
            id="grade-feedback"
            className="input"
            rows="3"
            value={feedback}
            onChange={(e) => {
              setFeedback(e.target.value);
              onDirtyChange(true);
            }}
            aria-describedby="grade-feedback-hint"
          />
          <p id="grade-feedback-hint" className="hint">ผู้เข้าสอบไม่เห็นข้อความนี้</p>
        </div>
      </fieldset>

      <div className="grade-footer">
        <p className="num">
          <strong>รวม {total} จาก {maxTotal(exam)}</strong>{' '}
          <span className="muted small">ให้คะแนนแล้ว {scored.length} จาก {points.length} ข้อ</span>
        </p>
        {blanks.length > 0 && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={saving}
            onClick={() => changePoints(points.map((value, index) => (blanks.includes(index) ? '0' : value)))}
          >
            ให้ 0 ข้อที่ไม่ได้ตอบ ({blanks.length})
          </button>
        )}
        <button type="submit" className="btn btn-secondary" disabled={saving}>{saving ? 'กำลังบันทึก…' : 'บันทึก'}</button>
        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => save(true)}>
          บันทึกและตรวจคนถัดไป
        </button>
      </div>

      {conflict && (
        <ConfirmDialog
          title="มีผู้ตรวจคนอื่นบันทึกคะแนนแล้ว"
          confirmLabel="ใช้คะแนนของฉันแทน"
          danger
          onClose={() => setConflict(null)}
          onConfirm={() => {
            revision.current = score?.revision ?? null;
            return save(conflict.goNext);
          }}
        >
          <p>
            {score
              ? `${String(score.gradedBy || '-')} ให้คะแนนรวม ${roundPoints(score.total)} หากบันทึกต่อ คะแนนนั้นจะถูกแทนที่`
              : 'คะแนนเดิมถูกลบไปแล้ว ต้องการบันทึกคะแนนของคุณหรือไม่'}
          </p>
        </ConfirmDialog>
      )}
    </form>
  );
};

const DeleteAllDialog = ({ ids, onClose }) => {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await ExamService.deleteExamSessions(ids);
      toast(`ลบผู้เข้าสอบ ${ids.length} คนแล้ว`);
    } catch (error) {
      console.error('Deleting results failed:', error);
      toast('ลบไม่ครบ กรุณาตรวจสอบรายชื่อที่เหลือแล้วลองใหม่', 'error');
    }
    onClose();
  };

  return (
    <Dialog title={`ลบผลสอบที่ส่งแล้วทั้งหมด ${ids.length} คน?`} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <p>คำตอบและคะแนนทั้งหมดจะถูกลบถาวร กู้คืนไม่ได้ ควรดาวน์โหลดผลสอบ CSV เก็บไว้ก่อน</p>
        <div className="form-group delete-all-confirm">
          <label htmlFor="delete-all-count">พิมพ์ {ids.length} เพื่อยืนยัน</label>
          <input
            id="delete-all-count"
            className="input"
            inputMode="numeric"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>ยกเลิก</button>
          <button type="submit" className="btn btn-danger" disabled={busy || typed.trim() !== String(ids.length)}>
            {busy ? 'กำลังลบ…' : 'ลบถาวร'}
          </button>
        </div>
      </form>
    </Dialog>
  );
};

const GradingPanel = ({ exam, sessions, scores, guard, onDirtyChange }) => {
  const [openId, setOpenId] = useState(null);
  const [deletingIds, setDeletingIds] = useState(null);
  const now = useNow();
  const toast = useToast();

  const gradable = sessions.filter((session) => isGradable(session, now));
  const submittedIds = gradable.filter((session) => session.isCompleted).map((session) => session.id);
  const isGraded = (session) => scores[session.id] && !isStale(session, scores[session.id]);
  const gradedCount = gradable.filter(isGraded).length;
  const max = maxTotal(exam);
  const open = sessions.find((session) => session.id === openId);

  const openNext = () => {
    const index = gradable.findIndex((session) => session.id === openId);
    const next = [...gradable.slice(index + 1), ...gradable.slice(0, Math.max(index, 0))].find(
      (session) => !isGraded(session)
    );
    if (!next) toast('ตรวจครบทุกคนแล้ว');
    setOpenId(next?.id ?? null);
  };

  const downloadResults = () =>
    downloadCsv(csvName(exam, 'ผลสอบ'), [
      [
        'ชื่อ', 'รหัสสอบ', 'สถานะ', 'เริ่ม', 'ส่งเมื่อ', 'ส่งโดย', 'จำนวนครั้งที่ผิดกติกา', 'รายละเอียดการผิดกติกา',
        ...exam.questions.map((question, index) => `คะแนนข้อ ${index + 1} (เต็ม ${getPoints(question)})`),
        'คะแนนรวม', 'คะแนนเต็ม', 'หมายเหตุ', 'บันทึกของผู้ตรวจ',
        ...exam.questions.map((_, index) => `คำตอบข้อ ${index + 1}`)
      ],
      ...gradable.map((session) => {
        const score = scores[session.id];
        return [
          candidateName(session),
          displayCode(session),
          STATUS_LABELS[getStatus(session, now)],
          formatDateTime(getStartTime(session)),
          formatDateTime(session.completedAt),
          session.isCompleted ? submitReasonLabel(session) : '',
          getViolations(session),
          flagSummary(session),
          ...exam.questions.map((_, index) => score?.points?.[index] ?? ''),
          score ? roundPoints(score.total) : '',
          max,
          isStale(session, score) ? 'คำตอบเปลี่ยนหลังตรวจ' : '',
          score?.feedback ?? '',
          ...exam.questions.map((_, index) => getAnswer(session, index))
        ];
      })
    ]);

  if (open) {
    return (
      <Grader
        key={open.id}
        exam={exam}
        session={open}
        score={scores[open.id]}
        status={getStatus(open, now)}
        onDirtyChange={onDirtyChange}
        onBack={() => guard(() => setOpenId(null))}
        onSaved={openNext}
      />
    );
  }

  return (
    <section className="panel" aria-label="ตรวจให้คะแนน">
      {openId && <p className="notice notice-warning list-note" role="status">ผู้เข้าสอบที่เปิดอยู่ถูกลบไปแล้ว</p>}
      {gradable.length === 0 ? (
        <p className="list-empty muted">ยังไม่มีคำตอบให้ตรวจ รายชื่อจะขึ้นที่นี่เมื่อมีผู้ส่งข้อสอบหรือหมดเวลา</p>
      ) : (
        <>
          <div className="list-toolbar">
            <p className="list-summary num" role="status">ตรวจแล้ว {gradedCount} จาก {gradable.length} คน</p>
            <button type="button" className="btn btn-secondary" onClick={downloadResults}>ดาวน์โหลดผลสอบ</button>
          </div>
          <table className="list-table">
            <thead>
              <tr>
                <th scope="col">ชื่อ</th>
                <th scope="col">รหัส</th>
                <th scope="col">สถานะ</th>
                <th scope="col">ส่งเมื่อ</th>
                <th scope="col">ผิดกติกา</th>
                <th scope="col">คะแนน</th>
                <th scope="col"><span className="sr-only">ตรวจ</span></th>
              </tr>
            </thead>
            <tbody>
              {gradable.map((session) => {
                const status = getStatus(session, now);
                const score = scores[session.id];
                const violations = getViolations(session);
                return (
                  <tr key={session.id}>
                    <td className="cell-name" data-label="ชื่อ">{candidateName(session)}</td>
                    <td data-label="รหัส"><span className="code">{displayCode(session)}</span></td>
                    <td data-label="สถานะ"><span className={`badge badge-${status}`}>{STATUS_LABELS[status]}</span></td>
                    <td className="small" data-label="ส่งเมื่อ">{formatDateTime(session.completedAt)}</td>
                    <td className="num" data-label="ผิดกติกา">
                      {violations > 0 ? <span className="badge badge-danger">{violations} ครั้ง</span> : 'ไม่มี'}
                    </td>
                    <td className="num" data-label="คะแนน">
                      {score ? <strong>{roundPoints(score.total)}/{max}</strong> : 'ยังไม่ตรวจ'}
                      {isStale(session, score) && <div className="small">คำตอบเปลี่ยน ต้องตรวจใหม่</div>}
                    </td>
                    <td className="cell-action">
                      <button
                        type="button"
                        className={`btn btn-small ${score ? 'btn-secondary' : 'btn-primary'}`}
                        aria-label={`${score ? 'ดูหรือแก้คะแนน' : 'ตรวจ'} ${candidateName(session)} ${displayCode(session)}`}
                        onClick={() => setOpenId(session.id)}
                      >
                        {score ? 'ดูหรือแก้' : 'ตรวจ'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {submittedIds.length > 0 && (
            <div className="list-danger">
              <button type="button" className="btn btn-quiet danger" onClick={() => setDeletingIds(submittedIds)}>
                ลบผลสอบที่ส่งแล้วทั้งหมด ({submittedIds.length})
              </button>
            </div>
          )}
        </>
      )}
      {deletingIds && <DeleteAllDialog ids={deletingIds} onClose={() => setDeletingIds(null)} />}
    </section>
  );
};

export default GradingPanel;
