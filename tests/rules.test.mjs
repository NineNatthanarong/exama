// Attack tests for firestore.rules. Needs a Firestore emulator:
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --test tests/rules.test.mjs
// Each denied write differs from an accepted one in one way, so it cannot fail for another reason.
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  Timestamp, collection, collectionGroup, deleteDoc, deleteField, doc, getDoc, getDocs, increment,
  orderBy, query, serverTimestamp, setDoc, setLogLevel, updateDoc, where, writeBatch
} from 'firebase/firestore';

setLogLevel('silent'); // denied requests are expected here

const CODE = 'ABCD2345EFGH';
const EXAM = 'exam1';
const FLAGS = {
  tabSwitches: 0, copyAttempts: 0, pasteAttempts: 0, focusLost: 0, suspiciousKeystrokes: 0, devTools: 0
};
const QUESTIONS = [{ text: 'Q1', points: 10 }, { text: 'Q2', points: 10 }, { text: 'Q3', points: 10 }];

let env;
let clockOffset; // rules use the emulator's clock, which can drift from ours inside Docker
let admin, student, other, member, guest;

const secondsAgo = (seconds) => Timestamp.fromMillis(Date.now() + clockOffset - seconds * 1000);
const seed = (write) => env.withSecurityRulesDisabled((context) => write(context.firestore()));
const sessionRef = (db, code = CODE) => doc(db, 'exam_sessions', code);
const paperRef = (db, code = CODE) => doc(db, 'exam_sessions', code, 'private', 'paper');
const readSession = async () => {
  let data;
  await seed(async (db) => { data = (await getDoc(sessionRef(db))).data(); });
  return data;
};

// Same shape as ExamService.createExamSessions.
const newSession = (overrides = {}) => ({
  examId: EXAM,
  sessionId: CODE,
  examTitle: 'Exam',
  examDescription: '',
  questionCount: 3,
  timeLimit: 60,
  extraMinutes: 0,
  studentName: 'Somchai',
  studentUid: null,
  startTime: null,
  completedAt: null,
  submitReason: null,
  isCompleted: false,
  responses: {},
  antiCheatFlags: FLAGS,
  violationCount: 0,
  createdAt: serverTimestamp(),
  lastUpdated: serverTimestamp(),
  ...overrides
});
const seedSession = (overrides) => seed((db) => setDoc(sessionRef(db), newSession(overrides)));
const running = (overrides) => seedSession({ studentUid: 'student', startTime: secondsAgo(600), ...overrides });
const LIMIT = 60 * 60;

// Same write shapes as CandidateService.
const claim = (uid, overrides) => ({
  lastUpdated: serverTimestamp(), studentUid: uid, startTime: serverTimestamp(), ...overrides
});
const response = (answer) => ({ answer, keystrokeData: null, timestamp: serverTimestamp() });
const save = (index = 0, overrides) => ({
  [`responses.${index}`]: response('answer'), lastUpdated: serverTimestamp(), ...overrides
});
const flag = (type, overrides) => ({
  [`antiCheatFlags.${type}`]: increment(1),
  violationCount: increment(1),
  lastUpdated: serverTimestamp(),
  ...overrides
});
const closing = (submitReason = 'manual', overrides) => ({
  isCompleted: true, completedAt: serverTimestamp(), submitReason, lastUpdated: serverTimestamp(), ...overrides
});

const allow = (change, db = student) => assertSucceeds(updateDoc(sessionRef(db), change));
const deny = (change, db = student) => assertFails(updateDoc(sessionRef(db), change));

