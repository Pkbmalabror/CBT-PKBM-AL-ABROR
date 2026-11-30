import { useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { ExamRoom } from './components/ExamRoom';
import { LoginView } from './components/LoginView';
import { ProctorDashboard } from './components/ProctorDashboard';
import { StudentDashboard } from './components/StudentDashboard';
import type { User } from './types';

export default function App() {
  // Session token and authenticated user are kept exclusively in React memory
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [activeExamId, setActiveExamId] = useState<number | null>(null);
  const [proctorMonitorMode, setProctorMonitorMode] = useState(false);

  function handleLoginSuccess(newToken: string, loggedUser: User) {
    setToken(newToken);
    setUser(loggedUser);
    setActiveExamId(null);
    setProctorMonitorMode(false);
  }

  function handleLogout() {
    setToken(null);
    setUser(null);
    setActiveExamId(null);
    setProctorMonitorMode(false);
  }

  if (!token || !user) {
    return <LoginView onSuccess={handleLoginSuccess} />;
  }

  if (user.role === 'pengawas') {
    return <ProctorDashboard token={token} user={user} onLogout={handleLogout} />;
  }

  if ((user.role === 'admin' || user.role === 'guru') && proctorMonitorMode) {
    return (
      <ProctorDashboard
        token={token}
        user={user}
        onLogout={handleLogout}
        onBackToAdmin={() => setProctorMonitorMode(false)}
      />
    );
  }

  if (user.role === 'admin' || user.role === 'guru') {
    return (
      <AdminDashboard
        token={token}
        user={user}
        onLogout={handleLogout}
        onOpenProctorMonitor={() => setProctorMonitorMode(true)}
      />
    );
  }

  if (activeExamId !== null) {
    return (
      <ExamRoom
        token={token}
        user={user}
        examId={activeExamId}
        onExit={() => setActiveExamId(null)}
      />
    );
  }

  return (
    <StudentDashboard
      token={token}
      user={user}
      onLogout={handleLogout}
      onEnterExam={(examId) => setActiveExamId(examId)}
    />
  );
}
