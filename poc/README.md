# React + TypeScript + Vite

## Pose Landmarker proof of concept

The app initializes `@mediapipe/tasks-vision@1.3.0` on page load, independently of the camera. Full is the provisional default. The **Pose model** selector switches between Full and Lite, and the status identifies the active model and delegate. Both models run in VIDEO mode for one person.

- **Full.** Float16, revision 1, 9,398,198 bytes. SHA-256 is `5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1`. [Official Google Full download](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task)
- **Lite.** Float16, revision 1, 5,777,746 bytes. SHA-256 is `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`. The downloaded length and MD5 matched the Google Cloud Storage response (`x-goog-stored-content-length` and the base64 MD5 in `x-goog-hash`, which decodes to `04a75ddf7c811ac7a1a4523266dd7d88`). The archive contains `pose_detector.tflite` and `pose_landmarks_detector.tflite`, both with the TFLite `TFL3` identifier. [Official Google Lite download](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) · [MediaPipe Web package documentation](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/tasks/web/vision/README.md)
- **Runtime.** `public/mediapipe/wasm/` contains the complete WASM directory from the pinned npm package. When upgrading, replace this directory with the files in the newly installed package’s `wasm/` directory and refresh the adjacent upstream `LICENSE` and `NOTICE` from that package. Vite serves the runtime and both models from the app’s own origin.

The repository ignores `*.task` files. In a fresh checkout, restore both models from `poc/` and compare the displayed hashes against the values above before starting Vite or building.

```powershell
curl.exe --fail --show-error --output public/mediapipe/pose_landmarker_full.task https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task
curl.exe --fail --show-error --output public/mediapipe/pose_landmarker_lite.task https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task
Get-FileHash public/mediapipe/pose_landmarker_full.task, public/mediapipe/pose_landmarker_lite.task -Algorithm SHA256
```

### Test without a webcam

From `poc/`, run `npm run dev` and open the localhost URL printed by Vite. Leave the camera off or block camera permission in the browser’s site settings. Confirm that Full reaches **Model ready** with a delegate, then select Lite and switch back to Full. Joint measurements and inference performance should stay unavailable. In the Network panel, confirm that both models and WASM load from the same origin. To exercise the failure state, block the `pose_landmarker_lite.task` request in DevTools, select Lite, and confirm **Initialization failed** appears with error details. Remove the block and switch away and back to retry.

Run the automated tests with `npx vitest run` and check the production build with `npm run build`. PowerShell users whose execution policy blocks npm scripts can use `npx.cmd` and `npm.cmd`.

### Runtime performance and future comparison

Latency is the monotonic elapsed time immediately around each successful `detectForVideo()` call. It excludes initialization and subsequent overlay, measurement, and UI work. The rolling window holds the latest 120 finite, nonnegative durations. Mean is arithmetic, median is the middle observation or average of the two middle observations, and P95 is the value at rank `ceil(0.95 × n)` in ascending order. Completed calls count the current detection run, and invalid durations are excluded from the sample window. Detection FPS counts completed calls over elapsed time since the preceding FPS window. The counters reset when detection stops, fails, or switches models.

The rolling window provides runtime diagnostics. A future controlled comparison should use the same device, browser, input frames and frame rate, intrinsic resolution, and actual GPU or CPU delegate for both models. Start each model from a fresh run, allow the same warm-up (for example, 10 seconds), then measure for the same duration (for example, 30 seconds) over the same video segment. Compare results only for runs with matching conditions. Use the difference in completed-call counts at the start and end of that interval for interval throughput, and label the latency quantiles shown here as rolling-window values. A full-interval latency distribution requires a dedicated benchmark harness.

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## Local trial CSV recording

Use the [Phase 0 live testing protocol](../docs/phase-0-live-testing-protocol.md) to select a test ID and plan the run. After the model is ready and the camera is running, complete the prescribed warm-up and enter the assigned trial and volunteer codes (T or V followed by 3–10 digits). Use a unique trial ID across exports and record it in the trial log. Select the movement and anatomical view codes from the provisional testing vocabulary. Use the trial log for setup and other approved evidence.

Select **Start Recording** explicitly. The recorder freezes the metadata, model, delegate, and measurement method. It writes one timing row for each retained completed inference, including no-pose frames, and six same-frame joint rows for the first completion in each occupied 100 ms interval. The panel counts retained inference frames and all data rows, including the terminal row once stopped.

The recorder ends at 180 seconds or the 30,000-data-row cap, reserving one row for the stop reason. If the next frame group would exceed capacity, the recorder omits the whole group, including its measurements and timing. Mark a shortened run incomplete in the trial log. The deadline timer runs independently of inference. Background tabs can throttle timers, and synchronous work can delay the callback until the browser can run it. The elapsed window is capped at 180 seconds and completions at or beyond the deadline are excluded.

Stop Recording, camera stop or disconnect, configuration changes, and inference failure preserve the completed data for manual **Export CSV**. The download contains scalar measurements, quality, timing, and coded metadata. Keep exports in approved private storage and out of Git. **Clear Trial** discards the in-memory trial so a new one can start. Refresh and page exit discard unexported data. Live camera verification and recorder overhead measurement remain pending.

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