before(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
  env = await initializeTestEnvironment({
    projectId: 'demo-exama-test',
    firestore: { host, port: Number(port), rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') }
  });
  const anonymous = { firebase: { sign_in_provider: 'anonymous' } };
  const password = { email: 'user@example.com', firebase: { sign_in_provider: 'password' } };
  admin = env.authenticatedContext('admin', password).firestore();
  member = env.authenticatedContext('member', password).firestore(); // signed up, not on the allowlist
  student = env.authenticatedContext('student', anonymous).firestore();
  other = env.authenticatedContext('other', anonymous).firestore();
  guest = env.unauthenticatedContext().firestore();
  await seed(async (db) => {
    const ref = doc(db, 'clock', 'now');
    await setDoc(ref, { at: serverTimestamp() });
    clockOffset = (await getDoc(ref)).data().at.toMillis() - Date.now();
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await seed(async (db) => {
    await setDoc(doc(db, 'admins', 'admin'), {});
    await setDoc(doc(db, 'exams', EXAM), {
      title: 'Exam', description: '', timeLimit: 60, questions: QUESTIONS, isActive: true, createdAt: serverTimestamp()
    });
    await setDoc(doc(db, 'scores', CODE), { examId: EXAM, points: { 0: 5 }, total: 5 });
    await setDoc(sessionRef(db), newSession());
    await setDoc(paperRef(db), { questions: QUESTIONS });
  });
});

after(() => env?.cleanup());

describe('outsiders', () => {
  // A candidate's own session is covered below; these paths are closed to all of them.
  for (const [name, client] of [
    ['unauthenticated', () => guest], ['password user', () => member], ['anonymous user', () => student]
  ]) {
    test(`${name} cannot touch admin data`, async () => {
      const db = client();
      const byExam = where('examId', '==', EXAM);
      await assertFails(getDoc(doc(db, 'admins', 'admin')));
      await assertFails(getDocs(collection(db, 'admins')));
      await assertFails(getDoc(doc(db, 'exams', EXAM)));
      await assertFails(getDocs(collection(db, 'exams')));
      await assertFails(setDoc(doc(db, 'exams', 'new'), { isActive: true }));
      await assertFails(updateDoc(doc(db, 'exams', EXAM), { isActive: false }));
      await assertFails(deleteDoc(doc(db, 'exams', EXAM)));
      await assertFails(getDoc(doc(db, 'scores', CODE)));
      await assertFails(getDocs(query(collection(db, 'scores'), byExam)));
      await assertFails(setDoc(doc(db, 'scores', 'new'), { total: 30 }));
      await assertFails(updateDoc(doc(db, 'scores', CODE), { total: 30 }));
      await assertFails(deleteDoc(doc(db, 'scores', CODE)));
      await assertFails(getDocs(collection(db, 'exam_sessions')));
      await assertFails(getDocs(query(collection(db, 'exam_sessions'), byExam)));
      await assertFails(getDocs(query(collection(db, 'exam_sessions'), where('studentUid', '==', null))));
      await assertFails(setDoc(sessionRef(db, 'NEW'), newSession({ sessionId: 'NEW' })));
      await assertFails(deleteDoc(sessionRef(db)));
      await assertFails(getDoc(paperRef(db)));
      await assertFails(setDoc(paperRef(db), { questions: [] }));
      await assertFails(updateDoc(paperRef(db), { questions: [] }));
      await assertFails(deleteDoc(paperRef(db)));
      await assertFails(getDocs(collectionGroup(db, 'private')));
      await assertFails(getDoc(doc(db, 'exam_sessions', CODE, 'private', 'other')));
      await assertFails(getDoc(doc(db, 'unknown', 'doc')));
      await assertFails(setDoc(doc(db, 'unknown', 'doc'), {}));
      await deny({ extraMinutes: increment(10) }, db);
      await deny({ isCompleted: true, completedAt: serverTimestamp(), submitReason: 'admin' }, db);
    });
  }

  test('unauthenticated cannot read or claim a session', async () => {
    await assertFails(getDoc(sessionRef(guest)));
    await assertFails(getDoc(sessionRef(guest, 'UNKNOWN')));
    await deny(claim('guest'), guest);
    await running();
    await assertFails(getDoc(sessionRef(guest)));
    await deny(save(), guest);
    await deny(closing(), guest);
  });

  test('nobody can write admins, not even an admin', async () => {
    for (const [db, uid] of [[guest, 'guest'], [member, 'member'], [student, 'student'], [admin, 'admin']]) {
      await assertFails(setDoc(doc(db, 'admins', uid), { role: 'admin' }));
      await assertFails(setDoc(doc(db, 'admins', 'new'), {}));
      await assertFails(deleteDoc(doc(db, 'admins', 'admin')));
    }
  });

  test('a user can get only their own admins document', async () => {
    assert.equal((await assertSucceeds(getDoc(doc(admin, 'admins', 'admin')))).exists(), true);
    assert.equal((await assertSucceeds(getDoc(doc(member, 'admins', 'member')))).exists(), false);
    await assertFails(getDoc(doc(member, 'admins', 'other')));
    await assertFails(getDocs(collection(admin, 'admins')));
  });

  test('removing the admins document revokes access', async () => {
    await assertSucceeds(getDoc(doc(admin, 'exams', EXAM)));
    await seed((db) => deleteDoc(doc(db, 'admins', 'admin')));
    await assertFails(getDoc(doc(admin, 'exams', EXAM)));
  });
});

describe('opening a code', () => {
  test('an unclaimed code is readable and an unknown one does not exist', async () => {
    assert.equal((await assertSucceeds(getDoc(sessionRef(student)))).exists(), true);
    assert.equal((await assertSucceeds(getDoc(sessionRef(student, 'UNKNOWN')))).exists(), false);
  });

  test('a claimed session is readable only by its owner', async () => {
    await running();
    await assertSucceeds(getDoc(sessionRef(student)));
    await assertFails(getDoc(sessionRef(other)));
    await running({ isCompleted: true });
    await assertSucceeds(getDoc(sessionRef(student)));
    await assertFails(getDoc(sessionRef(other)));
  });

  test('the paper is readable only by the owner while the exam runs', async () => {
    await assertFails(getDoc(paperRef(student)));
    await allow(claim('student'));
    const paper = await assertSucceeds(getDoc(paperRef(student)));
    assert.deepEqual(paper.data().questions, QUESTIONS);
    await assertFails(getDoc(paperRef(other)));
    await assertFails(getDocs(collection(student, 'exam_sessions', CODE, 'private')));
    await assertFails(setDoc(paperRef(student), { questions: [] }));
    await allow(closing());
    await assertFails(getDoc(paperRef(student)));
  });

  test('a session without a start time does not expose the paper', async () => {
    await running({ startTime: null });
    await assertFails(getDoc(paperRef(student)));
  });
});

describe('claiming', () => {
  test('uses the caller uid and server time', async () => {
    await deny(claim('other'));
    await deny(claim(null));
    await deny(claim('student', { startTime: secondsAgo(3600) }));
    await deny(claim('student', { startTime: secondsAgo(-3600) }));
    await deny(claim('student', { startTime: null }));
    await deny(claim('student', { startTime: deleteField() }));
    await deny({ studentUid: 'student', lastUpdated: serverTimestamp() });
    await deny(claim('student', { lastUpdated: secondsAgo(60) }));
    await allow(claim('student'));
    const session = await readSession();
    assert.equal(session.studentUid, 'student');
    assert.ok(session.startTime.isEqual(session.lastUpdated));
  });

  test('cannot change any other field', async () => {
    const extras = {
      timeLimit: 600, extraMinutes: 60, questionCount: 99, examId: 'x', studentName: 'Other', violationCount: 1,
      'responses.0': response('early'), 'antiCheatFlags.devTools': 1, isCompleted: true, unknown: 1
    };
    for (const [field, value] of Object.entries(extras)) await deny(claim('student', { [field]: value }));
    await allow(claim('student'));
  });

  test('needs an active exam', async () => {
    await seed((db) => updateDoc(doc(db, 'exams', EXAM), { isActive: false }));
    await deny(claim('student'));
    await seed((db) => deleteDoc(doc(db, 'exams', EXAM)));
    await deny(claim('student'));
  });

  test('cannot take a claimed or completed session', async () => {
    await allow(claim('student'));
    await deny(claim('other'), other);
    await deny({ studentUid: 'other', lastUpdated: serverTimestamp() }, other);
    await deny({ studentUid: null, lastUpdated: serverTimestamp() });
    await deny({ studentUid: 'other', lastUpdated: serverTimestamp() });
    await seedSession({ isCompleted: true });
    await deny(claim('student'));
  });

  test('after a device release the clock keeps running, even in an inactive exam', async () => {
    await running({ responses: { 0: { answer: 'kept' } } });
    await seed((db) => updateDoc(doc(db, 'exams', EXAM), { isActive: false }));
    await assertSucceeds(updateDoc(sessionRef(admin), { studentUid: null }));
    await deny(save());
    await assertFails(getDoc(paperRef(student)));
    const { startTime } = await readSession();
    await deny(claim('other'), other); // sends a new startTime
    await deny(claim('other', { startTime: null }), other);
    await allow({ studentUid: 'other', lastUpdated: serverTimestamp() }, other);
    const session = await readSession();
    assert.ok(session.startTime.isEqual(startTime));
    assert.equal(session.responses[0].answer, 'kept');
    await assertSucceeds(getDoc(paperRef(other)));
    await deny(save());
  });
});

describe('answering', () => {
  beforeEach(() => running());

  test('the owner can resume, save answers and record flags', async () => {
    await allow({ lastUpdated: serverTimestamp() });
    await allow(save(0));
    await allow(save(0));
    await allow(save(1, { 'responses.2': response('third') }));
    for (const type of Object.keys(FLAGS)) {
      await allow({ [`antiCheatFlags.${type}`]: increment(1), lastUpdated: serverTimestamp() });
    }
    await allow(flag('tabSwitches'));
    const session = await readSession();
    assert.deepEqual(Object.keys(session.responses), ['0', '1', '2']);
    assert.equal(session.antiCheatFlags.tabSwitches, 2);
    assert.equal(session.violationCount, 1);
  });

  test('another user cannot write', async () => {
    await deny(save(), other);
    await deny(flag('tabSwitches'), other);
    await deny(closing(), other);
    await deny(save(), member);
  });

  test('lastUpdated must be the server time', async () => {
    await deny({ 'responses.0': response('answer') });
    await deny(save(0, { lastUpdated: secondsAgo(60) }));
  });

  test('answers cannot be removed, exceed the paper or change type', async () => {
    await allow(save(0));
    await deny({ 'responses.0': deleteField(), lastUpdated: serverTimestamp() });
    await deny({ responses: {}, lastUpdated: serverTimestamp() });
    await deny({ responses: { 1: response('swap') }, lastUpdated: serverTimestamp() });
    await deny({ responses: deleteField(), lastUpdated: serverTimestamp() });
    await deny({ responses: 'text', lastUpdated: serverTimestamp() });
    await allow(save(1, { 'responses.2': response('third') }));
    await deny(save(3));
  });

  test('flags and violations only go up and keep their shape', async () => {
    const flags = Object.fromEntries(Object.keys(FLAGS).map((type) => [type, 2]));
    await running({ antiCheatFlags: flags, violationCount: 2 });
    for (const type of Object.keys(FLAGS)) {
      const field = `antiCheatFlags.${type}`;
      const change = (value) => ({ [field]: value, lastUpdated: serverTimestamp() });
      await deny(change(increment(-1)));
      await deny(change(0));
      await deny(change(deleteField()));
      await deny(change('9'));
      await deny(change(increment(0.5)));
      await allow(change(increment(1)));
    }
    await deny({ antiCheatFlags: {}, lastUpdated: serverTimestamp() });
    await deny({ 'antiCheatFlags.unknown': 1, lastUpdated: serverTimestamp() });
    for (const value of [increment(-1), 0, '9', 2.5, deleteField()]) {
      await deny({ violationCount: value, lastUpdated: serverTimestamp() });
      await deny(closing('manual', { violationCount: value }));
    }
    await deny(closing('manual', { 'antiCheatFlags.devTools': 0 }));
  });

  test('protected fields cannot change while saving or submitting', async () => {
    const attacks = {
      studentName: 'Other', timeLimit: 600, extraMinutes: 60, examId: 'x', sessionId: 'x', questionCount: 99,
      studentUid: 'other', startTime: serverTimestamp(), createdAt: serverTimestamp(), examTitle: 'x', score: 100
    };
    for (const [field, value] of Object.entries(attacks)) {
      await deny(save(0, { [field]: value }));
      await deny(closing('manual', { [field]: value }));
    }
    await deny(save(0, { submitReason: 'manual' }));
    await deny(save(0, { completedAt: serverTimestamp() }));
  });

  test('three violations lock answers but not the submission', async () => {
    await running({ violationCount: 2 });
    await allow(save());
    await allow(flag('focusLost')); // the third violation itself is recorded
    await deny(save());
    await deny(flag('focusLost'));
    await allow({ ...save(1), ...closing('violations') });
    assert.equal((await readSession()).responses[1].answer, 'answer');
  });
});

describe('deadline', () => {
  test('saves stop 60 seconds after the time limit', async () => {
    await running({ startTime: secondsAgo(LIMIT + 30) });
    await allow(save());
    await allow(flag('tabSwitches'));
    await running({ startTime: secondsAgo(LIMIT + 90) });
    await deny(save());
    await deny(flag('tabSwitches'));
  });

  test('extra minutes move the deadline', async () => {
    await running({ startTime: secondsAgo(LIMIT + 90) });
    await deny(save());
    await assertSucceeds(updateDoc(sessionRef(admin), { extraMinutes: increment(10) }));
    await allow(save());
    await running({ startTime: secondsAgo(LIMIT + 600 + 90), extraMinutes: 10 });
    await deny(save());
  });

  test('a late submission keeps the stored answers', async () => {
    await running({ startTime: secondsAgo(LIMIT + 30) });
    await allow({ ...save(), ...closing('timeout') });

    const stored = { 0: { answer: 'stored' } };
    await running({ startTime: secondsAgo(LIMIT + 90), responses: stored });
    await deny({ ...save(0), ...closing('timeout') });
    await deny({ ...save(1), ...closing('timeout') });
    await allow(closing('timeout'));
    assert.deepEqual((await readSession()).responses, stored);
  });
});

describe('submitting', () => {
  beforeEach(() => running());

  test('works for every candidate reason and not as admin', async () => {
    for (const reason of ['admin', 'other', null]) await deny(closing(reason));
    for (const reason of ['manual', 'timeout', 'violations']) {
      await running();
      await allow({ ...save(), ...closing(reason) });
    }
  });

  test('needs complete, server-timed closing fields', async () => {
    await deny(closing('manual', { completedAt: secondsAgo(60) }));
    await deny(closing('manual', { lastUpdated: secondsAgo(60) }));
    await deny(closing('manual', { isCompleted: 'true' }));
    for (const field of Object.keys(closing())) {
      const { [field]: _, ...rest } = closing();
      await deny(rest);
    }
    await allow(save(0));
    await deny(closing('manual', { responses: {} }));
  });

  test('is final', async () => {
    await allow(closing());
    await deny(save());
    await deny(flag('tabSwitches'));
    await deny({ lastUpdated: serverTimestamp() });
    await deny({ isCompleted: false, lastUpdated: serverTimestamp() });
    await deny(closing());
    await assertFails(deleteDoc(sessionRef(student)));
  });
});

// The same operations as ExamService.
describe('admin', () => {
  test('publishes an exam and retires the previous one', async () => {
    const batch = writeBatch(admin);
    batch.update(doc(admin, 'exams', EXAM), { isActive: false, updatedAt: serverTimestamp() });
    batch.set(doc(collection(admin, 'exams')), {
      title: 'New', description: '', timeLimit: 30, questions: QUESTIONS, isActive: true,
      createdAt: serverTimestamp(), createdBy: 'admin'
    });
    await assertSucceeds(batch.commit());
    const exams = await assertSucceeds(getDocs(query(collection(admin, 'exams'), orderBy('createdAt', 'desc'))));
    assert.equal(exams.size, 2);
  });

  // The largest batches the app sends; rules limit the work done per request.
  test('creates and deletes 100 sessions in one batch', async () => {
    const codes = Array.from({ length: 100 }, (_, i) => `CODE${String(i).padStart(8, '0')}`);
    const create = writeBatch(admin);
    codes.forEach((code) => {
      create.set(sessionRef(admin, code), newSession({ sessionId: code }));
      create.set(paperRef(admin, code), { questions: QUESTIONS });
    });
    await assertSucceeds(create.commit());
    const sessions = query(collection(admin, 'exam_sessions'), where('examId', '==', EXAM));
    assert.equal((await assertSucceeds(getDocs(sessions))).size, 101);

    const remove = writeBatch(admin);
    codes.forEach((code) => {
      remove.delete(paperRef(admin, code));
      remove.delete(doc(admin, 'scores', code)); // does not exist
      remove.delete(sessionRef(admin, code));
    });
    await assertSucceeds(remove.commit());
    assert.equal((await getDocs(sessions)).size, 1);
  });

  test('manages a running session', async () => {
    await running();
    await assertSucceeds(getDoc(sessionRef(admin)));
    await assertSucceeds(getDoc(paperRef(admin)));
    await allow({ extraMinutes: increment(5) }, admin);
    await allow({ studentUid: null }, admin);
    await allow({ isCompleted: true, completedAt: serverTimestamp(), submitReason: 'admin' }, admin);
    await deny({ studentUid: 'other', lastUpdated: serverTimestamp() }, other);
  });

  test('saves and reads scores', async () => {
    await assertSucceeds(setDoc(doc(admin, 'scores', CODE), {
      examId: EXAM, points: { 0: 8 }, total: 8, feedback: '', gradedBy: 'user@example.com', gradedAt: serverTimestamp()
    }));
    const scores = await assertSucceeds(getDocs(query(collection(admin, 'scores'), where('examId', '==', EXAM))));
    assert.equal(scores.docs[0].data().total, 8);
  });
});
