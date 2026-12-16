import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import MainLayout from './components/layout/MainLayout';
import ProtectedRoute from './components/common/ProtectedRoute';

import HomePage from './pages/HomePage';
import SchedulePage from './pages/SchedulePage';
import FieldDetailPage from './pages/FieldDetailPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import RulesPage from './pages/RulesPage';
import SupportPage from './pages/SupportPage';
import CheckoutPage from './pages/CheckoutPage';
import QrPaymentPage from './pages/QrPaymentPage';
import CashPendingPage from './pages/CashPendingPage';
import StaffDashboardPage from './pages/staff/StaffDashboardPage';
import OwnerDashboardPage from './pages/owner/OwnerDashboardPage';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<MainLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/schedule" element={<SchedulePage />} />
            <Route path="/fields/:id" element={<FieldDetailPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/rules" element={<RulesPage />} />
            <Route path="/support" element={<SupportPage />} />

            <Route
              path="/checkout"
              element={
                <ProtectedRoute roles={['CUSTOMER', 'STAFF', 'OWNER']}>
                  <CheckoutPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/payment/qr/:bookingId"
              element={
                <ProtectedRoute roles={['CUSTOMER', 'STAFF', 'OWNER']}>
                  <QrPaymentPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/payment/cash/:bookingCode"
              element={
                <ProtectedRoute roles={['CUSTOMER', 'STAFF', 'OWNER']}>
                  <CashPendingPage />
                </ProtectedRoute>
              }
            />

            <Route
              path="/staff"
              element={
                <ProtectedRoute roles={['STAFF', 'OWNER']}>
                  <StaffDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/owner"
              element={
                <ProtectedRoute roles={['OWNER']}>
                  <OwnerDashboardPage />
                </ProtectedRoute>
              }
            />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
