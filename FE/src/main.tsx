import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import { AuthProvider } from './auth/AuthProvider.tsx';
import { RealtimeConnector } from './components/RealtimeConnector.tsx';
import './styles/global.css';
import './styles/landing.css';
import './styles/studio.css';
import './styles/discover.css';
import './styles/social.css';
import './styles/commerce.css';
import './styles/explore.css';
import './styles/events.css';
import './styles/crm.css';
import './styles/charts.css';
import './styles/admin.css';
import './styles/summary.css';
import './styles/site.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <RealtimeConnector />
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
