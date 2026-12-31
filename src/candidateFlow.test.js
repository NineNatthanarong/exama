import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { MemoryRouter } from 'react-router-dom';
import Home from './Home';
import { CandidateService as S } from './examService';
jest.mock('./examService', () => ({ CandidateService: {} }));
global.IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
const C = 'ABCDEFGH2345';
const ts = (ms) => ({ toMillis: () => ms, toDate: () => new Date(ms) });
const denied = () => Object.assign(new Error('d'), { code: 'permission-denied' });
const defer = () => { const d = {}; d.p = new Promise((a, b) => { d.ok = a; d.no = b; }); return d; };
let server, emit, root, el;
const base = () => ({ id: C, sessionId: C, examTitle: 'T', questionCount: 2, timeLimit: 10, extraMinutes: 0, studentUid: 'me',
  startTime: ts(Date.now()), lastUpdated: ts(Date.now()), isCompleted: false, responses: {}, violationCount: 0, submitReason: null, completedAt: null });
const settle = (ms = 0) => act(async () => { jest.advanceTimersByTime(ms); for (let i = 0; i < 20; i++) await Promise.resolve(); });
const mount = async () => { el = document.body.appendChild(document.createElement('div')); root = createRoot(el);
  await act(async () => root.render(<StrictMode><MemoryRouter><Home /></MemoryRouter></StrictMode>)); await settle(); };
const type = (text) => act(async () => { const t = el.querySelector('textarea');
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, text); t.dispatchEvent(new Event('input', { bubbles: true })); });
const click = (label) => act(async () => { [...el.querySelectorAll('button')].filter((b) => b.textContent === label).pop().click(); });
beforeEach(() => {
  jest.useFakeTimers(); localStorage.clear(); localStorage.setItem('exama:active-code', C); server = base();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  S.getSession = jest.fn(async () => server);
  S.start = jest.fn(async (s) => ({ session: { ...server, studentUid: 'me' }, questions: [{ question: 'q1' }, { question: 'q2', points: 5 }], clockOffset: 0 }));
  S.watchSession = jest.fn((c, cb) => { emit = (x) => act(async () => cb({ ...server, ...x })); return () => {}; });
  S.saveAnswers = jest.fn(async () => {});
  S.sync = jest.fn(async () => ({ session: server, clockOffset: 0 }));
  S.recordFlag = jest.fn(async () => {});
  S.submit = jest.fn(async (c, a, r) => { Object.entries(a).forEach(([i, v]) => { server.responses[i] = v; }); server = { ...server, isCompleted: true, completedAt: ts(Date.now()), submitReason: r }; return true; });
});
afterEach(async () => { await act(async () => root.unmount()); el.remove(); jest.useRealTimers(); });

