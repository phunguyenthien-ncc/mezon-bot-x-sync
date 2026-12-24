import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { PostPreviewPage } from './pages/PostPreviewPage';
import { ScheduleSettingsPage } from './pages/ScheduleSettingsPage';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/posts/:id" element={<PostPreviewPage />} />
        <Route path="/schedule-settings" element={<ScheduleSettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
