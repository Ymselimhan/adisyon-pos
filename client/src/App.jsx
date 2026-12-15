import { Routes, Route, useLocation } from 'react-router-dom';
import { useState, useEffect, lazy, Suspense } from 'react';
import { LanguageProvider, useLanguage } from './contexts/LanguageContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { SocketProvider } from './contexts/SocketContext';
import ProtectedRoute from './components/ProtectedRoute';

const IS_DEMO = import.meta.env.VITE_DEMO_MODE === '1';
const Login = lazy(() => import('./pages/Login'));
const DemoRoleSelect = lazy(() => import('./demo/DemoRoleSelect'));
const DemoGuideWidget = lazy(() => import('./demo/DemoGuideWidget'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const CashierDashboard = lazy(() => import('./pages/CashierDashboard'));
const WaiterDashboard = lazy(() => import('./pages/WaiterDashboard'));
const KitchenDashboard = lazy(() => import('./pages/KitchenDashboard'));
const CourierDashboard = lazy(() => import('./pages/CourierDashboard'));
const CreditPage = lazy(() => import('./pages/CreditPage'));
const QRMenu = lazy(() => import('./pages/QRMenu'));
const GoogleMenu = lazy(() => import('./pages/GoogleMenu'));
const LicensePage = lazy(() => import('./pages/LicensePage'));

import { useSocket } from './contexts/SocketContext';
import { useSettings } from './contexts/SettingsContext';

function AppContent() {
  const { language } = useLanguage();
  const { socket } = useSocket();
  const { refreshSettings, offlineLicenseWarning } = useSettings();
  const location = useLocation();

  useEffect(() => {
    if (socket) {
      const handleUpdate = () => {
        if (refreshSettings) refreshSettings();
      };
      socket.on('tablesUpdate', handleUpdate);
      return () => socket.off('tablesUpdate', handleUpdate);
    }
  }, [socket, refreshSettings]);

  return (
    <div style={{ width: '100%', minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {offlineLicenseWarning && (
        <div style={{ background: '#e74c3c', color: 'white', padding: '10px', textAlign: 'center', fontWeight: 'bold', zIndex: 9999, position: 'relative', boxShadow: '0 4px 6px rgba(0,0,0,0.1)' }}>
          ⚠️ Sistemin lisans doğrulama sunucusuyla bağlantısı 10 günden uzun süredir kurulamıyor. Lütfen bilgisayarı internete bağlayın.
        </div>
      )}
      <Suspense fallback={
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', height: '100vh', gap: '14px', color: 'var(--text-main)' }}>
          <div style={{ width: '42px', height: '42px', border: '3px solid rgba(242,202,80,0.2)', borderTopColor: '#f2ca50', borderRadius: '50%', animation: 'spin-slow 0.75s linear infinite' }} />
          <span style={{ fontSize: '1rem', fontWeight: 600, letterSpacing: '0.04em', color: '#f2ca50' }}>Yükleniyor...</span>
        </div>
      }>
        <div key={location.pathname} className={location.pathname.startsWith('/menu') ? 'page-menu-view' : 'page-enter'} style={{ flex: 1, display: 'flex', flexDirection: 'column', width: '100%' }}>
          <Routes>
            <Route path="/" element={IS_DEMO ? <DemoRoleSelect /> : <Login />} />
            <Route path="/login" element={IS_DEMO ? <DemoRoleSelect /> : <Login />} />
            <Route path="/license" element={<LicensePage />} />

            <Route path="/admin/*" element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminDashboard />
              </ProtectedRoute>
            } />

            <Route path="/cashier" element={
              <ProtectedRoute allowedRoles={['cashier', 'admin']}>
                <CashierDashboard />
              </ProtectedRoute>
            } />

            <Route path="/waiter" element={
              <ProtectedRoute allowedRoles={['waiter', 'admin', 'courier']}>
                <WaiterDashboard />
              </ProtectedRoute>
            } />

            <Route path="/kitchen" element={
              <ProtectedRoute allowedRoles={['kitchen', 'admin']}>
                <KitchenDashboard />
              </ProtectedRoute>
            } />

            <Route path="/courier" element={
              <ProtectedRoute allowedRoles={['courier', 'admin']}>
                <CourierDashboard />
              </ProtectedRoute>
            } />

            <Route path="/credit-book" element={
              <ProtectedRoute allowedRoles={['cashier', 'admin']}>
                <CreditPage />
              </ProtectedRoute>
            } />

            <Route path="/menu" element={<GoogleMenu />} />
            <Route path="/menu/qr" element={<QRMenu />} />
          </Routes>
        </div>
      </Suspense>
    </div>
  );
}

import SetupWizard from './components/SetupWizard';
import ActionSuccessOverlay from './components/ActionSuccessOverlay';

function App() {
  return (
    <LanguageProvider>
      <ThemeProvider>
        <SocketProvider>
          <AppContent />
          <SetupWizard />
          <ActionSuccessOverlay />
          {IS_DEMO && (
            <Suspense fallback={null}>
              <DemoGuideWidget />
            </Suspense>
          )}
        </SocketProvider>
      </ThemeProvider>
    </LanguageProvider>
  );
}

export default App;
