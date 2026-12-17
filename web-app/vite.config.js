import process from 'node:process';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ command, isPreview, mode }) => {
  const config = { plugins: [react(), tailwindcss()] };
  if (command !== 'serve' || isPreview || loadEnv(mode, process.cwd(), 'FITPOD_LOCAL_ADMIN').FITPOD_LOCAL_ADMIN !== 'true') return config;

  return {
    ...config,
    server: {
      host: 'localhost',
      port: 5173,
      strictPort: true,
      proxy: {
        '^/api/admin/auth(?:[/?]|$)': { target: 'http://127.0.0.1:5000', changeOrigin: false },
        '^/api/admin/bookings(?:[/?]|$)': { target: 'http://127.0.0.1:5000', changeOrigin: false },
        '^/api/cafe/(?:menu|categories)/?(?:[?]|$)': { target: 'http://127.0.0.1:5000', changeOrigin: false },
        '^/api/cafe/admin/(?:items|categories)(?:[/?]|$)': { target: 'http://127.0.0.1:5000', changeOrigin: false },
        '^/api/pods/?(?:\\?|$)': { target: 'http://127.0.0.1:5000', changeOrigin: false },
      },
    },
    define: {
      'import.meta.env.VITE_ADMIN_PERSISTENT_SESSIONS_ENABLED': JSON.stringify('true'),
      'import.meta.env.VITE_ADMIN_PERSISTENT_SESSION_PROTOCOL': JSON.stringify('browser-v1'),
      'import.meta.env.VITE_ADMIN_AUTH_API_URL': JSON.stringify('/api'),
    },
  };
});
