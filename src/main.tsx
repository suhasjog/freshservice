import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {AuthProvider} from './components/auth/AuthContext.tsx';
import {ErrorBoundary} from './components/auth/ErrorBoundary.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <AuthProvider>
      <App />
    </AuthProvider>
  </ErrorBoundary>
);
