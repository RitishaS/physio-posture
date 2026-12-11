# Phase 0 live testing protocol

- **Project** — AI-Based Physiotherapy Posture and Movement Assessment System
- **Phase** — Phase 0, Proof of Concept
- **Document status** — Step 10P.5 protocol reconciled for recorder implementation. Clinical acceptance criteria, live execution, and Gate 0 approval remain pending.

## Purpose and scope

Evaluate live webcam performance, overlay reliability, experimental joint angle agreement, camera recovery, and network privacy. The prototype measures geometric included angles at six joints and tracks one person. These tests assess technical feasibility. Clinical ROM interpretation, diagnostic use, and clinical accuracy claims are outside this protocol.

### Previously verified baseline

The project baseline records 114 automated tests passing across 8 files, production builds passing on both computers, camera-off Chrome GPU initialization and switching for Full and Lite, camera-off CSP blocking of MediaPipe telemetry, and a basic visual check of the neck overlay. The client ROM reference is recorded in commit `ac2b8bb`. The tables below cover new live tests and remain unfilled.

## Setup and test environment

Complete one environment record per distinct setup. Copy it when the machine, browser, camera, serving mode, or other material conditions change. Mark every test **Not Run**, **Pass**, **Fail**, **Blocked**, or **Inconclusive**. Use **Blocked** when a prerequisite prevents execution and **Inconclusive** when execution yields insufficient evidence. Record the reason, retain the original result, and add a new row for each retest.

| Environment field | Recorded value |
|---|---|
| Environment ID, test date, time zone | |
| Tester and anonymized volunteer ID(s) | |
| Tested Git commit and working-tree status | |
| OS, CPU, GPU, RAM, and power mode | |
| Browser and exact version | |
| Vite mode, origin, and DevTools state | |
| Installed MediaPipe SDK version and model SHA-256 hashes | |
| Webcam model, connection, and actual delivered frame dimensions | |
| Camera frame rate, if reported by the track | |
| Camera distance, height, tilt, volunteer orientation, and measurement plane | |
| Lighting, background, and relevant browser extensions or other running workloads | |
| Reference instrument or method, operator, calibration, and resolution | |
| Private evidence location and access authorization | |

### Prerequisites

- [ ] Confirm a working webcam and a supported browser. Record the actual browser version and use localhost or an approved secure origin.
- [ ] Verify that the checkout is the latest applicable prototype version and record the commit. If the working tree is modified, record the differences that affect reproducibility.
- [ ] Confirm the local Full and Lite model assets and verify their SHA-256 hashes against the [POC README](../poc/README.md).
- [ ] Confirm the local WASM loaders and binaries are present under `poc/public/mediapipe/wasm/`.
- [ ] Obtain consent from non-patient volunteers and assign anonymous IDs before testing.
- [ ] Clear the test space, provide adequate lighting, position the camera securely, and confirm that the relevant landmarks are visible for the baseline view.
- [ ] Agree with the physiotherapist on safe movements, measurement setup, and an appropriate independent reference instrument or method before collecting quantitative pairs.
- [ ] Confirm DevTools and an approved private evidence location are available.

Use comfortable ranges and a stable position or support where needed. Stop a case if the volunteer reports discomfort or feels unstable. Record skipped cases and reasons.

From `poc/`, run `npm.cmd run dev` for development. For production preview, run `npm.cmd run build` followed by `npm.cmd run preview`. Use the printed origins. Record the intrinsic video dimensions from the preview element's `videoWidth` and `videoHeight` after capture starts, using read-only DevTools inspection. The app requests an ideal 1280 × 720, and the camera may negotiate another resolution.

## Step 10P.5 — Original study crosswalk

The **49 baseline cases/trials remain unchanged**: 6 performance, 14 skeleton and neck, 8 joint-angle, 13 camera lifecycle, and 8 privacy. Repeats, view variants, and supplemental evidence runs use the existing case ID and a unique trial ID. They do not change the baseline count. Enroll **3–5 consenting non-patient volunteers** and plan **at least eight clinician-approved movement cases**. Approval of substitutions, positioning, testing limits, reference methods, and clinical acceptance criteria remains pending.