test('edits typed during a save survive and are saved next', async () => {
  await mount(); const d = defer(); S.saveAnswers.mockReturnValueOnce(d.p);
  await type('ab'); await settle(1500); expect(S.saveAnswers).toHaveBeenCalledTimes(1);
  await type('abc'); await settle(5000); expect(S.saveAnswers).toHaveBeenCalledTimes(1);
  d.ok(); await settle(); expect(el.textContent).toContain('กำลังบันทึก');
  await settle(1500); expect(S.saveAnswers.mock.calls[1][1][0].answer).toBe('abc'); expect(el.textContent).toContain('บันทึกแล้ว');
  await type(''); await settle(1500); expect(S.saveAnswers.mock.calls[2][1][0].answer).toBe('');
});
test('three violations submit once with unsaved text; held paste counts once', async () => {
  await mount(); await type('x');
  const fire = async (n) => { for (let i = 0; i < n; i++) await act(async () => document.dispatchEvent(new Event('paste', { cancelable: true }))); };
  await fire(5); expect(S.recordFlag).toHaveBeenCalledTimes(1); expect(el.textContent).toContain('ครั้งที่ 1 จาก 3');
  await settle(1100); await fire(1); await settle(1100); await fire(1); await settle(700000);
  expect(S.submit).toHaveBeenCalledTimes(1); expect(S.submit.mock.calls[0][2]).toBe('violations');
  expect(el.textContent).toContain('ส่งข้อสอบแล้ว'); expect(localStorage.length).toBe(0);
});
test('timeout submits once; offline submit does not repeat', async () => {
  await mount(); await type('x'); S.saveAnswers.mockReturnValue(defer().p); const d = defer(); S.submit.mockReturnValue(d.p);
  await settle(601000); await settle(5000); expect(S.submit).toHaveBeenCalledTimes(1);
  expect(S.submit.mock.calls[0][1][0].answer).toBe('x'); expect(S.submit.mock.calls[0][2]).toBe('timeout');
});
test('admin extends, pending snapshot ignored, force submit ends with late notice', async () => {
  await mount(); await emit({ extraMinutes: 5 }); await settle(601000); expect(S.submit).not.toHaveBeenCalled();
  await emit({ isCompleted: true, lastUpdated: null }); expect(el.querySelector('textarea')).toBeTruthy();
  await type('late'); server = { ...server, isCompleted: true, completedAt: ts(Date.now()), submitReason: 'admin' }; await emit({}); await settle();
  expect(el.textContent).toContain('ผู้คุมสอบเป็นผู้ปิด'); expect(el.textContent).toContain('จึงไม่ถูกบันทึก');
});
test('released device keeps the draft and returns home', async () => {
  await mount(); await type('keep'); await emit({ studentUid: null }); await settle();
  expect(el.textContent).toContain('ถูกปลดจากอุปกรณ์นี้'); expect(localStorage.getItem('exama:draft:' + C)).toContain('keep');
});
test('resume refused for an owned session closes it with the draft', async () => {
  S.start.mockRejectedValue(denied()); localStorage.setItem('exama:draft:' + C, JSON.stringify({ at: 1, answers: { 1: 'd', 9: 'bad' } }));
  await mount(); expect(S.submit).toHaveBeenCalledWith(C, { 1: { answer: 'd', keystrokeData: null } }, 'timeout'); expect(el.textContent).toContain('ส่งข้อสอบแล้ว');
});
test('failed manual submit can return and still saves', async () => {
  await mount(); await type('x'); S.submit.mockRejectedValueOnce(denied());
  await click('ส่งข้อสอบ'); await click('ส่งข้อสอบ'); await settle(); expect(el.textContent).toContain('ส่งข้อสอบไม่สำเร็จ');
  await click('กลับไปทำข้อสอบ'); await settle(1500); expect(S.saveAnswers).toHaveBeenCalled(); expect(el.querySelector('textarea').value).toBe('x');
});
test('denied save after admin closed the session shows the result', async () => {
  await mount(); await type('x'); S.saveAnswers.mockRejectedValue(denied()); server = { ...server, isCompleted: true, completedAt: ts(1) };
  await settle(1500); expect(el.textContent).toContain('ส่งข้อสอบแล้ว'); expect(S.submit).not.toHaveBeenCalled();
});
test('unclaimed inactive exam, and code input formatting', async () => {
  localStorage.clear(); server.studentUid = null; server.startTime = null; S.start.mockRejectedValue(denied()); await mount();
  const i = el.querySelector('input'); const set = (v, c) => act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.setSelectionRange(c, c); i.dispatchEvent(new Event('input', { bubbles: true })); });
  await set('abcd - efgh-2345', 16); expect(i.value).toBe('ABCD-EFGH-2345');
  await set('ABCDEFGH-2345', 4); expect(i.value).toBe('ABCD-EFGH-2345'); expect(i.selectionStart).toBe(4);
  await click('ตรวจสอบรหัส'); await settle(); await act(async () => el.querySelector('input[type=checkbox]').click());
  await click('เริ่มทำข้อสอบ'); await settle(); expect(el.textContent).toContain('ยังไม่เปิดหรือปิดรับแล้ว'); expect(S.submit).not.toHaveBeenCalled();
});
test('time added during an outage keeps the exam open instead of submitting', async () => {
  await mount(); await type('x'); S.saveAnswers.mockReturnValue(defer().p); const d = defer(); S.sync.mockReturnValueOnce(d.p);
  await settle(601000); expect(el.querySelector('textarea')).toBeNull();
  d.ok({ session: { ...server, extraMinutes: 15 }, clockOffset: 0 }); await settle(); await settle(2000);
  expect(S.submit).not.toHaveBeenCalled(); expect(el.querySelector('textarea').value).toBe('x');
});
test('a local clock that jumps ahead does not submit', async () => {
  await mount(); S.sync.mockImplementation(async () => ({ session: server, clockOffset: server.startTime.toMillis() - Date.now() }));
  jest.setSystemTime(Date.now() + 3600000); await settle(1000); await settle(2000);
  expect(S.sync).toHaveBeenCalledTimes(1); expect(S.submit).not.toHaveBeenCalled(); expect(el.querySelector('textarea')).toBeTruthy();
});
test('answers that arrive too late are shown until the candidate leaves', async () => {
  await mount(); await type('late text'); S.saveAnswers.mockReturnValue(defer().p); S.sync.mockRejectedValue(denied());
  S.submit.mockImplementation(async () => { server = { ...server, isCompleted: true, completedAt: ts(1), submitReason: 'timeout' }; return false; });
  await settle(601000); expect(el.textContent).toContain('late text'); expect(localStorage.length).toBe(2);
  await click('ใส่รหัสอื่น'); expect(localStorage.length).toBe(0);
});
