import "./App.css";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import AppLayout from "./components/layout/AppLayout";
import Dashboard from "./pages/Dashboard/Dashboard";
import Nutrition from "./pages/Nutrition/Nutrition";
import ReplaceItem from "./pages/ReplaceItem/ReplaceItem";
import PlanDay from "./pages/PlanDay/PlanDay";
import PlanReview from "./pages/PlanReview/PlanReview";
import PlanCreate from "./pages/PlanCreate/PlanCreate";
import Workouts from "./pages/Workouts/Workouts";
import History from "./pages/History/History";
import Settings from "./pages/Settings/Settings";
import Registration from "./pages/Registration/Registration";
import Login from "./pages/Login/Login";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import RequireAuth from "./auth/RequireAuth";
import { useState, type ReactNode } from "react";

/**
 * Sign-in and registration are only for visitors: a user who is already signed in when opening them is sent on (to
 * the page that required sign-in, or the dashboard). When the sign-in happens on the page itself, the page navigates
 * on its own - Login back to the requested page, Registration on to the profile (US-01) - so this guard must not
 * race it with a redirect to the dashboard.
 */
export function PublicOnly({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();
  const [visitor, setVisitor] = useState(status === "anonymous");
  if (status === "anonymous" && !visitor) {
    setVisitor(true); // state derived during render: the page was shown to a signed-out visitor
  }
  if (status === "authenticated" && !visitor) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from && from !== "/login" ? from : "/"} replace />;
  }
  return <>{children}</>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicOnly>
            <Login />
          </PublicOnly>
        }
      />
      <Route
        path="/register"
        element={
          <PublicOnly>
            <Registration />
          </PublicOnly>
        }
      />
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route path="/" element={<Dashboard />} />
        <Route path="/nutrition" element={<Nutrition />} />
        <Route path="/plan" element={<PlanDay />} />
        <Route path="/plan/create" element={<PlanCreate />} />
        <Route path="/plan/:planId/items/:itemKey/replace" element={<ReplaceItem />} />
        <Route path="/recovery/:planId" element={<PlanReview />} />
        <Route path="/workouts" element={<Workouts />} />
        <Route path="/history" element={<History />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
