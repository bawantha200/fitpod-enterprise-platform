import { homedir } from 'node:os';
import process from 'node:process';
import { readFileSync } from 'node:fs';
import { Agent } from 'node:https';
import { join } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readLocalDevelopmentProfile } from '../scripts/read-local-development-profile.cjs';

export default defineConfig(({ command, isPreview, mode }) => {
  const config = { plugins: [react(), tailwindcss()] };
  if (command !== 'serve' || isPreview || mode === 'test') return config;
  const env = loadEnv(mode, process.cwd(), 'FITPOD_LOCAL_');
  const profile = readLocalDevelopmentProfile({ env: { ...process.env, ...env } });
  const protectedProfile = profile.usb || profile.lan;
  if (env.FITPOD_LOCAL_ADMIN === 'false' && !protectedProfile) return config;

  const directory = join(process.env.LOCALAPPDATA || homedir(), 'FitPod', 'local-https');
  const certPath = env.FITPOD_LOCAL_TLS_CERT || (directory && join(directory, 'localhost.pem'));
  const keyPath = env.FITPOD_LOCAL_TLS_KEY || (directory && join(directory, 'localhost-key.pem'));
  const caPath = env.FITPOD_LOCAL_TLS_CA || (directory && join(directory, 'ca.pem'));
  if (!certPath || !keyPath || !caPath) {
    throw new Error('Configure the FitPod local HTTPS certificate, key and CA before starting Vite.');
  }
  const apiPort = Number(env.FITPOD_LOCAL_API_TLS_PORT || (protectedProfile ? 5106 : 5001));
  if (!Number.isInteger(apiPort) || apiPort < 1024 || apiPort > 65535) {
    throw new Error('FITPOD_LOCAL_API_TLS_PORT must be a port between 1024 and 65535.');
  }

  return {
    ...config,
    server: {
      host: 'localhost',
      port: 5173,
      strictPort: true,
      https: { cert: readFileSync(certPath), key: readFileSync(keyPath) },
      proxy: {
        '^/api(?:[/?]|$)': {
          target: `https://127.0.0.1:${apiPort}`,
          changeOrigin: false,
          secure: true,
          agent: new Agent({ ca: readFileSync(caPath), keepAlive: true, rejectUnauthorized: true }),
          configure(proxy) {
            proxy.on('proxyReq', upstream => {
              for (const header of ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-port', 'x-forwarded-proto']) {
                upstream.removeHeader(header);
              }
            });
          },
        },
      },
    },
    define: {
      'import.meta.env.VITE_ADMIN_PERSISTENT_SESSIONS_ENABLED': JSON.stringify('true'),
      'import.meta.env.VITE_ADMIN_PERSISTENT_SESSION_PROTOCOL': JSON.stringify('browser-v1'),
      'import.meta.env.VITE_ADMIN_AUTH_API_URL': JSON.stringify('/api'),
      'import.meta.env.VITE_API_URL': JSON.stringify('/api'),
    },
  };
});
