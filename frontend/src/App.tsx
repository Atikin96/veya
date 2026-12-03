
import "./App.css";
import { useState } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import AppLayout from "./components/layout/AppLayout";
import Dashboard from "./pages/Dashboard/Dashboard";
import Nutrition from "./pages/Nutrition/Nutrition";
import ReplaceDinner from "./pages/ReplaceDinner/ReplaceDinner";
import PlanReview from "./pages/PlanReview/PlanReview";
import PlanCreate from "./pages/PlanCreate/PlanCreate";
import Workouts from "./pages/Workouts/Workouts";
import History from "./pages/History/History";
import Settings from "./pages/Settings/Settings";
import Registration from "./pages/Registration/Registration";
import Login from "./pages/Login/Login";
import { getCurrentMockAccount } from "./api/mock/mock-account.storage";

function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(
    () => getCurrentMockAccount() !== null,
  );
  const [screen, setScreen] = useState<"register" | "login">("register");

  const handleAuthentication = () => {
    setIsAuthenticated(true);
  };

  if (!isAuthenticated) {
    if (screen === "login") {
      return (
        <Login
          onLogin={handleAuthentication}
          onGoRegister={() => setScreen("register")}
        />
      );
    }

    return (
      <Registration
        onCreate={handleAuthentication}
        onSignIn={() => setScreen("login")}
      />
    );
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/nutrition" element={<Nutrition />} />
          <Route path="/nutrition/replace-dinner" element={<ReplaceDinner />} />
          <Route path="/nutrition/plan-review" element={<PlanReview />} />
          <Route path="/plan/create" element={<PlanCreate />} />
          <Route path="/workouts" element={<Workouts />} />
          <Route path="/history" element={<History />} />
          <Route path="/settings" element={<Settings />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
