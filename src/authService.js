import { auth, db } from './firebase';
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';

export class AuthService {
  static async signIn(email, password) {
    const { user } = await signInWithEmailAndPassword(auth, email, password);
    return user;
  }

  static signOut() {
    return signOut(auth);
  }

  static getCurrentUser() {
    return auth.currentUser;
  }

  static onAuthStateChanged(callback) {
    return onAuthStateChanged(auth, callback);
  }

  // UI hint only: firestore.rules enforces the same allowlist on every request.
  static async isAdmin(user) {
    return (await getDoc(doc(db, 'admins', user.uid))).exists();
  }
}

export const getAuthErrorMessage = (errorCode) => {
  switch (errorCode) {
    // One message for all three, so the form does not reveal which emails exist.
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
    case 'auth/invalid-email':
      return 'รูปแบบอีเมลไม่ถูกต้อง';
    case 'auth/user-disabled':
      return 'บัญชีนี้ถูกปิดใช้งาน';
    case 'auth/too-many-requests':
      return 'พยายามเข้าสู่ระบบหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่';
    case 'auth/network-request-failed':
      return 'เชื่อมต่อเครือข่ายไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ต';
    case 'auth/operation-not-allowed':
      return 'ยังไม่ได้เปิดใช้การเข้าสู่ระบบด้วยอีเมลใน Firebase Console';
    default:
      return 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่';
  }
};
