# VibX Motion

Desktop-first video editor built with **Vue 3**, **Electron**, and **FFmpeg**.

## Features

- Create/open projects with local persistence (`localStorage`)
- Import media (video, audio, images) via Electron file picker or drag-and-drop
- Multi-track timeline (Main + 3 element tracks)
- Clip drag, trim, split, undo/redo, magnetic main track
- Preview with transform controls (scale, position, rotate)
- Text clips (basic)
- Export MP4/MOV/GIF via FFmpeg (main track + overlay compositing)
- Save/open `.vibx` project files (desktop)

## Requirements

- Node.js 20+
- Windows / macOS / Linux (Electron)

## Development

```bash
npm install
npm run dev
```

`npm run dev` starts Vite and launches the Electron window (via `vite-plugin-electron`). Full media import, preview, and export require Electron — the browser-only build shows a limited UI.

## Build

```bash
npm run build
```

Produces a packaged desktop app with `ffmpeg-static` bundled.

## Tests

```bash
npm test
```

## Known limitations

- Templates, AI tools, batch export, and screen recording are UI placeholders
- Export overlay compositing is best-effort; complex multi-layer edits may need manual verification
- Project data is stored in browser `localStorage` unless saved as a `.vibx` file

## Project structure

```
src/           Vue renderer (views, components, Pinia stores)
electron/      Main process, IPC, FFmpeg export pipeline
public/        Static assets
```
