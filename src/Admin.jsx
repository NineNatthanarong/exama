import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ExamService } from './examService';
import { formatDateTime, getPoints } from './session';
import { compareSessions, roundPoints } from './adminView';
import { ConfirmDialog, Loading, useToast } from './ui';
import ExamForm from './ExamForm';
import SessionsPanel from './SessionsPanel';
import GradingPanel from './GradingPanel';
import './Admin.css';

// A Firestore listener dies on its first error, so retry has to subscribe again. The last data
// stays on screen: dropping it would unmount the grader and lose typed scores.
const useWatch = (watch, examId) => {
  const [state, setState] = useState({ data: null, error: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setState((prev) => ({ ...prev, error: false }));
    return watch(
      examId,
      (data) => setState({ data, error: false }),
      (error) => {
        console.error('Live update failed:', error);
        setState((prev) => ({ ...prev, error: true }));
      }
    );
  }, [watch, examId, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, retry };
};

const LoadError = ({ children, onRetry }) => (
  <div className="notice notice-danger admin-load-error" role="alert">
    <p>{children}</p>
    <button type="button" className="btn btn-secondary btn-small" onClick={onRetry}>ลองใหม่</button>
  </div>
);

const Workspace = ({ exam, guard, onDirtyChange }) => {
  const [tab, setTab] = useState('sessions');
  const sessions = useWatch(ExamService.watchSessions, exam.id);
  const scores = useWatch(ExamService.watchScores, exam.id);
  const sorted = useMemo(() => sessions.data && [...sessions.data].sort(compareSessions), [sessions.data]);

  const tabButton = (name, label) => (
    <button
      type="button"
      className="admin-tab"
      aria-current={tab === name ? 'page' : undefined}
      onClick={() => tab !== name && guard(() => setTab(name))}
    >
      {label}
    </button>
  );

  const needsScores = tab === 'grading';
  let content = null;
  if (!sorted || (needsScores && !scores.data)) {
    if (!sessions.error && !(needsScores && scores.error)) content = <Loading />;
  } else if (tab === 'sessions') {
    content = <SessionsPanel exam={exam} sessions={sorted} />;
  } else {
    content = (
      <GradingPanel exam={exam} sessions={sorted} scores={scores.data} guard={guard} onDirtyChange={onDirtyChange} />
    );
  }

  return (
    <>
      <section className="panel admin-exam" aria-labelledby="exam-title">
        <div className="admin-exam-title">
          <h2 id="exam-title">{exam.title}</h2>
          <span className={`badge ${exam.isActive ? 'badge-in_progress' : ''}`}>
            {exam.isActive ? 'เปิดใช้อยู่' : 'ปิดแล้ว'}
          </span>
        </div>
        {exam.description && <p className="admin-exam-description">{exam.description}</p>}
        <p className="muted num">
          {exam.questions.length} ข้อ · {exam.timeLimit} นาที · คะแนนเต็ม{' '}
          {roundPoints(exam.questions.reduce((sum, question) => sum + getPoints(question), 0))} · สร้างเมื่อ{' '}
          {formatDateTime(exam.createdAt)}
        </p>
      </section>
      <nav className="admin-tabs" aria-label="ส่วนของชุดข้อสอบ">
        {tabButton('sessions', 'ผู้เข้าสอบ')}
        {tabButton('grading', 'ตรวจให้คะแนน')}
      </nav>
      {sessions.error && <LoadError onRetry={sessions.retry}>รับข้อมูลผู้เข้าสอบไม่ได้ ข้อมูลที่แสดงอาจไม่ล่าสุด</LoadError>}
      {needsScores && scores.error && <LoadError onRetry={scores.retry}>รับข้อมูลคะแนนไม่ได้ ข้อมูลที่แสดงอาจไม่ล่าสุด</LoadError>}
      {content}
    </>
  );
};

const Admin = ({ user, onSignOut }) => {
  const [exams, setExams] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [creating, setCreating] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [pendingLeave, setPendingLeave] = useState(null); // { action } waiting for the user to confirm
  const toast = useToast();

  const loadExams = useCallback(async () => {
    setLoadError(false);
    setExams(null);
    try {
      const list = await ExamService.getAllExams();
      setExams(list.map((exam) => ({ ...exam, questions: Array.isArray(exam.questions) ? exam.questions : [] })));
    } catch (error) {
      console.error('Loading exams failed:', error);
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    loadExams();
  }, [loadExams]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // Everything that would throw away typed text or scores goes through here.
  const guard = (action) => (dirty ? setPendingLeave({ action }) : action());

  const activeExam = exams?.find((exam) => exam.isActive);
  const selected = exams?.find((exam) => exam.id === selectedId) || activeExam || exams?.[0];

  const handlePublished = (examId) => {
    setCreating(false);
    setSelectedId(examId);
    toast('เผยแพร่ชุดข้อสอบแล้ว ออกรหัสสอบได้เลย');
    loadExams();
  };

  let content;
  if (loadError) {
    content = <LoadError onRetry={loadExams}>โหลดชุดข้อสอบไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต</LoadError>;
  } else if (!exams) {
    content = <Loading label="กำลังโหลดชุดข้อสอบ…" />;
  } else if (creating) {
    content = (
      <ExamForm
        activeExam={activeExam}
        template={selected}
        guard={guard}
        onDirtyChange={setDirty}
        onPublished={handlePublished}
        onCancel={() => guard(() => setCreating(false))}
      />
    );
  } else if (!selected) {
    content = (
      <section className="panel admin-empty">
        <h2>ยังไม่มีชุดข้อสอบ</h2>
        <p className="muted">สร้างชุดแรก แล้วจึงออกรหัสให้ผู้เข้าสอบ</p>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>สร้างชุดข้อสอบใหม่</button>
      </section>
    );
  } else {
    content = (
      <>
        <div className="admin-toolbar">
          <div className="admin-select">
            <label htmlFor="exam-select">ชุดข้อสอบ</label>
            <select
              id="exam-select"
              className="input"
              value={selected.id}
              onChange={(e) => {
                const { value } = e.target;
                guard(() => setSelectedId(value));
              }}
            >
              {exams.map((exam) => (
                <option key={exam.id} value={exam.id}>
                  {exam.title} ({exam.isActive ? 'เปิดใช้อยู่' : `ปิดแล้ว, ${formatDateTime(exam.createdAt)}`})
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="btn btn-secondary" onClick={() => guard(() => setCreating(true))}>
            สร้างชุดข้อสอบใหม่
          </button>
        </div>
        <Workspace key={selected.id} exam={selected} guard={guard} onDirtyChange={setDirty} />
      </>
    );
  }

  return (
    <>
      <header className="admin-header">
        <div className="admin-header-inner">
          <h1>ระบบสอบออนไลน์</h1>
          <span className="admin-email small">{user.email}</span>
          <button type="button" className="btn btn-secondary btn-small" onClick={() => guard(onSignOut)}>ออกจากระบบ</button>
        </div>
      </header>
      <main className="admin-main">{content}</main>
      {pendingLeave && (
        <ConfirmDialog
          title="ทิ้งข้อมูลที่ยังไม่บันทึก?"
          confirmLabel="ทิ้งข้อมูล"
          danger
          onClose={() => setPendingLeave(null)}
          onConfirm={() => {
            setPendingLeave(null);
            pendingLeave.action();
          }}
        >
          <p>สิ่งที่พิมพ์ไว้ในหน้านี้ยังไม่ถูกบันทึกและจะหายไป</p>
        </ConfirmDialog>
      )}
    </>
  );
};

export default Admin;
