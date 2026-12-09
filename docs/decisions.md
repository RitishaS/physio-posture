# Project decisions

- Use the Phase 0 prototype to explore webcam-based movement measurement with MediaPipe Pose Landmarker. Run pose detection in the browser.
- Build the frontend with React, Vite, TypeScript, and plain CSS.
- Build the backend with Python, FastAPI, Pydantic, and SQLAlchemy. Use PostgreSQL for the database.
- Limit stored or uploaded data to measurements and approved small JPEG snapshots. Never store or upload video.
- Measure and record movements for physiotherapy assessment. Diagnosis is outside the application's scope.

## Open decisions

- Obtain medical reference ranges and scoring thresholds from the physiotherapist before implementing features that depend on them.
- Define the approval process and size limit for JPEG snapshots before implementing snapshot storage.
