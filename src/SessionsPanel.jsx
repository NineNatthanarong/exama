import React, { useState } from 'react';
import { ExamService, MAX_CODES_PER_BATCH } from './examService';
import {
  MAX_VIOLATIONS,
  STATUS_LABELS,
  countAnswered,
  downloadCsv,
  formatCode,
  formatDateTime,
  formatDuration,
  getDeadline,
  getStatus
} from './session';
import {
  COPY_FAILED,
  candidateName,
  copyText,
  csvName,
  displayCode,
  flagSummary,
  getViolations,
  matchesSearch,
  parseNames,
  useNow
} from './adminView';
import { ConfirmDialog, Dialog, useToast } from './ui';

const isRunning = (status) => status === 'in_progress' || status === 'expired';

const IssueCodesDialog = ({ exam, onClose }) => {
  const [mode, setMode] = useState('names');
  const [names, setNames] = useState('');
  const [amount, setAmount] = useState('10');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [created, setCreated] = useState(null);

  const parsed = parseNames(names);
  const count = mode === 'names' ? parsed.length : Number(amount);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!Number.isInteger(count) || count < 1 || count > MAX_CODES_PER_BATCH) {
      setMessage(`ออกรหัสได้ครั้งละ 1 ถึง ${MAX_CODES_PER_BATCH} รหัส`);
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      setCreated(await ExamService.createExamSessions(exam, mode === 'names' ? parsed : Array(count).fill('')));
    } catch (error) {
      console.error('Creating codes failed:', error);
      setMessage(error.code === 'exam-closed'
        ? 'ชุดข้อสอบนี้ถูกปิดแล้ว กรุณาโหลดหน้าใหม่'
        : 'ออกรหัสไม่สำเร็จ กรุณาลองใหม่');
    }
    setBusy(false);
  };

  if (created) {
    const copyAll = async () => {
      const text = created.map(({ code, studentName }) => [studentName, formatCode(code)].filter(Boolean).join('\t')).join('\n');
      setMessage((await copyText(text)) ? 'คัดลอกแล้ว' : COPY_FAILED);
    };
    return (
      <Dialog title={`ออกรหัสแล้ว ${created.length} รหัส`} onClose={onClose}>
        <p>แจกรหัสให้ผู้เข้าสอบคนละหนึ่งรหัส เปิดดูภายหลังได้ในตารางผู้เข้าสอบ</p>
        <ul className="issued-codes">
          {created.map(({ code, studentName }) => (
            <li key={code}>
              <span>{studentName || <span className="muted">ไม่ระบุชื่อ</span>}</span>
              <span className="code">{formatCode(code)}</span>
            </li>
          ))}
        </ul>
        <p className="small" role="status">{message}</p>
        <div className="dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={copyAll}>คัดลอกทั้งหมด</button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() =>
              downloadCsv(csvName(exam, 'รหัสสอบที่ออกใหม่'), [
                ['ชื่อ', 'รหัสสอบ'],
                ...created.map(({ code, studentName }) => [studentName, formatCode(code)])
              ])
            }
          >
            ดาวน์โหลด CSV
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>เสร็จสิ้น</button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="ออกรหัสสอบ" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <fieldset className="issue-mode">
          <legend className="small muted">วิธีออกรหัส</legend>
          <label>
            <input type="radio" name="issue-mode" checked={mode === 'names'} onChange={() => setMode('names')} />
            ตามรายชื่อ
          </label>
          <label>
            <input type="radio" name="issue-mode" checked={mode === 'amount'} onChange={() => setMode('amount')} />
            ไม่ระบุชื่อ
          </label>
        </fieldset>
        {mode === 'names' ? (
          <div className="form-group">
            <label htmlFor="issue-names">รายชื่อ บรรทัดละหนึ่งคน</label>
            <textarea
              id="issue-names"
              className="input"
              rows="8"
              value={names}
              onChange={(e) => setNames(e.target.value)}
              aria-describedby="issue-hint"
            />
            <p id="issue-hint" className="hint num">{parsed.length} คน สูงสุดครั้งละ {MAX_CODES_PER_BATCH} คน</p>
          </div>
        ) : (
          <div className="form-group">
            <label htmlFor="issue-amount">จำนวนรหัส</label>
            <input
              id="issue-amount"
              className="input"
              type="number"
              min="1"
              max={MAX_CODES_PER_BATCH}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              aria-describedby="issue-hint"
            />
            <p id="issue-hint" className="hint">สูงสุดครั้งละ {MAX_CODES_PER_BATCH} รหัส</p>
          </div>
        )}
        <div role="alert">{message && <p className="error-message">{message}</p>}</div>
        <div className="dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>ยกเลิก</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'กำลังออกรหัส…' : 'ออกรหัส'}</button>
        </div>
      </form>
    </Dialog>
  );
};

