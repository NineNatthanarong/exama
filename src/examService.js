import { auth, db, studentAuth, studentDb } from './firebase';
import { signInAnonymously } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocsFromServer,
  increment,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import { EMPTY_FLAGS, generateCode } from './session';

export const COLLECTIONS = {
  EXAMS: 'exams',
  EXAM_SESSIONS: 'exam_sessions',
  SCORES: 'scores'
};

export const MAX_CODES_PER_BATCH = 100;

const withId = (snapshot) => ({ id: snapshot.id, ...snapshot.data() });
const sessionRef = (code) => doc(db, COLLECTIONS.EXAM_SESSIONS, code);
const paperRef = (code) => doc(db, COLLECTIONS.EXAM_SESSIONS, code, 'private', 'paper');

// Admin side. Every call is authorised by the allowlist in firestore.rules.
export class ExamService {
  static async getAllExams() {
    const snapshot = await getDocsFromServer(query(collection(db, COLLECTIONS.EXAMS), orderBy('createdAt', 'desc')));
    return snapshot.docs.map(withId);
  }

  // Publishes a new exam and retires every active one in a single write. Asks the server which
  // are active, because another admin may have published since this page loaded.
  static async publishExam({ title, description, timeLimit, questions }) {
    const active = await getDocsFromServer(
      query(collection(db, COLLECTIONS.EXAMS), where('isActive', '==', true))
    );
    const batch = writeBatch(db);
    active.forEach((exam) => batch.update(exam.ref, { isActive: false, updatedAt: serverTimestamp() }));
    const examRef = doc(collection(db, COLLECTIONS.EXAMS));
    batch.set(examRef, {
      title,
      description,
      timeLimit: Number(timeLimit),
      questions,
      isActive: true,
      createdAt: serverTimestamp(),
      createdBy: auth.currentUser.uid
    });
    await batch.commit();
    return examRef.id;
  }

  // names: one entry per candidate, '' when unnamed. Returns [{ code, studentName }].
  static async createExamSessions(exam, names) {
    if (names.length > MAX_CODES_PER_BATCH) {
      throw new Error(`At most ${MAX_CODES_PER_BATCH} codes per batch`);
    }
    const current = await getDocFromServer(doc(db, COLLECTIONS.EXAMS, exam.id));
    if (!current.data()?.isActive) throw Object.assign(new Error('Exam is closed'), { code: 'exam-closed' });
    const batch = writeBatch(db);
    const created = names.map((studentName) => ({ code: generateCode(), studentName }));
    created.forEach(({ code, studentName }) => {
      batch.set(sessionRef(code), {
        examId: exam.id,
        sessionId: code,
        examTitle: exam.title,
        examDescription: exam.description,
        questionCount: exam.questions.length,
        timeLimit: Number(exam.timeLimit),
        extraMinutes: 0,
        studentName,
        studentUid: null,
        startTime: null,
        completedAt: null,
        submitReason: null,
        isCompleted: false,
        responses: {},
        antiCheatFlags: EMPTY_FLAGS,
        violationCount: 0,
        createdAt: serverTimestamp(),
        lastUpdated: serverTimestamp()
      });
      // Kept apart so a candidate cannot read the questions before the clock starts.
      batch.set(paperRef(code), { questions: exam.questions });
    });
    await batch.commit();
    return created;
  }

  static watchSessions(examId, onData, onError) {
    return onSnapshot(
      query(collection(db, COLLECTIONS.EXAM_SESSIONS), where('examId', '==', examId)),
      (snapshot) => onData(snapshot.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }))),
      onError
    );
  }

  static extendTime(session, minutes) {
    return updateDoc(sessionRef(session.id), { extraMinutes: increment(minutes) });
  }

  // Lets the candidate continue on another device; answers and start time are kept.
  static releaseDevice(session) {
    return updateDoc(sessionRef(session.id), { studentUid: null });
  }

  static forceSubmit(session) {
    return updateDoc(sessionRef(session.id), {
      isCompleted: true,
      completedAt: serverTimestamp(),
      submitReason: 'admin'
    });
  }

  static async deleteExamSessions(ids) {
    // Three deletes per session; 100 sessions stay under the 500-write batch limit.
    for (let i = 0; i < ids.length; i += 100) {
      const batch = writeBatch(db);
      ids.slice(i, i + 100).forEach((id) => {
        batch.delete(paperRef(id));
        batch.delete(doc(db, COLLECTIONS.SCORES, id));
        batch.delete(sessionRef(id));
      });
      await batch.commit();
    }
  }

  static watchScores(examId, onData, onError) {
    return onSnapshot(
      query(collection(db, COLLECTIONS.SCORES), where('examId', '==', examId)),
      (snapshot) => onData(Object.fromEntries(snapshot.docs.map((d) => [d.id, d.data()]))),
      onError
    );
  }

  // points: { [questionIndex]: number }. seenRevision: the score the grader started from.
  // A transaction fails offline instead of queueing, and refuses to overwrite another grader
  // (code 'score-conflict'). Returns the new revision.
  static async saveScore(session, points, feedback, seenRevision) {
    const ref = doc(db, COLLECTIONS.SCORES, session.id);
    const revision = generateCode();
    await runTransaction(db, async (transaction) => {
      const current = await transaction.get(ref);
      if ((current.data()?.revision ?? null) !== seenRevision) {
        throw Object.assign(new Error('Score changed'), { code: 'score-conflict' });
      }
      transaction.set(ref, {
        examId: session.examId,
        points,
        total: Object.values(points).reduce((sum, value) => sum + value, 0),
        feedback,
        revision,
        gradedBy: auth.currentUser.email,
        gradedAt: serverTimestamp()
      });
    });
    return revision;
  }
}

