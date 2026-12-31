// Pure session logic shared by the candidate and admin screens.

export const MAX_VIOLATIONS = 3; // also enforced in firestore.rules
export const DEFAULT_POINTS = 10;

export const EMPTY_FLAGS = {
  tabSwitches: 0,
  copyAttempts: 0,
  pasteAttempts: 0,
  focusLost: 0,
  suspiciousKeystrokes: 0,
  devTools: 0
};

export const FLAG_LABELS = {
  tabSwitches: 'สลับแท็บ',
  focusLost: 'ออกจากหน้าต่างสอบ',
  copyAttempts: 'พยายามคัดลอก',
  pasteAttempts: 'พยายามวางข้อความ',
  devTools: 'พยายามเปิดเครื่องมือนักพัฒนา',
  suspiciousKeystrokes: 'จังหวะการพิมพ์ผิดปกติ'
};

export const STATUS_LABELS = {
  ready: 'ยังไม่เริ่ม',
  in_progress: 'กำลังสอบ',
  expired: 'หมดเวลา ยังไม่ส่ง',
  submitted: 'ส่งแล้ว',
  legacy: 'รหัสรุ่นเก่า'
};

// No 0/O, 1/I/L or U: codes get read aloud and copied by hand.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 12;

export const generateCode = () => {
  let code = '';
  while (code.length < CODE_LENGTH) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    // Reject the tail so every character is equally likely.
    if (byte < 256 - (256 % ALPHABET.length)) code += ALPHABET[byte % ALPHABET.length];
  }
  return code;
};

export const normalizeCode = (input) => input.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, CODE_LENGTH);
export const formatCode = (code) => (code.match(/.{1,4}/g) || []).join('-');
export const isValidCode = (code) => code.length === CODE_LENGTH;

const toMillis = (timestamp) => timestamp?.toMillis?.() ?? null;

export const getDeadline = (session) => {
  const start = toMillis(session.startTime);
  if (start === null) return null;
  return start + (Number(session.timeLimit) + Number(session.extraMinutes || 0)) * 60000;
};

export const getStatus = (session, now = Date.now()) => {
  if (session.isCompleted) return 'submitted';
  // Sessions made before this version have a random document id, so their code cannot be opened.
  if (session.id !== session.sessionId) return 'legacy';
  if (!session.startTime) return 'ready';
  return now > getDeadline(session) ? 'expired' : 'in_progress';
};

export const formatDuration = (ms) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const pad = (n) => String(n).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  const rest = `${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
  return hours > 0 ? `${hours}:${rest}` : rest;
};

export const formatDateTime = (timestamp) =>
  timestamp?.toDate?.().toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) ?? '-';

// Candidates write these documents, so the shape is untrusted.
export const getAnswer = (session, index) => {
  const answer = session.responses?.[index]?.answer;
  return typeof answer === 'string' ? answer : '';
};

export const countAnswered = (session) =>
  Object.keys(session.responses || {}).filter((index) => getAnswer(session, index).trim()).length;

export const getPoints = (question) => Number(question.points) || DEFAULT_POINTS;

export const toCsv = (rows) => {
  const cell = (value) => {
    let text = String(value ?? '');
    // Excel runs cells that start with these as formulas; answers are untrusted input.
    if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  // The BOM makes Excel read Thai as UTF-8.
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n');
};

export const downloadCsv = (filename, rows) => {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};