const ManageDialog = ({ session, now, onExtend, onAsk, onClose }) => {
  const [busy, setBusy] = useState(false);
  const status = getStatus(session, now);
  const extend = async (minutes) => {
    setBusy(true);
    await onExtend(minutes);
  };
  return (
    <Dialog title={candidateName(session)} onClose={onClose}>
      <p>
        <span className="code">{displayCode(session)}</span>{' '}
        <span className={`badge badge-${status}`}>{STATUS_LABELS[status]}</span>
      </p>
      {isRunning(status) && (
        <>
          {getViolations(session) >= MAX_VIOLATIONS && (
            <p className="notice notice-danger manage-note">
              ทำผิดกติกาครบ {MAX_VIOLATIONS} ครั้ง คำตอบถูกล็อก ผู้เข้าสอบแก้คำตอบต่อไม่ได้แม้เพิ่มเวลา
            </p>
          )}
          <div className="manage-group" role="group" aria-labelledby="manage-time">
            <h3 id="manage-time">เพิ่มเวลา</h3>
            <p className="muted small num">
              {status === 'expired'
                ? 'หมดเวลาแล้ว เวลาที่เพิ่มจะเริ่มนับจากตอนนี้'
                : `เหลือ ${formatDuration(getDeadline(session) - now)}`}
            </p>
            <div className="manage-buttons">
              {[5, 10, 15].map((minutes) => (
                <button key={minutes} type="button" className="btn btn-secondary" disabled={busy} onClick={() => extend(minutes)}>
                  {minutes} นาที
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      <div className="manage-group manage-buttons">
        {status === 'in_progress' && session.studentUid && (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onAsk('release')}>ย้ายเครื่องสอบ</button>
        )}
        {isRunning(status) && (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onAsk('close')}>ปิดการสอบทันที</button>
        )}
        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => onAsk('delete')}>ลบผู้เข้าสอบ</button>
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>ปิดหน้าต่าง</button>
      </div>
    </Dialog>
  );
};

const CONFIRMATIONS = {
  release: {
    title: 'ย้ายเครื่องสอบ?',
    confirmLabel: 'ปลดเครื่องเดิม',
    body: 'ผู้เข้าสอบใช้รหัสเดิมทำต่อที่เครื่องอื่นได้ คำตอบและเวลาที่เหลือยังเท่าเดิม และเวลายังเดินต่อระหว่างย้ายเครื่อง',
    allowed: (status) => status === 'in_progress',
    run: ExamService.releaseDevice,
    success: 'ปลดเครื่องเดิมแล้ว ให้ผู้เข้าสอบกรอกรหัสที่เครื่องใหม่'
  },
  close: {
    title: 'ปิดการสอบทันที?',
    confirmLabel: 'ปิดการสอบ',
    danger: true,
    body: 'ระบบจะส่งคำตอบล่าสุดที่บันทึกไว้ ผู้เข้าสอบทำต่อไม่ได้อีก',
    allowed: isRunning,
    run: ExamService.forceSubmit,
    success: 'ปิดการสอบแล้ว'
  },
  delete: {
    title: 'ลบผู้เข้าสอบ?',
    confirmLabel: 'ลบถาวร',
    danger: true,
    body: 'คำตอบและคะแนนของคนนี้จะถูกลบถาวร กู้คืนไม่ได้ และรหัสนี้จะใช้ไม่ได้อีก',
    allowed: () => true,
    run: (session) => ExamService.deleteExamSessions([session.id]),
    success: 'ลบผู้เข้าสอบแล้ว'
  }
};

const SessionsPanel = ({ exam, sessions }) => {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [managing, setManaging] = useState(null); // { id, confirm }
  const now = useNow();
  const toast = useToast();

  const counts = { all: sessions.length };
  sessions.forEach((session) => {
    const status = getStatus(session, now);
    counts[status] = (counts[status] || 0) + 1;
  });
  const visible = sessions.filter(
    (session) => (filter === 'all' || getStatus(session, now) === filter) && matchesSearch(session, search)
  );
  const managed = managing && sessions.find((session) => session.id === managing.id);
  const confirmation = managing?.confirm && CONFIRMATIONS[managing.confirm];

  const copyCode = async (session) => {
    if (await copyText(displayCode(session))) toast(`คัดลอกรหัสของ ${candidateName(session)} แล้ว`);
    else toast(COPY_FAILED, 'error');
  };

  // The candidate may submit while a dialog is open, so the status is checked again here.
  const run = async (action, allowed, success) => {
    try {
      if (!allowed(getStatus(managed))) {
        toast('สถานะของผู้เข้าสอบเปลี่ยนไปแล้ว กรุณาตรวจสอบอีกครั้ง', 'error');
      } else {
        await action();
        toast(success);
      }
    } catch (error) {
      console.error('Session action failed:', error);
      toast('ทำรายการไม่สำเร็จ กรุณาลองใหม่', 'error');
    }
    setManaging(null);
  };

  const extend = (minutes) => {
    // extraMinutes extends the original deadline, so an expired session first needs the overdue time.
    const overdue = Math.max(0, Math.ceil((Date.now() - getDeadline(managed)) / 60000));
    return run(() => ExamService.extendTime(managed, minutes + overdue), isRunning, `เพิ่มเวลา ${minutes} นาทีแล้ว`);
  };

  const downloadCodes = () =>
    downloadCsv(csvName(exam, 'รหัสสอบ'), [
      ['ชื่อ', 'รหัสสอบ', 'สถานะ'],
      ...sessions.map((session) => [candidateName(session), displayCode(session), STATUS_LABELS[getStatus(session, now)]])
    ]);

  const filterButton = (status, label) => (
    <button
      key={status}
      type="button"
      className="filter-button num"
      aria-pressed={filter === status}
      onClick={() => setFilter(status)}
    >
      {label} {counts[status] || 0}
    </button>
  );

  return (
    <section className="panel" aria-label="ผู้เข้าสอบ">
      <div className="list-toolbar">
        <div className="list-search">
          <label htmlFor="session-search" className="small">ค้นหาชื่อหรือรหัส</label>
          <input
            id="session-search"
            className="input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {sessions.length > 0 && (
          <button type="button" className="btn btn-secondary" onClick={downloadCodes}>ดาวน์โหลดรายการรหัส</button>
        )}
        {exam.isActive && (
          <button type="button" className="btn btn-primary" onClick={() => setIssuing(true)}>ออกรหัสสอบ</button>
        )}
      </div>

      <div className="filter-row" role="group" aria-label="กรองตามสถานะ">
        {filterButton('all', 'ทั้งหมด')}
        {Object.entries(STATUS_LABELS)
          .filter(([status]) => status !== 'legacy' || counts.legacy || filter === 'legacy')
          .map(([status, label]) => filterButton(status, label))}
      </div>

      {!exam.isActive && counts.ready > 0 && (
        <p className="notice notice-warning list-note">ชุดนี้ปิดแล้ว รหัสที่ยังไม่เริ่ม {counts.ready} รหัสใช้เข้าสอบไม่ได้</p>
      )}

      {sessions.length === 0 ? (
        <p className="list-empty muted">
          {exam.isActive ? 'ยังไม่ได้ออกรหัสสอบ กด "ออกรหัสสอบ" เพื่อเริ่ม' : 'ชุดนี้ไม่มีผู้เข้าสอบ'}
        </p>
      ) : visible.length === 0 ? (
        <p className="list-empty muted">ไม่พบผู้เข้าสอบที่ตรงกับเงื่อนไข</p>
      ) : (
        <table className="list-table">
          <thead>
            <tr>
              <th scope="col">ชื่อ</th>
              <th scope="col">รหัส</th>
              <th scope="col">สถานะ</th>
              <th scope="col">เวลาที่เหลือ</th>
              <th scope="col">ตอบแล้ว</th>
              <th scope="col">ผิดกติกา</th>
              <th scope="col">ใช้งานล่าสุด</th>
              <th scope="col"><span className="sr-only">จัดการ</span></th>
            </tr>
          </thead>
          <tbody>
            {visible.map((session) => {
              const status = getStatus(session, now);
              const violations = getViolations(session);
              const extra = Number(session.extraMinutes) || 0;
              return (
                <tr key={session.id}>
                  <td className="cell-name" data-label="ชื่อ">{candidateName(session)}</td>
                  <td data-label="รหัส">
                    <span className="code">{displayCode(session)}</span>{' '}
                    <button
                      type="button"
                      className="btn btn-quiet btn-small"
                      aria-label={`คัดลอกรหัสของ ${candidateName(session)}`}
                      onClick={() => copyCode(session)}
                    >
                      คัดลอก
                    </button>
                  </td>
                  <td data-label="สถานะ">
                    <span className={`badge badge-${status}`}>{STATUS_LABELS[status]}</span>
                    {status === 'in_progress' && !session.studentUid && <div className="small muted">รอเข้าจากเครื่องใหม่</div>}
                  </td>
                  <td className="num" data-label="เวลาที่เหลือ">
                    {status === 'in_progress' ? formatDuration(getDeadline(session) - now) : '-'}
                    {extra > 0 && <div className="small muted">เพิ่มแล้ว {extra} นาที</div>}
                  </td>
                  <td className="num" data-label="ตอบแล้ว">{countAnswered(session)}/{exam.questions.length}</td>
                  <td className="num" data-label="ผิดกติกา">
                    {violations > 0 ? (
                      <span className="badge badge-danger">
                        {Number(session.violationCount) >= MAX_VIOLATIONS ? `${violations} ครั้ง ล็อกแล้ว` : `${violations} ครั้ง`}
                      </span>
                    ) : 'ไม่มี'}
                    <div className="small muted">{flagSummary(session)}</div>
                  </td>
                  <td className="small" data-label="ใช้งานล่าสุด">{status === 'ready' ? '-' : formatDateTime(session.lastUpdated)}</td>
                  <td className="cell-action">
                    <button
                      type="button"
                      className="btn btn-secondary btn-small"
                      aria-label={`จัดการ ${candidateName(session)} ${displayCode(session)}`}
                      onClick={() => setManaging({ id: session.id })}
                    >
                      จัดการ
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {issuing && <IssueCodesDialog exam={exam} onClose={() => setIssuing(false)} />}
      {managed && !confirmation && (
        <ManageDialog
          session={managed}
          now={now}
          onExtend={extend}
          onAsk={(confirm) => setManaging({ id: managed.id, confirm })}
          onClose={() => setManaging(null)}
        />
      )}
      {managed && confirmation && (
        <ConfirmDialog
          title={confirmation.title}
          confirmLabel={confirmation.confirmLabel}
          danger={confirmation.danger}
          onClose={() => setManaging(null)}
          onConfirm={() => run(() => confirmation.run(managed), confirmation.allowed, confirmation.success)}
        >
          <p><strong>{candidateName(managed)}</strong> <span className="code">{displayCode(managed)}</span></p>
          <p>{confirmation.body}</p>
        </ConfirmDialog>
      )}
    </section>
  );
};

export default SessionsPanel;
