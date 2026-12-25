import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  const APP_VERSION = '2.3';
  const VERSION_STORAGE_KEY = 'lahoretask_app_version';
  const hadController = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;

  try {
    if (window.localStorage.getItem(VERSION_STORAGE_KEY) !== APP_VERSION) {
      window.localStorage.setItem(VERSION_STORAGE_KEY, APP_VERSION);
      if ('caches' in window) {
        void window.caches.keys().then((keys) => {
          keys.forEach((key) => {
            if (!key.includes(APP_VERSION) && !key.includes('fonts')) {
              void window.caches.delete(key);
            }
          });
        });
      }
    }
  } catch {
    // Ignore storage restrictions
  }

  const safeUpdateSW = async (registration: ServiceWorkerRegistration) => {
    try {
      await registration.update();
    } catch {
      // Ignore transient service worker script fetch errors during preview restarts or offline state
    }
  };

  registerSW({
    immediate: false,
    onRegisteredSW(_swUrl, registration) {
      if (!registration || !import.meta.env.PROD) return;

      void safeUpdateSW(registration);
    },
    onNeedRefresh() {
      // Do not force-reload active screens (prevents OTP / form interruption)
    },
    onRegisterError() {
      // Non-fatal in preview/restricted iframes
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
