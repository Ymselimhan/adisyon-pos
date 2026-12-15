import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import './index.css'
import './print.css'
import { registerSW } from 'virtual:pwa-register'
import { installDemoMockApi } from './demo/demoMockApi'

const IS_DEMO = import.meta.env.VITE_DEMO_MODE === '1';
if (IS_DEMO) {
  installDemoMockApi();
} else {
  registerSW({ immediate: true });
}

// Global Fetch Interceptor for JWT
const { fetch: originalFetch } = window;
window.fetch = async (...args) => {
  let [resource, config] = args;
  config = config || {};
  const token = localStorage.getItem('token') || localStorage.getItem('authToken');

  // API isteklerine token ekle
  if (token && typeof resource === 'string' && resource.startsWith('/api')) {
    config.headers = {
      ...config.headers,
      'Authorization': `Bearer ${token}`
    };
  }

  // Original fetch'i çağır
  const response = await originalFetch(resource, config);

  // 401/403 durumunda login'e atılabilir (Opsiyonel, şimdilik sadece istek atıyor)
  return response;
};

import { SettingsProvider } from './contexts/SettingsContext'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter basename={IS_DEMO ? '/demo' : '/'}>
      <SettingsProvider>
        <App />
      </SettingsProvider>
    </BrowserRouter>
  </React.StrictMode>,
)
