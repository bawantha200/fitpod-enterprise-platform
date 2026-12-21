# FitPod Web

Use the [workspace setup guide](../README.md) for API configuration, local HTTPS and Staff access. The [web architecture guide](docs/architecture.md) describes the Customer, Admin and Staff portals, shared code and route ownership.

From this directory run `npm run dev` to start Vite. The default local origin is https://localhost:5173. Keep backend credentials out of browser configuration.

Run `node --test "tests/*.test.js" "src/**/*.test.js"`, then `npm run lint` and `npm run build`. The build writes local assets to `dist`. Browser qualification uses separate isolated fixtures as described in the [session integration guide](docs/admin-persistent-session-integration.md).
