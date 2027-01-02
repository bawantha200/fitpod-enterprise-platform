# Local customer test startup

Use two PowerShell terminals from the repository root. Start the API first.

```powershell
cd backend
npm run dev
```

Wait for the integrated test launcher to report port 5004, branch
`br-empty-thunder-aomginpm` and database `fitpod_db`. Stop if the target differs.
The launcher validates the test database before mounting the app. This profile
does not start Nodemon or settlement jobs. Restart it after backend code changes.

```powershell
cd web-app
npm run dev
```

Open https://localhost:5173. A repeated launch that finds a healthy test service
prints a reuse message and exits. The original process continues to serve requests.
Use Ctrl+C in the original terminals to stop the services.

## Local settings

Use the existing local TLS certificates, approved test database settings and
Google client configuration. Keep credentials outside version control.
The backend's ignored `.env` should select `FITPOD_LOCAL_CUSTOMER_TEST=true`
and `FITPOD_LOCAL_SHARED_ACCEPTANCE=false`. Do not select a USB or LAN startup
profile for this workflow. The test launcher reads recovery settings from
`%LOCALAPPDATA%\FitPod\recovery-test.env`.

Set `FITPOD_LOCAL_API_TLS_PORT=5004` in `web-app/.env.development.local`.
For `npm run dev:customer-test`, use the same setting in `.env.customer-test.local`.
Check that the website and backend health endpoints return the same
`X-FitPod-Test-Branch` header.

## Dependency repairs

Before running `npm ci --include=dev` in either directory, stop that project's
server. Windows locks native dependencies while the server is running. An
interrupted installation can leave the command shims and packages missing.
Rerun the install after releasing the locks. Keep the committed lockfile.
