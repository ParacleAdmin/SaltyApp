import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './auth.jsx';
import { GlobalLayer } from './components/ui.jsx';
import App from './App.jsx';
import './components/InstallApp.jsx'; // catches the browser's install offer as early as it comes
import { BASE_PATH, IS_DEMO } from './lib.js';
import { DemoBar } from './demo/DemoUi.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter basename={BASE_PATH || '/'}>
      <AuthProvider>
        {IS_DEMO && <DemoBar />}
        <App />
        <GlobalLayer />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
