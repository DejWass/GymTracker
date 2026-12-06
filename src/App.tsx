import { Navigate, Route, Routes } from 'react-router';
import { useAuth } from './features/auth/auth-context';
import { SignInPage } from './features/auth/SignInPage';
import { SignUpPage } from './features/auth/SignUpPage';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { EquipmentPage } from './features/equipment/EquipmentPage';
import { ExercisesPage } from './features/exercises/ExercisesPage';
import { GroupsPage } from './features/groups/GroupsPage';
import { HistoryPage } from './features/history/HistoryPage';
import { SessionPage } from './features/history/SessionPage';
import { PlanEditorPage } from './features/plans/PlanEditorPage';
import { PlansPage } from './features/plans/PlansPage';
import { SeriesPage } from './features/progress/SeriesPage';
import { ProgressPage } from './features/progress/ProgressPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { useSyncRunner } from './features/sync/sync';
import { WorkoutPage } from './features/workout/WorkoutPage';
import { Screen } from './ui/Screen';
import { UpdatePrompt } from './ui/UpdatePrompt';

export function App() {
  const auth = useAuth();

  if (auth.status === 'loading') {
    return (
      <Screen>
        <p role="status" className="pt-16 text-center text-zinc-400">
          Načítám…
        </p>
      </Screen>
    );
  }

  if (auth.status === 'signedOut') {
    return (
      <>
      <UpdatePrompt userId={null} />
      <Routes>
        <Route path="/prihlaseni" element={<SignInPage />} />
        <Route path="/registrace" element={<SignUpPage />} />
        <Route path="*" element={<Navigate to="/prihlaseni" replace />} />
      </Routes>
      </>
    );
  }

  return <SignedIn userId={auth.userId} />;
}

function SignedIn({ userId }: { userId: string }) {
  useSyncRunner(userId);
  return (
    <>
    <UpdatePrompt userId={userId} />
    <Routes>
      <Route path="/" element={<DashboardPage />} />
      <Route path="/trenink" element={<WorkoutPage />} />
      <Route path="/historie" element={<HistoryPage />} />
      <Route path="/historie/:sessionId" element={<SessionPage />} />
      <Route path="/progres" element={<ProgressPage />} />
      <Route path="/progres/rada/:key" element={<SeriesPage />} />
      <Route path="/skupina" element={<GroupsPage />} />
      <Route path="/nastaveni" element={<SettingsPage />} />
      <Route path="/stroje" element={<EquipmentPage />} />
      <Route path="/plan" element={<PlanEditorPage />} />
      <Route path="/plan/:planId" element={<PlanEditorPage />} />
      <Route path="/plany" element={<PlansPage />} />
      <Route path="/cviky" element={<ExercisesPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
