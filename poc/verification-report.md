# Physio AI prototype verification report

**Date** 15 December 2026 (India Standard Time)
**Scope** `poc/` at commit `19646260b02b11a5d5465b5b4dcd0ee5d8e0ae3e`, served locally by Vite 8.4.2 and checked in Chrome on Windows.

**Shoulder Height Difference readiness: pending verification.** The prototype loaded both MediaPipe models and the tester confirmed that the live preview started. The tester did not report the live landmark count, shoulder alignment or stability, or overlay recovery. No live CSV was available for inspection. Those gaps prevent a readiness sign-off.

## Results and evidence

| Check | Result | Evidence |
| --- | --- | --- |
| Project structure and assets | Pass | Both local model files matched the sizes and SHA-256 hashes in the [prototype README](README.md). The page, both model files, and both WASM binaries returned HTTP 200 from the local Vite server. |
| Browser startup and model switch | Pass | With the camera off, Chrome displayed **Model ready (GPU)** on Full, Lite, and Full again. The page showed **Waiting for camera** and **Landmarks: 0**. |
| Webcam startup | Pass, tester-reported | The tester confirmed the preview was running after selecting **Start Camera**. The actual camera resolution, capture indicators, and stop behavior were not reported. |
| Live landmark alignment and stability | Unverified | The tester received checks for the landmark count, both shoulder points during a static hold and arm movement, and overlay clearing and recovery when leaving and re-entering the frame. No observations were reported for these checks. |
| Automated recording and export | Pass with simulated input | All 48 tests in the [app suite](src/App.test.tsx) and [recorder suite](src/trialRecorder.test.ts) passed on rerun. They cover same-frame joint samples, no-pose rows, trial boundaries, and the local Blob download. These tests use controlled inputs. |
| Live webcam CSV | Unverified | No exported file or on-screen counts were supplied. The file's frame counts, sampling cadence, joint values, and terminal row remain unverified end to end. |
| TypeScript and full test suite | Partial pass | Both TypeScript configurations passed. Vitest reported 232 passes and one failure. The [canvas integration test](src/postureVisualization.integration.test.tsx) could not complete because headless Edge, and then Chrome on retry, exited with GPU process errors. The browser did not return an assertion result. |
| Lint | Fail at project scope | Linting `src/` completed with four warnings and zero errors. Project-wide lint misidentified two `GLctx.useProgram` calls in bundled MediaPipe JavaScript as React hooks. The runtime file at the tested commit was `public/mediapipe/wasm/vision_wasm_internal.js`. |

## Issues and limitations

- Project-wide lint needs to exclude bundled MediaPipe JavaScript or otherwise account for it if a clean lint command is required. The headless canvas test needs a browser environment where it can run to completion. Interactive Chrome startup worked, and the headless failure leaves the canvas test unresolved.
- The UI can enable recording while the camera and model are ready but inference is still waiting for usable frames. If the trial stops with zero completed inferences, export is disabled. For the live check, confirm that pose detection is active before starting the trial. [Start and export controls](src/App.tsx#L358) · [CSV export guard](src/trialRecorder.ts#L172)
- The CSV records per-frame timing, sampled joint angles and quality flags, and coded trial metadata. Raw landmark coordinates, video, and images are absent from the schema. The exported shoulder joint angles do not provide shoulder height or establish positional accuracy. [CSV specification](../docs/phase-0-live-testing-protocol.md#fixed-csv-columns-and-row-semantics)

## Evidence needed for readiness

1. Complete a front-view standing check and record the observed landmark count, visible alignment and stability of each shoulder, and whether the overlay clears and recovers during a repeat. [Live test protocol](../docs/phase-0-live-testing-protocol.md#step-10b--skeleton-and-neck-reliability)
2. Inspect a local live export against the app's completed-inference and recorded-row counts. Verify increasing frame IDs and elapsed times, six joint rows per sampled 100 ms interval, blank angles and explicit reasons on unavailable rows, and one final `trial_end` row with the expected stop reason. [CSV specification](../docs/phase-0-live-testing-protocol.md#local-csv-recording-specification-for-10p6)
3. Before quantitative Shoulder Height Difference testing, agree with the physiotherapist on the measurement definition, camera setup, and independent reference method. [Protocol prerequisites](../docs/phase-0-live-testing-protocol.md#prerequisites)

No application code was changed during verification.
