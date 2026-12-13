import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./context/AuthContext";
import { AppShell } from "./components/layout/AppShell";
import { Skeleton } from "./components/ui/primitives";

function PlaceholderPage({ title }: { title: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-8">
      <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-8">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<PlaceholderPage title="Sign In" />} />
      <Route path="/signup" element={<PlaceholderPage title="Create Account" />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<PlaceholderPage title="Dashboard" />} />
        <Route path="kyc" element={<PlaceholderPage title="KYC Verification" />} />
        <Route path="rules" element={<PlaceholderPage title="Split Rules" />} />
        <Route path="wallets" element={<PlaceholderPage title="Wallets & Beneficiaries" />} />
        <Route path="history" element={<PlaceholderPage title="History & Receipts" />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