const studentSessionRef = (code) => doc(studentDb, COLLECTIONS.EXAM_SESSIONS, code);

// Candidate side. Runs as an anonymous user that owns one session.
export class CandidateService {
  static async signIn() {
    await studentAuth.authStateReady();
    if (!studentAuth.currentUser) await signInAnonymously(studentAuth);
    return studentAuth.currentUser.uid;
  }

  // Returns null for an unknown code. Throws permission-denied when another device owns it.
  static async getSession(code) {
    await this.signIn();
    const snapshot = await getDocFromServer(studentSessionRef(code));
    return snapshot.exists() ? withId(snapshot) : null;
  }

  // Writes to the session and measures the server clock from the reply. Stays pending offline;
  // permission-denied means the exam can no longer be continued.
  static async sync(code, update = {}) {
    const ref = studentSessionRef(code);
    await updateDoc(ref, { ...update, lastUpdated: serverTimestamp() });
    const localNow = Date.now();
    const session = withId(await getDocFromServer(ref));
    return { session, clockOffset: session.lastUpdated.toMillis() - localNow };
  }

  // Claims the code (or resumes it) and returns the session, questions and server clock offset.
  static async start(session) {
    const uid = await this.signIn();
    const update = {};
    if (session.studentUid !== uid) {
      update.studentUid = uid;
      if (!session.startTime) update.startTime = serverTimestamp();
    }
    const started = await this.sync(session.id, update);
    const paper = await getDoc(doc(studentDb, COLLECTIONS.EXAM_SESSIONS, session.id, 'private', 'paper'));
    return { ...started, questions: paper.data().questions };
  }

  static watchSession(code, onData, onError) {
    return onSnapshot(studentSessionRef(code), (snapshot) => {
      if (snapshot.exists()) onData(withId(snapshot));
    }, onError);
  }

  static #answerFields(answers) {
    const fields = {};
    Object.entries(answers).forEach(([index, { answer, keystrokeData }]) => {
      fields[`responses.${index}`] = { answer, keystrokeData: keystrokeData ?? null, timestamp: serverTimestamp() };
    });
    return fields;
  }

  // answers: { [questionIndex]: { answer, keystrokeData } }
  static saveAnswers(code, answers) {
    return updateDoc(studentSessionRef(code), {
      ...this.#answerFields(answers),
      lastUpdated: serverTimestamp()
    });
  }

  // countsAsViolation is false for signals only the grader should weigh.
  static recordFlag(code, type, countsAsViolation) {
    return updateDoc(studentSessionRef(code), {
      [`antiCheatFlags.${type}`]: increment(1),
      ...(countsAsViolation && { violationCount: increment(1) }),
      lastUpdated: serverTimestamp()
    });
  }

  // Unsaved answers travel with the submission, so the last edit cannot be lost.
  // Returns false when the answers arrived too late and only the submission was stored.
  static async submit(code, unsavedAnswers, submitReason) {
    const closing = {
      isCompleted: true,
      completedAt: serverTimestamp(),
      submitReason,
      lastUpdated: serverTimestamp()
    };
    try {
      await updateDoc(studentSessionRef(code), { ...this.#answerFields(unsavedAnswers), ...closing });
      return true;
    } catch (error) {
      if (error.code !== 'permission-denied' || Object.keys(unsavedAnswers).length === 0) throw error;
      await updateDoc(studentSessionRef(code), closing);
      return false;
    }
  }
}
