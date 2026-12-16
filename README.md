# AI-Based Physiotherapy Posture & Movement Assessment System

The project will use browser-based pose detection to measure and record movements for physiotherapy assessment. It does not diagnose patients.

## Project layout

- `poc/` holds the Phase 0 webcam and MediaPipe prototype.
- `frontend/` is for the React, Vite, and TypeScript application.
- `backend/` is for the Python and FastAPI service.
- `docs/` holds project documentation and decisions.
- `shared/` holds the pose engine and assets used by both browser apps.
- `storage-local/` is for local development file storage.

## Run the frontend assessment

Restore the local model files in `shared/public/mediapipe/` using the [POC model setup](poc/README.md#pose-landmarker-proof-of-concept). Vite serves the models and the installed MediaPipe runtime from the app's origin.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev -- --host 127.0.0.1 --port 5174
```

Follow the [backend setup](backend/README.md), sign in at `/login`, and go to **Patients → Patient profile**. Save a sequence in **Edit Self-Assessment**, then open **Start New Assessment**. Ask the patient verbally before selecting **Start Camera**. Frames and pose tracking stay in the browser.

See [AGENTS.md](AGENTS.md) for project rules and [docs/decisions.md](docs/decisions.md) for architecture and data handling decisions.
