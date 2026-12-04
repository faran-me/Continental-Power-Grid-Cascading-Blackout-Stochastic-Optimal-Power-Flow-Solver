import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import './index.css';
import AppShell from './components/AppShell.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { GridProvider } from './context/GridContext.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import Dashboard from './pages/Dashboard.jsx';
import GridMapPage from './pages/GridMapPage.jsx';
import ContingencyPage from './pages/ContingencyPage.jsx';
import CascadePage from './pages/CascadePage.jsx';
import RedispatchPage from './pages/RedispatchPage.jsx';
import RenewableRiskPage from './pages/RenewableRiskPage.jsx';
import ReportPage from './pages/ReportPage.jsx';
import AboutPage from './pages/AboutPage.jsx';
import NotFound from './pages/NotFound.jsx';
import { runAndLogSelfTests } from './utils/grid/selfTest.js';

// dev only: log engine self-tests to the console (the UI shows the badge in every build)
if (import.meta.env.DEV) runAndLogSelfTests();

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <GridProvider>
          <BrowserRouter>
            <Routes>
              <Route element={<AppShell />}>
                <Route index element={<Dashboard />} />
                <Route path="map" element={<GridMapPage />} />
                <Route path="contingency" element={<ContingencyPage />} />
                <Route path="cascade" element={<CascadePage />} />
                <Route path="redispatch" element={<RedispatchPage />} />
                <Route path="renewable-risk" element={<RenewableRiskPage />} />
                <Route path="report" element={<ReportPage />} />
                <Route path="about" element={<AboutPage />} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </GridProvider>
      </ThemeProvider>
    </ErrorBoundary>
  </React.StrictMode>
);
