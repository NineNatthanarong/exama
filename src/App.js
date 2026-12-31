import React, { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import './App.css'; // before the pages, so their styles can refine it
import Home from './Home';
import { Loading, ToastProvider } from './ui';

// Candidates never download the admin code.
const ProtectedAdmin = lazy(() => import('./ProtectedAdmin'));

const App = () => (
  <ToastProvider>
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/admin" element={<ProtectedAdmin />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Router>
  </ToastProvider>
);

export default App;