| Original Phase 0 evidence | Where to collect it and what remains open |
|---|---|
| Relaxed standing, front view, apparent shoulder and hip height differences | Use B01 and the standing feasibility procedure below. The POC can show alignment visually. Quantitative height differences need a separately approved measurement and reference, so do not report them from the current POC. |
| Shoulder abduction and flexion during comfortable elevation | Use B02 and C03/C04 alongside neutral C01/C02. Record separate front and side conditions as approved. Compare equivalent included angles. Original target positions are optional only if comfortable and approved. |
| Comfortable squat | Use B04 for a distinct squat repeat if approved, with a side view and independent knee-angle reference when equivalent. C07/C08 supported knee bends alone do not establish squat feasibility. Record any substitution explicitly. |
| Bent-knee single-leg raise and Tree pose | If approved, record separate supported repeats under B04 (bent knee) and B01 (static balance variant). Record view, support, visibility, and any equivalent reference. Neutral standing is not evidence of Tree pose. Defer any unsafe or unapproved pose and seek approval for a substitute. |
| Ankle up/down tracking and Bridge or lying posture | Use separate B10 feasibility repeats for foot visibility and safely positioned recumbent tracking if approved. Check overlay coverage only. No ankle or clinical recumbent angle is implemented. Record blocked cases and any approved substitutions. |
| Three-second holds, middle-second readings, jitter and unusable frames | Use the timed hold and analysis procedure below for approved C cases and any paired repeats. Retain unavailability reasons and separately report low visibility where observable. |
| Full/Lite on the target laptop, foreground and background, GPU/CPU where available | Keep A01–A06 as the matched 30-second trials. Add separate matched 60-second repeats under those IDs for the original timing evidence. Record checkpoints at 10, 30 and 60 seconds. Run background-tab repeats separately and document throttling. Record the actual delegate. If the alternate delegate cannot be exercised using supported controls, mark that comparison Blocked. |
| Gate 0 evidence and confidentiality | Retain 10D and 10E. Summarize device and webcam, Full/Lite results, movement comparisons and limitations, unavailable observations, and the proposed feasible, experimental, or deferred entries. Keep raw trial files in approved private storage. Any missing or substituted original evidence must be disclosed and reviewed before Gate 0. |

