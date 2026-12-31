// Helpers for the admin screens. Session fields can be missing (older data) or hostile.
import { useEffect, useState } from 'react';
import { FLAG_LABELS, countAnswered, formatCode, getStatus } from './session';

const SUBMIT_REASONS = {
  manual: 'ผู้เข้าสอบกดส่งเอง',
  timeout: 'หมดเวลา',
  violations: 'ทำผิดกติกาครบกำหนด',
  admin: 'ผู้ดูแลปิดการสอบ'
};

export const submitReasonLabel = (session) => SUBMIT_REASONS[String(session.submitReason)] || 'ไม่มีข้อมูล';

export const candidateName = (session) => String(session.studentName || '').trim() || 'ไม่ระบุชื่อ';

export const displayCode = (session) =>
  session.id === session.sessionId ? formatCode(session.id) : String(session.sessionId || session.id);

export const listFlags = (session) =>
  Object.entries(FLAG_LABELS)
    .map(([type, label]) => ({ type, label, count: Number(session.antiCheatFlags?.[type]) || 0 }))
    .filter(({ count }) => count > 0);

// Older sessions have no violationCount; typing rhythm never counts as a violation.
export const getViolations = (session) =>
  Number(session.violationCount) ||
  listFlags(session).reduce((sum, { type, count }) => (type === 'suspiciousKeystrokes' ? sum : sum + count), 0);

export const flagSummary = (session) => listFlags(session).map(({ label, count }) => `${label} ${count}`).join(', ');

export const isGradable = (session, now) => {
  const status = getStatus(session, now);
  return status === 'submitted' || status === 'expired' || (status === 'legacy' && countAnswered(session) > 0);
};

// Older sessions stored the time the code was issued as startTime.
export const getStartTime = (session) =>
  session.id === session.sessionId ? session.startTime : session.firstAccessTime;

// True when an answer changed after grading, e.g. the candidate was given more time.
export const isStale = (session, score) =>
  Boolean(score?.gradedAt) && Object.values(session.responses || {}).some(
    (response) => response?.timestamp?.toMillis?.() > score.gradedAt.toMillis()
  );

export const compareSessions = (a, b) =>
  !a.studentName - !b.studentName ||
  String(a.studentName || '').localeCompare(String(b.studentName || ''), 'th') ||
  a.id.localeCompare(b.id);

export const parseNames = (text) => text.split(/\r?\n/).map((name) => name.trim()).filter(Boolean);

export const matchesSearch = (session, search) => {
  const text = search.trim().toLowerCase();
  if (!text) return true;
  const code = text.replace(/[\s-]/g, '');
  return (
    candidateName(session).toLowerCase().includes(text) ||
    (code !== '' && displayCode(session).toLowerCase().replace(/-/g, '').includes(code))
  );
};

// '' means not scored yet, which must never turn into 0.
export const getPointError = (value, max) => {
  const text = String(value).trim();
  if (!text) return 'ยังไม่ได้ให้คะแนน';
  const points = Number(text);
  if (!(points >= 0 && points <= max)) return `คะแนนต้องอยู่ระหว่าง 0 ถึง ${max}`;
  // The full mark is always allowed, even when the question is worth 2.25.
  return (points * 2) % 1 === 0 || points === max ? '' : 'ให้คะแนนได้ครั้งละ 0.5';
};

export const roundPoints = (value) => Math.round(value * 100) / 100;

export const csvName = (exam, suffix) => `${String(exam.title || 'exam').replace(/[\\/:*?"<>|]/g, '_')} - ${suffix}.csv`;

// The clipboard is missing on plain HTTP and can be refused elsewhere.
export const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};
export const COPY_FAILED = 'คัดลอกไม่สำเร็จ กรุณาเลือกข้อความแล้วคัดลอกเอง';

export const useNow = () => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
};
