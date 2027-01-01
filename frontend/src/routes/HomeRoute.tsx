import React, { Suspense, useLayoutEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { resetHouseLights } from "../hooks/useHouseLights";
import { AppLayout } from "../components/layout/AppLayout";
import { LoadingScreen } from "../components/common/LoadingScreen";

const DashboardPage = React.lazy(() =>
  import("../pages/DashboardPage").then((m) => ({ default: m.DashboardPage })),
);
const LandingPage = React.lazy(() =>
  import("../pages/LandingPage").then((m) => ({ default: m.LandingPage })),
);

const hasStoredSession = () => {
  try {
    return localStorage.getItem("inox_session_id") !== null;
  } catch {
    return false;
  }
};

/**
 * One address, two pages: the lobby for people who are signed in, the landing
 * page for everyone else. Someone with a stored session waits for it to be
 * checked, so they never see the landing page flash past; a visitor without one
 * gets the landing page straight away. Signing out here goes to the sign-in
 * page, as it does from every other page of the app.
 */
export const HomeRoute: React.FC = () => {
  const { user, isLoading } = useAuth();
  const [mayBeSignedIn] = useState(hasStoredSession);
  const [wasSignedIn, setWasSignedIn] = useState(false);
  if (user && !wasSignedIn) setWasSignedIn(true);

  // With only a session cookie and nothing stored, index.html takes them for a
  // visitor and turns the landing page's lights up. The lobby has none.
  useLayoutEffect(() => {
    if (user) resetHouseLights();
  }, [user]);

  if (user) {
    return (
      <AppLayout variant="home">
        <DashboardPage />
      </AppLayout>
    );
  }
  if (wasSignedIn) {
    return <Navigate to="/login" replace />;
  }
  if (isLoading && mayBeSignedIn) {
    return <LoadingScreen label="Checking your session…" />;
  }
  return (
    <Suspense fallback={null}>
      <LandingPage />
    </Suspense>
  );
};
