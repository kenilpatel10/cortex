# Cortex, the app

The screen (Vite, strict TypeScript, Three.js, GSAP, no framework) and the desktop shell (Electron).
Install and first start are described in the README one folder up.

    npm ci
    npm run build         # type check and production build into dist/
    npm test              # routing and no-AI tests
    npm run desktop:run   # the desktop app; it starts the bridge in ../lead-hub by itself
    npm run dev           # the screen alone on http://localhost:5180, with sample data when the bridge is not running

- `src/views/` one file per view, registered in `views/registry.ts`
- `src/core/` data models, the store, and the calls to the bridge
- `src/ui/` panels: Setup, Preferences, Hub, pairing
- `src/particles/`, `src/scene3d/` the brain and the 3D office
- `desktop/` the Electron shell: tray, windows, the Agent OS sign-in window, the screen-task overlay
- `teams-helper/` the Chrome helper for Teams
- `phone.html` the phone app
