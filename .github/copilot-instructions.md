# Copilot Instructions for my-electron-app

## Project Overview
This is an Electron desktop application for managing network devices. It features a main process (`main.js`), a secure preload script (`preload.js`), and a renderer process (UI in `index.html`). Device data is persisted to `devices.json` via IPC.

## Architecture & Data Flow
- **Main Process (`main.js`)**: Manages the app lifecycle, creates the main window, and handles IPC for device data (save/load). Device data is stored in `devices.json`.
- **Preload Script (`preload.js`)**: Exposes a secure API (`window.electronAPI`) to the renderer for:
  - Testing TCP connections (using Node.js `net`)
  - Saving/loading device data via IPC
- **Renderer (`index.html` + inline JS)**: Provides the UI for device management, uses `window.electronAPI` for all backend operations.

## Developer Workflows
- **Start App**: Use `npm start` or `npx electron .` (do not run `node main.js` directly).
- **Build**: Use `npm run build` (requires `electron-builder`).
- **Debug**: Launch with `NODE_ENV=development` to auto-open DevTools.
- **Test**: No tests are set up yet. Add tests in a `test/` directory and update `npm test`.

## Project-Specific Patterns
- **IPC Pattern**: All file I/O and network operations are handled in the main/preload process. Renderer communicates only via `window.electronAPI`.
- **Device Data**: Devices are stored as an array of objects in `devices.json`. Each device has `id`, `ip`, `port`, `password`, `name`, `status`, and `lastTested` fields.
- **UI/UX**: All device actions (add, test, remove) are handled in the renderer and persisted via IPC.
- **Security**: `nodeIntegration` is disabled and `contextIsolation` is enabled. Only safe APIs are exposed to the renderer.

## Key Files
- `main.js`: Main process logic, IPC handlers, file I/O
- `preload.js`: Secure API bridge for renderer
- `index.html`: UI and all renderer logic
- `devices.json`: Device data (created at runtime)
- `package.json`: Scripts and dependencies

## Example: Adding a Device
1. Renderer calls `window.electronAPI.saveDevice(deviceObj)`
2. Preload forwards to main via `ipcRenderer.invoke('save-device', ...)`
3. Main saves device to `devices.json`

## External Dependencies
- Only `electron` is required for dev. No extra runtime dependencies.

---

For new features, follow the IPC and preload security patterns. For UI, keep all logic in `index.html` and communicate with backend only via `window.electronAPI`.
