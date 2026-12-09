# Project rules

These rules apply across the project.

1. Use React, Vite, TypeScript, and plain CSS for the frontend. Do not use Tailwind or UI frameworks.
2. Run pose detection in the browser with MediaPipe Pose Landmarker.
3. Use Python, FastAPI, Pydantic, and SQLAlchemy for the backend.
4. Use PostgreSQL for the database.
5. Never use OpenPose or Ultralytics.
6. Never store or upload video. Store or upload only measurements and approved small JPEG snapshots.
7. Never invent medical reference ranges or scoring thresholds. Obtain them from the physiotherapist.
8. The application measures and records movements. It does not diagnose patients.
9. Use PowerShell-compatible commands.
10. Work on one task at a time and leave unrelated files alone.
11. Write tests for new functionality.
12. Never commit passwords, API keys, or other secrets.
