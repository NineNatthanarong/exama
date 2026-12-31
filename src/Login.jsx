import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthService, getAuthErrorMessage } from './authService';
import './Login.css';

// ProtectedAdmin listens to the auth state, so a successful sign-in replaces this page.
const Login = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await AuthService.signIn(email.trim(), password);
    } catch (err) {
      console.error('Sign in failed:', err.code);
      setError(getAuthErrorMessage(err.code));
      setLoading(false);
    }
  };

  return (
    <main className="login-page">
      <section className="panel login-panel">
        <h1>เข้าสู่ระบบผู้ดูแล</h1>
        <p className="muted">สำหรับผู้จัดสอบและผู้ตรวจข้อสอบ</p>
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="email">อีเมล</label>
            <input
              id="email"
              className="input"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-describedby={error ? 'login-error' : undefined}
              required
            />
          </div>
          <div className="form-group">
            <label htmlFor="password">รหัสผ่าน</label>
            <input
              id="password"
              className="input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby={error ? 'login-error' : undefined}
              required
            />
          </div>
          <div role="alert">{error && <p id="login-error" className="error-message">{error}</p>}</div>
          <button type="submit" className="btn btn-primary login-submit" disabled={loading}>
            {loading ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}
          </button>
        </form>
        <p className="login-back"><Link to="/">กลับไปหน้าเข้าสอบ</Link></p>
      </section>
    </main>
  );
};

export default Login;
