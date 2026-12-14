import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ConfigProvider, Spin } from 'antd';
import viVN from 'antd/locale/vi_VN';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppLayout } from './components/AppLayout';
import { defaultRouteForRole, LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { UsersPage } from './pages/UsersPage';
import { CatalogPage } from './pages/CatalogPage';
import { DoctorsPage } from './pages/DoctorsPage';
import { PatientsPage } from './pages/PatientsPage';
import { RequestsPage } from './pages/RequestsPage';
import { AppointmentsPage } from './pages/AppointmentsPage';
import { CheckinPage } from './pages/CheckinPage';
import { DoctorQueuePage } from './pages/DoctorQueuePage';
import { OverduePage } from './pages/OverduePage';
import { NotificationsPage } from './pages/NotificationsPage';
import { AuditLogPage } from './pages/AuditLogPage';
import { PatientPortalPage } from './pages/PatientPortalPage';

const Protected: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Spin size="large" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <AppLayout>{children}</AppLayout>;
};

const RootRedirect: React.FC = () => {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={defaultRouteForRole(user)} replace />;
};

export const App: React.FC = () => {
  return (
    <ConfigProvider
      locale={viVN}
      theme={{
        token: {
          colorPrimary: '#0b6e78',
          colorInfo: '#0ea5e9',
          borderRadius: 8,
          fontFamily: "'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        },
      }}
    >
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/" element={<RootRedirect />} />
            <Route path="/dashboard" element={<Protected><DashboardPage /></Protected>} />
            <Route path="/patient-portal" element={<Protected><PatientPortalPage /></Protected>} />
            <Route path="/checkin" element={<Protected><CheckinPage /></Protected>} />
            <Route path="/doctor-queue" element={<Protected><DoctorQueuePage /></Protected>} />
            <Route path="/requests" element={<Protected><RequestsPage /></Protected>} />
            <Route path="/appointments" element={<Protected><AppointmentsPage /></Protected>} />
            <Route path="/overdue" element={<Protected><OverduePage /></Protected>} />
            <Route path="/notifications" element={<Protected><NotificationsPage /></Protected>} />
            <Route path="/patients" element={<Protected><PatientsPage /></Protected>} />
            <Route path="/doctors" element={<Protected><DoctorsPage /></Protected>} />
            <Route path="/catalog" element={<Protected><CatalogPage /></Protected>} />
            <Route path="/users" element={<Protected><UsersPage /></Protected>} />
            <Route path="/audit-logs" element={<Protected><AuditLogPage /></Protected>} />
            <Route path="*" element={<RootRedirect />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ConfigProvider>
  );
};

export default App;
