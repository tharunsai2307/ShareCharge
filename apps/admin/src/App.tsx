import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { initFirebaseAnalytics } from './lib/firebase';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { Layout } from './components/Layout';
import { LoadingState } from './components/DataState';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import {
  BookingsPage,
  ChargersPage,
  CommercialStationsPage,
  OrganizationsPage,
  ResidentialVerificationPage,
  SessionsPage,
  UsersPage
} from './pages/MarketplacePages';
import { PaymentsPage, PayoutsPage } from './pages/FinancePages';
import { AiDemandPage, DemandMapPage, PricingAnalyticsPage } from './pages/IntelligencePages';
import {
  AuditLogsPage,
  DisputesPage,
  IotDevicesPage,
  SupportPage,
  SystemHealthPage
} from './pages/OperationsPages';
import {
  DriverBookingsPage,
  DriverExplorePage,
  DriverVehiclesPage
} from './pages/DriverPortalPages';
import {
  OwnerEarningsPage,
  OwnerRequestsPage,
  OwnerStationsPage
} from './pages/OwnerPortalPages';

function ProtectedRoutes() {
  const { user, loading, portalRole } = useAuth();
  if (loading) return <LoadingState label="Restoring session..." />;
  if (!user) return <LoginPage />;

  return (
    <Layout>
      {portalRole === 'DRIVER' ? (
        <Routes>
          <Route path="/driver/explore" element={<DriverExplorePage />} />
          <Route path="/driver/bookings" element={<DriverBookingsPage />} />
          <Route path="/driver/vehicles" element={<DriverVehiclesPage />} />
          <Route path="*" element={<Navigate to="/driver/explore" replace />} />
        </Routes>
      ) : portalRole === 'HOST' ? (
        <Routes>
          <Route path="/owner/stations" element={<OwnerStationsPage />} />
          <Route path="/owner/requests" element={<OwnerRequestsPage />} />
          <Route path="/owner/earnings" element={<OwnerEarningsPage />} />
          <Route path="*" element={<Navigate to="/owner/stations" replace />} />
        </Routes>
      ) : (
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/users" element={<UsersPage />} />
          <Route path="/organizations" element={<OrganizationsPage />} />
          <Route path="/verification" element={<ResidentialVerificationPage />} />
          <Route path="/commercial-stations" element={<CommercialStationsPage />} />
          <Route path="/chargers" element={<ChargersPage />} />
          <Route path="/bookings" element={<BookingsPage />} />
          <Route path="/sessions" element={<SessionsPage />} />
          <Route path="/payments" element={<PaymentsPage />} />
          <Route path="/payouts" element={<PayoutsPage />} />
          <Route path="/ai-demand" element={<AiDemandPage />} />
          <Route path="/pricing-analytics" element={<PricingAnalyticsPage />} />
          <Route path="/demand-map" element={<DemandMapPage />} />
          <Route path="/disputes" element={<DisputesPage />} />
          <Route path="/support" element={<SupportPage />} />
          <Route path="/audit-logs" element={<AuditLogsPage />} />
          <Route path="/iot-devices" element={<IotDevicesPage />} />
          <Route path="/system-health" element={<SystemHealthPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      )}
    </Layout>
  );
}

export default function App() {
  useEffect(() => {
    void initFirebaseAnalytics();
  }, []);

  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <ProtectedRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
