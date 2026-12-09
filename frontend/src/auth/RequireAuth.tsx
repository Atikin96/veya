import { Navigate, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuth } from "./AuthContext";

/** US-30: application pages are shown only with a session the server has confirmed. */
function RequireAuth({ children }: { children: ReactNode }) {
  const { status, restoreError, retry } = useAuth();
  const location = useLocation();

  if (restoreError) {
    return (
      <div className="app-state" role="alert">
        <h1>VEYA is not reachable</h1>
        <p>{restoreError}</p>
        <button type="button" className="app-state-button" onClick={retry}>
          Try again
        </button>
      </div>
    );
  }

  if (status === "loading") {
    return (
      <div className="app-state" aria-busy="true">
        <p>Checking your session...</p>
      </div>
    );
  }

  if (status === "anonymous") {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }

  return <>{children}</>;
}

export default RequireAuth;
