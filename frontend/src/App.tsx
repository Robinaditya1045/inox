import React, { Suspense } from "react";
import { BrowserRouter, Navigate, Routes, Route } from "react-router-dom";
import { AuthProvider } from "./providers/AuthProvider";
import { RoomProvider } from "./providers/RoomProvider";
import { FriendsProvider } from "./providers/FriendsProvider";
import { RTCProvider } from "./providers/RTCProvider";
import { PlayerSyncProvider } from "./providers/PlayerSyncProvider";
import { HomeRoute } from "./routes/HomeRoute";
import { ProtectedRoute } from "./routes/ProtectedRoute";
import { ToastProvider } from "./providers/ToastProvider";
import { AppLayout } from "./components/layout/AppLayout";
import { LoadingScreen } from "./components/common/LoadingScreen";
import { TooltipProvider } from "./components/common/Tooltip";

// Route-level code splitting via React.lazy
const LoginPage = React.lazy(() =>
  import("./pages/LoginPage").then((m) => ({ default: m.LoginPage })),
);
const SignupPage = React.lazy(() =>
  import("./pages/SignupPage").then((m) => ({ default: m.SignupPage })),
);
const RoomPage = React.lazy(() =>
  import("./pages/RoomPage").then((m) => ({ default: m.RoomPage })),
);
const FriendsPage = React.lazy(() =>
  import("./pages/FriendsPage").then((m) => ({ default: m.FriendsPage })),
);
const CommunityPage = React.lazy(() =>
  import("./pages/CommunityPage").then((m) => ({ default: m.CommunityPage })),
);
const GamesPage = React.lazy(() =>
  import("./pages/GamesPage").then((m) => ({ default: m.GamesPage })),
);
const TablePage = React.lazy(() =>
  import("./pages/TablePage").then((m) => ({ default: m.TablePage })),
);
const VoiceTrialPage = React.lazy(() =>
  import("./pages/VoiceTrialPage").then((m) => ({ default: m.VoiceTrialPage })),
);
const ForgotPasswordPage = React.lazy(() =>
  import("./pages/ForgotPasswordPage").then((m) => ({
    default: m.ForgotPasswordPage,
  })),
);
const ResetPasswordPage = React.lazy(() =>
  import("./pages/ResetPasswordPage").then((m) => ({
    default: m.ResetPasswordPage,
  })),
);

function App() {
  return (
    <ToastProvider>
      <TooltipProvider delayDuration={350} skipDelayDuration={250}>
        <AuthProvider>
          <FriendsProvider>
            <RoomProvider>
              <RTCProvider>
                <PlayerSyncProvider>
                  <BrowserRouter>
                    <Suspense fallback={<LoadingScreen />}>
                      <Routes>
                        {/* Auth routes — no app shell */}
                        <Route path="/login" element={<LoginPage />} />
                        <Route path="/signup" element={<SignupPage />} />
                        <Route
                          path="/forgot-password"
                          element={<ForgotPasswordPage />}
                        />
                        <Route
                          path="/reset-password"
                          element={<ResetPasswordPage />}
                        />

                        {/* The lobby when signed in, the landing page when not */}
                        <Route path="/" element={<HomeRoute />} />

                        {/* Friends — AppLayout with HomeSidebar, same shell as the lobby */}
                        <Route
                          path="/friends"
                          element={
                            <ProtectedRoute>
                              <AppLayout variant="home">
                                <FriendsPage />
                              </AppLayout>
                            </ProtectedRoute>
                          }
                        />

                        {/* Community — platform updates, same shell as the lobby */}
                        <Route
                          path="/community"
                          element={
                            <ProtectedRoute>
                              <AppLayout variant="home">
                                <CommunityPage />
                              </AppLayout>
                            </ProtectedRoute>
                          }
                        />

                        {/* Games — same shell as the lobby. Hidden: the pages send
                            people home who can't play yet */}
                        <Route
                          path="/games"
                          element={
                            <ProtectedRoute>
                              <AppLayout variant="home">
                                <GamesPage />
                              </AppLayout>
                            </ProtectedRoute>
                          }
                        />

                        {/* A poker table — rail only, like a room */}
                        <Route
                          path="/games/table/:tableId"
                          element={
                            <ProtectedRoute>
                              <AppLayout variant="room">
                                <TablePage />
                              </AppLayout>
                            </ProtectedRoute>
                          }
                        />

                        {/* Room — AppLayout with rail only (room manages its own sidebar) */}
                        <Route
                          path="/room/:roomId"
                          element={
                            <ProtectedRoute>
                              <AppLayout variant="room">
                                <RoomPage />
                              </AppLayout>
                            </ProtectedRoute>
                          }
                        />

                        {/* Voice trial: temporary, nothing links to it */}
                        <Route
                          path="/voice-trial/:roomId"
                          element={
                            <ProtectedRoute>
                              <VoiceTrialPage />
                            </ProtectedRoute>
                          }
                        />

                        {/* An address that leads nowhere goes home */}
                        <Route path="*" element={<Navigate to="/" replace />} />
                      </Routes>
                    </Suspense>
                  </BrowserRouter>
                </PlayerSyncProvider>
              </RTCProvider>
            </RoomProvider>
          </FriendsProvider>
        </AuthProvider>
      </TooltipProvider>
    </ToastProvider>
  );
}

export default App;
