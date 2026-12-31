import React, { useEffect, useState } from 'react';
import { AuthService } from './authService';
import Login from './Login';
import Admin from './Admin';
import { Loading, useToast } from './ui';
import { COPY_FAILED, copyText } from './adminView';

const ProtectedAdmin = () => {
  const [{ status, user }, setState] = useState({ status: 'checking' });
  const [attempt, setAttempt] = useState(0);
  const toast = useToast();

  useEffect(() => {
    let latest = 0;
    const unsubscribe = AuthService.onAuthStateChanged(async (nextUser) => {
      const check = ++latest;
      if (!nextUser) {
        setState({ status: 'signedOut' });
        return;
      }
      setState({ status: 'checking', user: nextUser });
      let result;
      try {
        result = (await AuthService.isAdmin(nextUser)) ? 'admin' : 'denied';
      } catch (error) {
        console.error('Admin check failed:', error);
        result = 'error';
      }
      if (check === latest) setState({ status: result, user: nextUser });
    });
    return () => {
      latest = -1;
      unsubscribe();
    };
  }, [attempt]);

  const retry = () => {
    setState({ status: 'checking' });
    setAttempt((n) => n + 1);
  };

  const signOut = async () => {
    try {
      await AuthService.signOut();
    } catch (error) {
      console.error('Sign out failed:', error);
      toast('ออกจากระบบไม่สำเร็จ กรุณาลองใหม่', 'error');
    }
  };

  const copyUid = async () => {
    if (await copyText(user.uid)) toast('คัดลอก UID แล้ว');
    else toast(COPY_FAILED, 'error');
  };

  if (status === 'checking') return <Loading label="กำลังตรวจสอบสิทธิ์…" />;
  if (status === 'signedOut') return <Login />;
  if (status === 'admin') return <Admin key={user.uid} user={user} onSignOut={signOut} />;

  return (
    <main className="login-page">
      <section className="panel login-panel" role="alert">
        {status === 'denied' ? (
          <>
            <h1>บัญชีนี้ไม่มีสิทธิ์ผู้ดูแล</h1>
            <p>
              เข้าสู่ระบบด้วย {user.email} แล้ว แต่บัญชีนี้ยังไม่อยู่ในรายชื่อผู้ดูแล ส่ง UID ด้านล่างให้เจ้าของระบบเพื่อขอสิทธิ์
            </p>
            <p className="login-uid">
              <span className="muted small">UID</span>
              <span className="code">{user.uid}</span>
            </p>
            <div className="login-actions">
              <button type="button" className="btn btn-primary" onClick={copyUid}>คัดลอก UID</button>
              <button type="button" className="btn btn-secondary" onClick={retry}>ตรวจสอบอีกครั้ง</button>
              <button type="button" className="btn btn-quiet" onClick={signOut}>ออกจากระบบ</button>
            </div>
          </>
        ) : (
          <>
            <h1>ตรวจสอบสิทธิ์ไม่สำเร็จ</h1>
            <p>ติดต่อฐานข้อมูลไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่</p>
            <div className="login-actions">
              <button type="button" className="btn btn-primary" onClick={retry}>ลองใหม่</button>
              <button type="button" className="btn btn-quiet" onClick={signOut}>ออกจากระบบ</button>
            </div>
          </>
        )}
      </section>
    </main>
  );
};

export default ProtectedAdmin;
