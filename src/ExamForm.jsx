import React, { useEffect, useRef, useState } from 'react';
import { ExamService } from './examService';
import { DEFAULT_POINTS, getPoints } from './session';
import { roundPoints } from './adminView';
import { ConfirmDialog, useToast } from './ui';

let nextKey = 0;
const newQuestion = (question = '', points = DEFAULT_POINTS) => ({ key: nextKey++, question, points: String(points) });

const validate = ({ title, timeLimit, questions }) => {
  const errors = {};
  const minutes = Number(timeLimit);
  if (!title.trim()) errors.title = 'กรุณากรอกชื่อชุดข้อสอบ';
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 600) errors.timeLimit = 'กรอกจำนวนเต็ม 1 ถึง 600 นาที';
  questions.forEach(({ key, question, points }) => {
    if (!question.trim()) errors[`question-${key}`] = 'กรุณากรอกคำถาม';
    if (!(Number(points) > 0 && Number(points) <= 1000)) errors[`points-${key}`] = 'คะแนนต้องมากกว่า 0 และไม่เกิน 1000';
  });
  return errors;
};

// Scrolling over a focused number input would silently change its value.
const blurOnWheel = (e) => e.currentTarget.blur();

const Field = ({ id, label, hint, error, as: Input = 'input', ...props }) => (
  <div className="form-group">
    <label htmlFor={id}>{label}</label>
    <Input
      id={id}
      className="input"
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
      {...props}
    />
    {hint && !error && <p id={`${id}-hint`} className="hint">{hint}</p>}
    {error && <p id={`${id}-error`} className="error-message">{error}</p>}
  </div>
);

