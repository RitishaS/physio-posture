# AI-Based Physiotherapy Posture & Movement Assessment System

The project will use browser-based pose detection to measure and record movements for physiotherapy assessment. It does not diagnose patients.

## Project layout

- `poc/` holds the planned Phase 0 webcam and MediaPipe prototype.
- `frontend/` is for the React, Vite, and TypeScript application.
- `backend/` is for the Python and FastAPI service.
- `docs/` holds project documentation and decisions.
- `deploy/` is for future deployment configuration.
- `storage-local/` is for local development file storage.

## Run the frontend camera preview

Restore the local model files in `poc/public/mediapipe/` using the [POC model setup](poc/README.md#pose-landmarker-proof-of-concept). The frontend serves the same model and WASM files locally.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev -- --host 127.0.0.1 --port 5174
```

Open the frontend on localhost and choose **Assessments → Standing** or **Sitting**. Select a demo patient, then select **Start Camera** and allow browser camera access. The Full model loads when the preview starts. Use the visualization controls for skeleton, reference guides, deviation lines, and mirroring. **Stop Camera**, switching patient or assessment mode, or leaving the preview releases the stream.

Use the preview for consenting non-patient testing. Frames and pose tracking stay in the browser. Clinical measurements, snapshot capture, and saved assessment results are still pending.

See [AGENTS.md](AGENTS.md) for project rules and [docs/decisions.md](docs/decisions.md) for architecture and data handling decisions.