Original sources: [Master Plan Part 1](<original-reference/Prototype and Development Master Plan.pdf>) §1, pp. 1–2, and [Master Plan Part 2](<original-reference/Prototype and Development Master Plan – Part 2 (Sections 3 to 12).pdf>) §§4.3–4.7, pp. 8–14. This reconciliation implements the planning direction in [D09](architecture-decisions.md#d09--phase-0-testing-requirements) and [10P.5](release-oriented-master-plan.md#6-remaining-phase-0-execution-plan). It neither records results nor approves substitutions.

### Basic Standing and Sitting feasibility

Run the B01 baseline standing case and a separately labelled ordinary chair-sitting repeat under B01. Use a stable chair and document seat, foot and arm support, camera view and height, distance, lighting, and which landmarks the chair or body obscures. Check head, shoulder, trunk and visible lower-body alignment visually, whether the neck overlay appears when its inputs are eligible, whether existing geometric outputs are available, and whether the overlay clears and recovers on a fresh pose. Record blocked or inconclusive views. This is visibility and workflow evidence for S01/S02. Do not add clinical angles, posture scores, or a butterfly-style sitting protocol.

## Local CSV recording specification for 10P.6

Use one CSV per explicitly started trial. Keep the test ID separate from the unique trial ID so repeats remain traceable. Freeze the pseudonymous volunteer code, approved movement case, camera view, selected model, actual delegate, and measurement method at start. Keep camera setup, reference instrument, checkpoints, and case notes in the existing trial log, joined by trial ID. Do not record free-text patient identifiers or any raw landmarks, video, or images in the CSV.

### Fixed CSV columns and row semantics

| Column | Value and units |
|---|---|
| `record_type` | `frame`, `measurement`, or `trial_end` |
| `trial_id`, `test_id`, `volunteer_code` | Unique pseudonymous trial code, existing 10A–10E case ID, and pseudonymous volunteer code. Use controlled, spreadsheet-safe identifiers without names or other identifying details |
| `elapsed_ms`, `frame_id` | Monotonic elapsed milliseconds from Start Recording. For frames, use successful inference completion time and a trial-local increasing frame number. Measurement rows use the same time and frame number. The end row gives the observed duration and has no frame ID |
| `movement_case`, `camera_view` | Approved coded movement or sequence and anatomical view. Use an explicit `not_applicable` code where no view applies |
| `model`, `delegate`, `measurement_method` | `full` or `lite`, actual `GPU` or `CPU`, and `image` or `world` |
| `joint_id`, `angle_deg` | Stable left/right shoulder, elbow, or knee identifier and finite geometric included angle in degrees on measurement rows only. Leave angle blank when unavailable. Numeric zero remains valid |
| `quality_status`, `unavailable_reason` | Frame rows distinguish `pose` and `no_pose`. Measurement rows use `available` or `unavailable` with a coded reason for unavailable values, including `no_pose`, existing quality/calculation failure codes, or missing world landmarks as applicable |
| `minimum_landmark_visibility` | Finite minimum source visibility for the joint when known, including known below-filter values. Blank where unavailable and on rows without a joint. Preserve the existing experimental filter and reason; this column adds no clinical threshold |
| `inference_duration_ms` | Finite, nonnegative duration immediately around the successful `detectForVideo()` call on frame rows only. Leave blank if unusable. No overlay, export, or measurement processing time |
| `stop_reason` | Coded termination reason on the `trial_end` row only, such as `manual`, `camera_stopped`, `camera_disconnected`, `configuration_changed`, `inference_error`, `duration_limit`, or `row_limit` |

Write a `frame` row for **every distinct successfully processed frame** during the trial, including an inference that returns no pose. Use exactly one inference duration per frame. Frames never processed and failed inference attempts do not count as completed calls. Log failure or capture gaps through the terminal reason or trial notes. Do not invent missing frame rows.

Sample measurements at a **maximum of 10 Hz**, preserving the original recorder cadence. For each 100 ms interval beginning at elapsed time zero, use the first completed inference if one exists. Write six joint rows for that frame, including six unavailable rows on a sampled no-pose frame. Intervals without a completed inference have no measurement rows. Use current-frame geometry and quality even when the UI has throttled or retained a previous display value. Never read the displayed text or duplicate a measurement to fill a gap. Unavailable angle, unknown visibility, and invalid timing fields stay blank. Populate the unavailable reason where it applies.

### Start, stop, bounds, export, and cleanup

1. **Start explicitly.** Require a ready model with a known delegate, a running camera, and valid trial metadata. Apply any warm-up before start. Reset the monotonic clock, frame counter, sampling state, and buffer. Only one trial can record at a time. An existing stopped trial must be discarded explicitly before another starts.
2. **Stop explicitly or on a boundary.** Stop on user action, camera stop or disconnect, model/delegate/method/view or trial-context change, inference failure, or the recording limit. Do not silently resume after recovery. Preserve a stopped partial trial for optional export and label why it ended. No-pose results with the camera and detector running remain part of the same trial. Background the tab only for the separately labelled comparison. Scheduled gaps remain elapsed time.
3. **Bound browser memory.** Stop at **180 seconds or 30,000 data rows, whichever comes first**. These are engineering safety limits. Reserve one row for `trial_end` and check capacity before appending an entire frame and its associated joint rows. At the limit, retain existing rows, signal the stop, and mark the run incomplete if its planned window was shortened. Keep only one trial's scalar data and controlled identifiers in memory. Do not retain capture buffers.
4. **Export locally and on request.** Freeze the observations at stop. Export a UTF-8 comma-separated file with a stable header in the order above, proper CSV escaping, decimal points, blank unavailable numeric cells, and one final `trial_end` row. Use a pseudonymous trial ID in the filename. Exclude formula-like free text and prohibit automatic download, network upload, or persistent browser cache/storage of recordings. Exporting does not restart the recorder.
5. **Clean up.** Revoke temporary download URLs after use. Clear the in-memory trial on explicit discard or page exit and release recording hooks on teardown. A page close or refresh can discard an unexported trial. Record that limitation in the trial log. Keep any exported evidence in the approved private location and leave it out of Git.

## Trial analysis and evidence reporting

- **Comparable windows.** Join observations by trial and frame ID. Mark hold onset in the trial log against elapsed recording time. For the original three-second comfortable hold, use the middle second as the prespecified analysis window. Document any approved adaptation. Keep foreground and background, model, delegate, method, view, and capture conditions separate. Report incomplete or interrupted runs with their reason and observed duration.
- **Mean absolute error (MAE).** For each eligible hold and target joint, take the median of available sampled angles in the specified window. Pair that hold estimate with the independent reading from the same hold and equivalent geometry. Calculate `sum(abs(prototype − reference)) / valid paired holds`. Report the valid and attempted hold counts, unavailable reasons, and group by movement, side, method, model and delegate as applicable. Do not treat each frame as an independent reference pair.
- **Measurement jitter.** For each stationary hold and joint, calculate the range `maximum − minimum` of available samples in the same prespecified window. Report the sample count and summarize hold-level jitter separately by condition. With fewer than two valid samples, report jitter as unavailable. Exclude movement transitions and document unstable holds.
- **Unusable-frame rate.** For the target joint and measurement window, divide sampled frames with an unavailable joint row, including sampled no-pose frames, by all sampled frames for that joint. Report numerator, denominator, and reasons. Separately report no-pose rate from all completed frame rows and the visibility-below-0.5 fraction among sampled target-joint rows with known visibility for comparison with the original study. Show the unknown-visibility count. The historical 0.5 figure is a descriptive reporting cutoff, not a replacement for the current experimental filter or an acceptance threshold. A zero denominator produces unavailable.
- **Whole-trial inference FPS.** Divide completed frame rows, including no-pose, by the active recording duration in seconds from `trial_end`. Use the elapsed window including capture or scheduling gaps. For checkpoint or subwindow FPS, count frames within that window and divide by its elapsed seconds using a consistent half-open interval. Report incomplete trials separately. These measures represent completed inference throughput, not the camera's delivered frame rate.
- **Whole-trial inference duration.** From frame rows only, count valid durations and report arithmetic mean, median, and nearest-rank P95 (the sorted observation at one-based rank `ceil(0.95 × n)`). With even sample counts, median is the mean of the middle pair. Report exclusions and sample count. With no valid durations, report the statistics as unavailable. Measurement rows are excluded.
- **UI diagnostics.** Keep the current rolling latency summary of up to 120 valid inference durations and recent-window FPS as separate observations. At planned checkpoints, label them as UI readings. Whole-trial and subwindow statistics must come from the corresponding frame rows and elapsed window.

Clinical tolerances, error limits, jitter and unusable-rate acceptance criteria, and feasibility classifications require physiotherapist approval. Keep Gate 0 pending until actual validation, the final feasibility report, and required sign-offs are complete.

## Step 10A — Full versus Lite performance

Use one computer, browser, webcam, actual resolution, volunteer, lighting setup, and camera distance. Keep the power mode, browser viewport, DevTools state, and measurement method fixed. Record the actual GPU or CPU delegate shown beside the ready model. Compare only runs with matching delegates and capture conditions. Report unmatched runs separately.

1. Rehearse a 30-second sequence at an easy, repeatable pace. Use six five-second blocks for neutral standing, raising and lowering the left arm, raising and lowering the right arm, left elbow bending, right elbow bending, and comfortable supported knee bending if approved. Agree on any substitution before the first run and repeat it for both models. Use the same verbal cues and timing. Live repeats use comparable movements, with natural differences between frames.
2. Stop the camera between trials. Select the next variant, wait for **Model ready**, and start the camera. Give it the same **10-second warm-up** with the volunteer visible before starting the **30-second observation period**. These timings are test design choices.
3. Alternate order where practical. The proposed sequence is Full, Lite, Full, Lite, Full, Lite. Record the actual order and pauses. If conditions change or a run resets during observation, retain that row with an explanation and repeat separately.
4. Record the UI's Detection FPS, completed-call count, latency sample count, mean, median, and P95 at the end of the interval before stopping. Record the completed-call count and elapsed time at both interval boundaries if estimating interval throughput. Divide the count difference by elapsed seconds and label it separately from the displayed FPS. UI updates are periodic, so note boundary-reading uncertainty.
5. Count visible tracking interruptions and record the affected block, approximate duration, and whether the requested joint angle was available for each movement block. Record unavailable statistics as unavailable, with a reason. The UI's latency metrics summarize up to the most recent 120 valid inference durations, which can include warm-up samples. They exclude rendering and initialization and do not represent the whole session. Displayed FPS comes from a recent completed-call window. The report should compare the observed results without presuming a winner.

| Test ID | Planned model and trial | Actual model and delegate | Resolution | Observation s | UI FPS | Interval throughput, if measured | Mean ms | Median ms | P95 ms | Samples | Interruptions | Joint angle availability | Expected behavior | Actual behavior | Evidence reference | Status | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A01 | Full 1 | | | | | | | | | | | | Completes the matched observation | | | Not Run | |
| A02 | Lite 1 | | | | | | | | | | | | Completes the matched observation | | | Not Run | |
| A03 | Full 2 | | | | | | | | | | | | Completes the matched observation | | | Not Run | |
| A04 | Lite 2 | | | | | | | | | | | | Completes the matched observation | | | Not Run | |
| A05 | Full 3 | | | | | | | | | | | | Completes the matched observation | | | Not Run | |
| A06 | Lite 3 | | | | | | | | | | | | Completes the matched observation | | | Not Run | |

## Step 10B — Skeleton and neck reliability

Start from the documented baseline camera position, change only the factor named in each case, and return to baseline between cases. For each model, hold static poses for about five seconds and repeat comfortable movements twice. Copy the result rows for the second model and for any planned distance or orientation repeat. Record the model, visibility, affected landmark region, visible jitter, apparent incorrect connections, time or sequence point of any dropout, and whether the overlay cleared and recovered.

The custom neck line is an estimated visual connection from the ear midpoint to the shoulder midpoint. It provides no anatomical cervical spine measurement. It uses landmarks from the same frame and requires all four source points to satisfy the renderer's checks. Side views, head rotation, perspective, and occlusion can shift or remove the line. The model may still estimate an occluded point with sufficient visibility to draw it.

| Test ID | Case | Model and setup | Expected behavior | Actual behavior | Evidence reference | Status | Notes |
|---|---|---|---|---|---|---|---|
| B01 | Neutral standing | | Skeleton aligns with the visible body and the line joins the projected centers when eligible | | | Not Run | |
| B02 | Arm elevation | | Shoulder and arm strokes follow movement | | | Not Run | |
| B03 | Elbow bending | | Upper-arm and forearm strokes follow movement | | | Not Run | |
| B04 | Knee bending | | Thigh and lower-leg strokes follow movement | | | Not Run | |
| B05 | Head rotation | | Head-to-shoulder line follows current eligible points or clears | | | Not Run | |
| B06 | Comfortable forward head bending | | Line follows current eligible points or clears | | | Not Run | |
| B07 | Sideways head tilt | | Line follows current eligible points or clears | | | Not Run | |
| B08 | Body rotation | | Overlay uses current pose, with any projected shifts or dropouts recorded | | | Not Run | |
| B09 | Nearer and farther camera distances | | Overlay aligns where tracking remains available. Record each distance | | | Not Run | |
| B10 | Partial body visibility | | Unavailable features clear as their inputs become invalid | | | Not Run | |
| B11 | Occlude one ear, then one shoulder | | Line is omitted if any required source point fails validation | | | Not Run | |
| B12 | Leave and re-enter frame | | Overlay clears on no-pose result and recovers from fresh detection | | | Not Run | |
| B13 | Consenting background person enters and exits | | App displays at most one pose. Record any subject switch or misalignment | | | Not Run | |
| B14 | Full → Lite → Full while live | | Overlay clears between models and returns from fresh frames | | | Not Run | |

## Step 10C — Experimental joint angle accuracy

Proposed pilot cohort is **3–5 consenting non-patient volunteers**. Use the eight position cases below, subject to physiotherapist approval and individual feasibility. Plan three independent repetitions per condition, returning to a comfortable starting position between repeats. Record any approved protocol deviation. Perform separate 2D Image and 3D World evaluations. Record the model for every pair and repeat on both models where feasible. Summarize each model, method, joint, and side separately.

1. Agree on a repeatable position and camera setup for each joint. For 2D, align the camera perpendicular to the intended plane of the three landmarks and use an independent reference that represents the same projected angle. For 3D, use an independent method that measures the corresponding spatial included angle. If an equivalent 3D reference is unavailable, mark quantitative comparison **Blocked** while recording 3D availability separately.
2. Use the same three anatomical points and included-angle convention in both readings. The app measures the angle at the middle point. The shoulder uses hip–shoulder–elbow on the same side, the elbow uses shoulder–elbow–wrist, and the knee uses hip–knee–ankle. The 2D method accounts for intrinsic image width and height. The 3D method uses world landmarks and does not substitute a 2D angle when world data is unavailable.
3. Hold a stable, comfortable position while the reference operator and prototype tester obtain a pair in the same hold. Record trial number, the displayed measurement and quality state or minimum visibility if shown, and reference instrument resolution. Record any movement, occlusion, reading delay, or mismatch in the anatomical definition. Avoid parallax in the independent reading. Mark pairs invalid if the definitions cannot be matched or readings cannot be paired reliably.
4. **Absolute error (°)** = |prototype angle − reference angle|. **MAE (°)** = sum of absolute errors ÷ number of valid paired measurements. Report the valid pair count and attempted count, with unavailable and invalid pairs tallied separately by reason. Leave error and MAE unavailable when there is no valid pair. An unavailable value is never zero.
5. Acceptable measurement error, protocol details, and interpretation require physiotherapist approval. Do not compare raw included angles to [client clinical ROM reference limits](client-rom-reference-values.md). The values and movement cases here provide a feasibility protocol without clinical pass thresholds.

| Test ID | Planned position | Body side | Expected behavior | Actual behavior | Evidence reference | Status | Notes |
|---|---|---|---|---|---|---|---|
| C01 | Arm comfortably at side, shoulder angle | Left | Equivalent geometric pair where measurable | | | Not Run | |
| C02 | Arm comfortably at side, shoulder angle | Right | Equivalent geometric pair where measurable | | | Not Run | |
| C03 | Comfortable arm elevation, shoulder angle | Left | Equivalent geometric pair where measurable | | | Not Run | |
| C04 | Comfortable arm elevation, shoulder angle | Right | Equivalent geometric pair where measurable | | | Not Run | |
| C05 | Comfortable elbow bend | Left | Equivalent geometric pair where measurable | | | Not Run | |
| C06 | Comfortable elbow bend | Right | Equivalent geometric pair where measurable | | | Not Run | |
| C07 | Comfortable supported knee bend | Left | Equivalent geometric pair where measurable | | | Not Run | |
| C08 | Comfortable supported knee bend | Right | Equivalent geometric pair where measurable | | | Not Run | |

**Angle accuracy recording template.** Copy one row per case, model, method, hold, and volunteer. Use the notes for unavailable or invalid readings.

| Test ID | Volunteer ID | Movement | Side | Model | 2D or 3D method | Trial | Reference angle ° | Prototype angle ° | Absolute error ° | Measurement quality or unavailability reason | Expected behavior | Actual behavior | Evidence reference | Status | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | | | | | | Not Run | |

## Step 10D — Camera lifecycle and recovery

Use a webcam that can be safely disconnected and reconnected. Run each case from the stated condition and restore camera availability and permissions before the next case. Record browser camera-use indicators and the UI state. If resource release cannot be observed directly, record the available evidence and its limits. After a stop, disconnect, or model change, check for stale skeleton, neck line, angles, quality markers, and performance statistics. During loss of pose with a live stream, the detector can still process frames and report performance, while pose-dependent results should clear.

| Test ID | Case | Expected behavior | Actual behavior | Evidence reference | Status | Notes |
|---|---|---|---|---|---|---|
| D01 | Deny permission when starting the camera | Clear error, no live preview or inferred measurements, retry available | | | Not Run | |
| D02 | Start with webcam unavailable | Clear error with no stale preview, retry available after recovery | | | Not Run | |
| D03 | Allow permission and start camera | Preview becomes live and outputs appear after valid frames | | | Not Run | |
| D04 | Manually stop during live inference | Capture indicator clears and overlay, measurements, quality, and statistics reset | | | Not Run | |
| D05 | Restart after manual stop | New stream starts and fresh inference repopulates values | | | Not Run | |
| D06 | Disconnect webcam unexpectedly during inference, then repeat while a model is loading | Preview detaches, live results clear, and the UI reports disconnection and allows restart | | | Not Run | |
| D07 | Reconnect webcam and select Start Camera | Preview and inference resume from a new stream | | | Not Run | |
| D08 | Switch Full → Lite → Full during live inference | Preview remains live when the stream is healthy. Old results clear and fresh results return | | | Not Run | |
| D09 | Rapidly alternate the model selector while live | Final selection matches ready model and fresh outputs | | | Not Run | |
| D10 | Leave the frame with camera running | Skeleton, neck line, angles, and quality clear once no pose is detected. Inference statistics may continue | | | Not Run | |
| D11 | Re-enter the frame | New outputs appear only when pose tracking resumes | | | Not Run | |
| D12 | Refresh during active capture | Old stream releases. Reload defaults to camera off and requires a new start | | | Not Run | |
| D13 | Close the tab during active capture | Browser capture indicator clears for the closed tab. A reopened page starts with camera off | | | Not Run | |

## Step 10E — Live privacy verification

Run the full sequence separately on **Vite development** and **production preview** with a consenting non-patient volunteer. Use the actual origins and record them.

1. **Development** — Start `npm.cmd run dev`. In a fresh test tab, open DevTools before navigation, enable **Preserve log**, and navigate to the localhost origin. Use an isolated or clean test profile to minimize unrelated traffic. Disable cache during the cold-start capture and restore the setting afterward.
2. **Production preview** — Build before testing and start `npm.cmd run preview`. Use a separate fresh tab and DevTools capture. Repeat the cold-start procedure on the preview origin.
3. On each origin, inspect the top-level document's response for the enforced `Content-Security-Policy: connect-src 'self'` header. Confirm that a successful fresh document response carries the header. Keep DevTools request blocking off. Keep the camera off during cold Full initialization and confirm the model and WASM requests are same-origin.
4. Start live inference, verify that pose and joint outputs are produced, and keep Full active for **at least 75 seconds** after readiness and capture start. Switch to Lite, wait for readiness, and repeat the sustained observation. Switch back to Full. Record the timestamps and actual delegates. Check Console for the CSP refusal for `https://odml.pa.googleapis.com/v1/log` and correlate it with Network observations. Note requests stopped before appearing in Network, retries, errors, and any unrelated browser traffic. A missing telemetry attempt provides no direct evidence of an enforced block and should be recorded as inconclusive for that check.
5. While retaining the capture, stop the camera, restart it, and disconnect it during live inference. Verify that pose inference worked under the enforced policy, that same-origin models and WASM loaded, and that no unauthorized request succeeded in the observed window. Inspect observable destinations and request types for evidence of frame or measurement uploads. Check the app's page-owned browser storage in DevTools before and after the run for retained media or patient data, distinguishing static asset caching and browser permission state from app data. Record the inspection limits and any unexpected persistence.
6. Test page close separately after restoring capture. Preserved logs in DevTools can be lost when the inspected tab closes. If available and approved, use an independent browser network observer or managed egress log that remains open across tab close. Capture only the metadata needed for the check. If the observation ends with the tab, mark the close window **Inconclusive** and record the blind spot. Confirm the browser's camera-use indicator separately.

The CSP controls script-initiated connections within the page and permits same-origin requests. A bounded capture supports claims about the recorded window. It cannot demonstrate complete privacy, offline operation, or regulatory compliance. Configure an equivalent enforced CSP response header on the eventual production host or reverse proxy, check fresh and cached navigations, and repeat the live verification there. Vite preview headers apply to Vite preview.

| Test ID | Environment | Case | Expected behavior | Actual behavior | Evidence reference | Status | Notes |
|---|---|---|---|---|---|---|---|
| E01 | Development | Fresh document and cold model/WASM requests | Enforced CSP and successful same-origin loads | | | Not Run | |
| E02 | Development | Sustained Full and Lite, then switch back | Live inference continues. Attempted SDK telemetry is refused by CSP and no unauthorized destination succeeds | | | Not Run | |
| E03 | Development | Stop, restart, disconnect, and storage review | No unauthorized successful request or retained camera media observed | | | Not Run | |
| E04 | Development | Close live tab with independent observation | No unauthorized successful request observed through the close window | | | Not Run | |
| E05 | Preview | Fresh document and cold model/WASM requests | Enforced CSP and successful same-origin loads | | | Not Run | |
| E06 | Preview | Sustained Full and Lite, then switch back | Live inference continues. Attempted SDK telemetry is refused by CSP and no unauthorized destination succeeds | | | Not Run | |
| E07 | Preview | Stop, restart, disconnect, and storage review | No unauthorized successful request or retained camera media observed | | | Not Run | |
| E08 | Preview | Close live tab with independent observation | No unauthorized successful request observed through the close window | | | Not Run | |

## Evidence and privacy rules

- Obtain consent before testing. Use anonymized IDs and exclude real patients from Phase 0 validation.
- Collect only evidence needed to reproduce the result. Prefer timestamped notes, measurement readings, and redacted network metadata. Keep permitted evidence in an approved private location.
- Never store or upload raw patient video. Do not record volunteer video for this protocol. Collect a small JPEG snapshot only if expressly authorized under the project's evidence policy. Do not commit identifiable volunteer screenshots or recordings to GitHub.
- Remove credentials, request bodies, personal details, and unrelated traffic from any network evidence retained. Document incomplete captures and other limitations alongside the affected result.

### Bugs and observations template

| Finding ID | Related test ID | Environment and commit | Reproduction steps | Expected behavior | Actual behavior | Evidence reference | Status | Notes |
|---|---|---|---|---|---|---|---|---|
| | | | | | | | Not Run | |

## Phase 0 exit criteria

**Gate 0 status** — Pending.

- [ ] Complete planned live testing or document blocked and inconclusive cases with follow-up.
- [ ] Record actual results, evidence references, and limitations for all five categories.
- [ ] Review joint angle agreement, unavailable measurements, and reference-method alignment with the physiotherapist.
- [ ] Review unresolved technical issues and their effect on feasibility.
- [ ] Complete live privacy verification and document deployment CSP requirements.
- [ ] Prepare the Phase 0 feasibility report.
- [ ] Obtain client review and approval before Phase 1.