const ExamForm = ({ activeExam, template, guard, onDirtyChange, onPublished, onCancel }) => {
  const [form, setForm] = useState(() => ({ title: '', description: '', timeLimit: '60', questions: [newQuestion()] }));
  const [attempt, setAttempt] = useState(0); // failed submits; errors show once this is above 0
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(null);
  const formRef = useRef(null);
  const focusId = useRef(null);
  const toast = useToast();
  const { questions } = form;
  const errors = attempt > 0 ? validate(form) : {};

  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  // Keeps keyboard users in place after a question is added, moved or removed.
  useEffect(() => {
    if (focusId.current) document.getElementById(focusId.current)?.focus();
    focusId.current = null;
  }, [questions]);

  useEffect(() => {
    formRef.current.querySelector('[aria-invalid="true"]')?.focus();
  }, [attempt]);

  const update = (fields) => {
    setForm((prev) => ({ ...prev, ...fields }));
    onDirtyChange(true);
  };

  const updateQuestion = (key, fields) =>
    update({ questions: questions.map((q) => (q.key === key ? { ...q, ...fields } : q)) });

  const addQuestion = () => {
    const added = newQuestion();
    setAttempt(0);
    focusId.current = `question-${added.key}`;
    update({ questions: [...questions, added] });
  };

  const moveQuestion = (index, step) => {
    const target = index + step;
    const moved = [...questions];
    [moved[index], moved[target]] = [moved[target], moved[index]];
    const atEdge = target === 0 || target === questions.length - 1;
    focusId.current = `${atEdge ? 'question' : step < 0 ? 'up' : 'down'}-${questions[index].key}`;
    update({ questions: moved });
  };

  const removeQuestion = (key) => {
    const index = questions.findIndex((q) => q.key === key);
    const rest = questions.filter((q) => q.key !== key);
    focusId.current = `question-${rest[Math.min(index, rest.length - 1)].key}`;
    update({ questions: rest });
  };

  const applyTemplate = () => {
    setForm({
      title: String(template.title || ''),
      description: String(template.description || ''),
      timeLimit: String(template.timeLimit),
      questions: template.questions.length
        ? template.questions.map((q) => newQuestion(String(q.question || ''), getPoints(q)))
        : [newQuestion()]
    });
    setAttempt(0);
    onDirtyChange(false);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (Object.keys(validate(form)).length > 0) setAttempt((n) => n + 1);
    else setConfirming(true);
  };

  const publish = async () => {
    try {
      const examId = await ExamService.publishExam(
        {
          title: form.title.trim(),
          description: form.description.trim(),
          timeLimit: Number(form.timeLimit),
          questions: questions.map(({ question, points }) => ({ question: question.trim(), points: Number(points) }))
        }
      );
      onPublished(examId);
    } catch (error) {
      console.error('Publishing failed:', error);
      setConfirming(false);
      toast('เผยแพร่ไม่สำเร็จ ข้อมูลในฟอร์มยังอยู่ กรุณาลองใหม่', 'error');
    }
  };

  const total = roundPoints(questions.reduce((sum, { points }) => sum + (Number(points) || 0), 0));

  return (
    <form ref={formRef} className="panel exam-form" onSubmit={handleSubmit} noValidate aria-labelledby="exam-form-title">
      <div className="exam-form-heading">
        <h2 id="exam-form-title">สร้างชุดข้อสอบใหม่</h2>
        {template && (
          <button type="button" className="btn btn-secondary btn-small" onClick={() => guard(applyTemplate)}>
            ใช้ชุดเดิมเป็นต้นแบบ
          </button>
        )}
      </div>
      <Field
        id="exam-title-input"
        label="ชื่อชุดข้อสอบ"
        value={form.title}
        onChange={(e) => update({ title: e.target.value })}
        error={errors.title}
      />
      <Field
        id="exam-description"
        label="คำชี้แจง (ไม่บังคับ)"
        as="textarea"
        rows="3"
        value={form.description}
        onChange={(e) => update({ description: e.target.value })}
      />
      <div className="exam-form-number">
        <Field
          id="exam-minutes"
          label="เวลาสอบ (นาที)"
          type="number"
          min="1"
          max="600"
          step="1"
          value={form.timeLimit}
          onChange={(e) => update({ timeLimit: e.target.value })}
          onWheel={blurOnWheel}
          error={errors.timeLimit}
        />
      </div>

      <h3>คำถาม</h3>
      <ol className="exam-form-questions">
        {questions.map(({ key, question, points }, index) => (
          <li key={key} className="exam-form-question">
            <div className="exam-form-question-heading">
              <strong>ข้อ {index + 1}</strong>
              <div className="exam-form-question-actions">
                <button
                  type="button"
                  id={`up-${key}`}
                  className="btn btn-quiet btn-small"
                  aria-label={`เลื่อนข้อ ${index + 1} ขึ้น`}
                  disabled={index === 0}
                  onClick={() => moveQuestion(index, -1)}
                >
                  เลื่อนขึ้น
                </button>
                <button
                  type="button"
                  id={`down-${key}`}
                  className="btn btn-quiet btn-small"
                  aria-label={`เลื่อนข้อ ${index + 1} ลง`}
                  disabled={index === questions.length - 1}
                  onClick={() => moveQuestion(index, 1)}
                >
                  เลื่อนลง
                </button>
                <button
                  type="button"
                  className="btn btn-quiet btn-small danger"
                  aria-label={`ลบข้อ ${index + 1}`}
                  disabled={questions.length === 1}
                  onClick={() => (question.trim() ? setRemoving({ key, number: index + 1 }) : removeQuestion(key))}
                >
                  ลบ
                </button>
              </div>
            </div>
            <Field
              id={`question-${key}`}
              label="คำถาม"
              as="textarea"
              rows="3"
              value={question}
              onChange={(e) => updateQuestion(key, { question: e.target.value })}
              error={errors[`question-${key}`]}
            />
            <div className="exam-form-number">
              <Field
                id={`points-${key}`}
                label="คะแนนเต็ม"
                type="number"
                min="0"
                max="1000"
                step="any"
                value={points}
                onChange={(e) => updateQuestion(key, { points: e.target.value })}
                onWheel={blurOnWheel}
                error={errors[`points-${key}`]}
              />
            </div>
          </li>
        ))}
      </ol>
      <button type="button" className="btn btn-secondary" onClick={addQuestion}>เพิ่มคำถาม</button>

      <div className="exam-form-footer">
        <p className="num">{questions.length} ข้อ คะแนนเต็ม {total}</p>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>ยกเลิก</button>
        <button type="submit" className="btn btn-primary">เผยแพร่ชุดข้อสอบ</button>
      </div>

      {removing && (
        <ConfirmDialog
          title={`ลบข้อ ${removing.number}?`}
          confirmLabel="ลบคำถาม"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={() => {
            setRemoving(null);
            removeQuestion(removing.key);
          }}
        >
          <p>ข้อความคำถามที่พิมพ์ไว้จะหายไป</p>
        </ConfirmDialog>
      )}
      {confirming && (
        <ConfirmDialog
          title="เผยแพร่ชุดข้อสอบนี้?"
          confirmLabel="เผยแพร่"
          onClose={() => setConfirming(false)}
          onConfirm={publish}
        >
          <p>{questions.length} ข้อ {Number(form.timeLimit)} นาที คะแนนเต็ม {total} หลังเผยแพร่แล้วแก้ไขไม่ได้</p>
          {activeExam && (
            <div className="notice notice-warning admin-confirm-notice">
              <p>ชุด "{activeExam.title}" ที่เปิดใช้อยู่จะถูกปิด</p>
              <ul>
                <li>รหัสที่ยังไม่เริ่มสอบจะใช้ไม่ได้</li>
                <li>ผู้ที่กำลังสอบอยู่ทำต่อจนเสร็จได้</li>
                <li>คำตอบและคะแนนเดิมยังเปิดดูได้</li>
              </ul>
            </div>
          )}
        </ConfirmDialog>
      )}
    </form>
  );
};

export default ExamForm;
