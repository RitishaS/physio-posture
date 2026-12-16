# Physio AI project handoff

**Workspace snapshot:** 14 December 2026, branch `sanika-new`, latest commit `1964626` (`feat(frontend): add live camera pose preview`). This handoff includes the working tree as well as the committed code. The working tree contains an optional Standing access-check scaffold and newer Standing planning and test evidence that are absent from the latest commit.

## 1. What the project is for

Physio AI is the **AI-Based Physiotherapy Posture and Movement Assessment System**. The goal is to help a physiotherapist capture, review, and track defined posture or movement measurements using a webcam. The intended workflow starts with a clinician and a patient record, then moves through consent, positioning and camera view, browser-local pose tracking, approved measurements with quality information, clinician review, and saved results for history and reporting. Diagnosis and automated clinical interpretation are outside the application's role.

There are two runnable browser apps today. **`frontend/`** is the clinician-facing app shell. Its patient, login, history, review, and report flows are demos, and its Standing and Sitting webcam previews run actual browser pose inference. **`poc/`** is a standalone engineering proof of concept. It exposes model selection, a more detailed overlay and diagnostics, six experimental geometric joint angles, and a local feasibility-trial CSV recorder. No clinical backend, PostgreSQL schema, or deployment setup exists in this checkout. A live preview does not create an assessment record.

The owner provisionally prioritized **Standing S01** and **ordinary chair-based Sitting S02** for Release 1, starting with one approved Standing view as a narrow end-to-end implementation. The client was reported to be comfortable receiving static posture first. Written release scope, exact indicators and protocol, and clinical acceptance criteria still need supporting records. The broader catalogue contains 43 assessment types: 33 range-of-motion (ROM) types, four static assessments, and six dynamic assessments. The **41 observations in the Standing checklist** are requirements within S01. The **41 assessment types outside the provisional release** and **33 MediaPipe landmarks** are separate counts. [Master plan](docs/release-oriented-master-plan.md) · [Clinical clarifications](docs/client-clinical-clarifications.md) · [Feasibility matrix](docs/movement-feasibility-matrix.md) · [Standing roadmap](tasks1.md)

## 2. Technology and system boundaries

| Area | Running in the repository today | Planned or conditional |
| --- | --- | --- |
| Web UI | React and React DOM 19.3.1, TypeScript 7.0.2, Vite 8.4.2 in the installed checkout, the Vite React plugin, and plain CSS. The main app also uses React Router 7.18.7 and locally bundled Inter via Fontsource. Each app has its own npm manifest and lockfile. | Clinical screens will reuse the same stack. |
| Camera and drawing | Browser `getUserMedia`, a local HTML video element, and Canvas 2D. TypeScript implements geometry, visibility checks, frame scheduling, and resource cleanup. | Versioned setup and calibration, approved guidance, and quality checks per clinical observation. |
| Pose AI | Google MediaPipe `@mediapipe/tasks-vision` **1.3.0**, with local WebAssembly runtime files and Pose Landmarker Float16 revision 1 model files. The main app uses Full. The POC can switch between Full and Lite. Inference is single-person, in `VIDEO` mode, on the browser main thread. Initialization tries GPU and then CPU if GPU creation fails. | The Worker investigation is evidence-dependent. Face Landmarker, Hand Landmarker, extra views or equipment, and additional anatomical tracking are research candidates. |
| Tests | Vitest 5.1.2, React render-to-static-markup tests, pure geometry and state tests, and two custom headless Chromium integration harnesses. The POC also has an Oxlint script. | Backend, authorization, persistence, and clinical validation suites depend on the corresponding features. |
| Clinical service | A frontend-only, opt-in same-origin Standing access probe is in the working tree. | Python, FastAPI, Pydantic, SQLAlchemy, Alembic and PostgreSQL. Planned server responsibilities include access control, structured payload validation and persistence, audited revisions, and authoritative approved scoring if required. |
| Reports and hosting | React HTML report preview for synthetic records. Vite development and preview servers send `Content-Security-Policy: connect-src 'self'`. | Private local snapshot storage during development, private AWS S3 in production, authenticated same-origin delivery preferred. WeasyPrint/Jinja2, Caddy, Docker Compose and Mumbai hosting are documented planning baselines. Production hosting and its policy verification are pending. |

There is no LLM in the app. The pose model estimates body points, and the repository's TypeScript calculates the experimental geometry. Follow `AGENTS.md` for the required stack and boundaries, including no OpenPose or Ultralytics, no Tailwind or UI framework, no committed secrets, PowerShell-compatible commands, and tests for new functionality. Never store or upload video. Keep raw frames and raw landmarks transient and browser-local. The proposed patient workflow permits only authorized structured measurements and separately approved small JPEG snapshots. A browser permission prompt, a demo consent label, and actual clinical consent are separate things. Any medical reference values, interpretation rules, and scoring thresholds require physiotherapist approval. [Project rules](AGENTS.md) · [Architecture decisions D03–D08](docs/architecture-decisions.md#main-decision-register)

## 3. Repository map

```text
physio-posture/
  AGENTS.md                        Project-wide working rules
  README.md                        Overview and main-app quick start
  .env.example                     Optional Standing access-path documentation
  .gitignore                       Excludes local data, local env, .task files and build artifacts
  tasks1.md                        Standing S01 checklist and Phase 0–10 roadmap
  PROJECT_CONTEXT.md               This handoff
  docs/                            Decisions, scope, requirements, feasibility and protocols
    original-reference/           Three historical source PDFs
  frontend/                        Main clinician-facing Vite app
    src/
      main.tsx                      App entry, BrowserRouter, StrictMode and global styles
      app/                          App composition, routes, navigation behavior and route tests
      layouts/                      Shared application shell and outlet
      components/                   Brand and responsive sidebar/navigation
      styles/                       CSS tokens, reset and global styles
      pages/                        Route screens, page styles and integration tests
      features/
        auth/                       Login field checks for the demo form
        demo/                       React Context for transient demo patients and assessments
        dashboard/                  Seeded assessment data and overview/shortcut components
        patients/                   Patient types, seeds, format checks, form/table and consent UI
        assessment/                 Camera, overlay adapter, selector/reducer, demo review and history
  poc/                             Standalone Vite app for local camera and feasibility work
    src/                           Camera UI, recorder, and pose tests
  shared/
    pose/                          Pose runtime, geometry and overlay used by both browser apps
    public/mediapipe/              MediaPipe notices and ignored local Full and Lite models
  storage-local/                   Ignored local directory, including local Vite logs in this workspace
```

The two browser apps have their own `index.html`, `package.json`, lockfile, `vite.config.ts`, and TypeScript configuration. `node_modules/` and `dist/` are generated and ignored. Both apps use the pose modules and public assets in `shared/`. Vite serves MediaPipe's WASM runtime from each app's installed dependency. The Standing API and migrations are documented in the [backend README](backend/README.md). [Frontend Vite config](frontend/vite.config.ts) · [POC Vite config](poc/vite.config.ts)

### Important source modules

| Location | Responsibility |
| --- | --- |
| `frontend/src/app/routes.tsx`, `App.tsx`, `layouts/AppLayout.tsx`, `components/navigation/Sidebar.tsx` | Route tree, demo store provider, common navigation, page titles and focus on route changes. |
| `frontend/src/features/demo/DemoDataProvider.tsx`, `features/dashboard/dashboardData.ts` | In-memory store and eight synthetic patient seeds with twelve synthetic assessments dated relative to startup. Existing assessment seeds contain an ID, patient ID, assessment type and timestamp. |
| `frontend/src/features/patients/patientData.ts`, `patientValidation.ts`, `PatientForm.tsx` | Demo record shape, generated demo IDs, local-date/age and search helpers, input validation and add/edit behavior. |
| `frontend/src/pages/PostureAssessmentPage.tsx`, `features/assessment/AssessmentLayout.tsx` | Mode entry, opt-in Standing access panel, demo patient context, camera workspace, and mock review. |
| `frontend/src/features/assessment/assessmentConfig.ts`, `assessmentState.ts`, `CameraViewSelector.tsx`, `MeasurementSelector.tsx`, `VisualizationControls.tsx` | Candidate options by view, selected measurements, overlay preferences and mode/view UI. |
| `frontend/src/features/assessment/CameraPreview.tsx`, `cameraCapture.ts`, `livePosePreview.ts` | Camera controls and video/canvas, stream lifetime, lazy MediaPipe adapter and overlay configuration. |
| `frontend/src/features/assessment/AssessmentActions.tsx`, `AssessmentReview.tsx`, `assessmentHistory.ts` | Disabled clinical actions, editable demo observation, result placeholders and filtering of synthetic history. |
| `frontend/src/features/assessment/assessmentApi.ts` | Proposed same-origin access response mapping. Working-tree file with its own mocked tests. |
| `poc/src/App.tsx` | Standalone webcam controls, initialization and model choice, visualization mode, quality and performance panels, and trial form. |
| `shared/pose/poseLandmarker.ts`, `poseDetection.ts`, `inferencePerformance.ts` | Model loading/ownership, single-person frame loop, stale-pose handling, FPS and latency sampling. |
| `shared/pose/skeletonRenderer.ts`, `postureVisualization.ts`, `postureDeviation.ts` | Canvas projection and drawing, view-specific landmark/connection rules, and experimental static segment geometry. |
| `shared/pose/jointAngles.ts`, `jointMeasurements.ts`, `measurementQuality.ts`, `trialRecorder.ts` | Included-angle math, per-joint eligibility and live values, and bounded local CSV recording. |

### Documents to read when continuing

| File | What it supplies |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Mandatory development and data rules. |
| [Architecture decisions](docs/architecture-decisions.md) and [short decision log](docs/decisions.md) | Approved project architecture direction, D01–D10, source conflict resolution and recorded pending approvals. Some older implementation notes predate the recorder and main-app camera. |
| [Release-oriented master plan](docs/release-oriented-master-plan.md) | Overall Phases 0–10, Gates 0–4, release scope and delivery dependencies. Treat its baseline status as historical where newer evidence exists. |
| [Standing roadmap](tasks1.md) | Current 41-row S01 checklist and proposed phase-by-phase implementation. File lists in this roadmap describe intended work unless the files exist in source. |
| [Standing feasibility evidence](docs/standing-feasibility-results.md) | Automated baseline, camera-off checks, live evidence gaps and the latest owner-reported Gate 0 handoff. |
| [Phase 0 live test protocol](docs/phase-0-live-testing-protocol.md) | Trial prerequisites, anonymous IDs, CSV schema, performance, tracking, angle, lifecycle and privacy checks, and required evidence. |
| [Movement feasibility matrix](docs/movement-feasibility-matrix.md) | The 43 assessment types, feasibility hypotheses and independent comparison needs. |
| [Clinical clarifications](docs/client-clinical-clarifications.md) and [visual requirements](docs/client-visual-assessment-requirements.md) | Client-reported direction, questions for the physiotherapist, requested overlays and reference comparisons, and proposals for observations and reports. |
| [Client ROM references](docs/client-rom-reference-values.md) | Transcribed client-supplied screenshot values retained for review. Primary-source verification and formal clinical approval remain pending. No application code uses them. |
| [`docs/original-reference/`](docs/original-reference/) | Historical feasibility/architecture study and two master-plan source PDFs. Use the decision register and current source to resolve older proposals and discrepancies. |

## 4. What works in the main app

| Route | Implemented behavior and data source |
| --- | --- |
| `/` | Dashboard shows demo patient and assessment totals, today's count and up to five recent assessments. Totals and rows come from the shared in-memory store. Posture shortcuts and **Add Patient** navigate to the relevant pages. |
| `/login` | Standalone login-looking screen with email format and required password checks, show/hide password and focus/error feedback. Submit performs local validation. There are no accounts, credential requests, sessions or authenticated redirects. App routes are directly accessible. |
| `/patients` | Search the local directory by patient name or ID, view results or an empty state, and open a patient profile or creation form. |
| `/patients/new`, `/patients/:patientId/edit` | Add or edit synthetic entries in memory. Name and valid date of birth are required. Optional contact and email get format checks and free-text fields have length limits. Saving updates the shared store, then opens the profile. The ID and demo consent fields stay stable on edit. Refresh resets the store to the demo seeds. No delete, patient API or durable record is present. |
| `/patients/:patientId` | Shows demographics, age, optional contact and clinical fields, separate **Not recorded** camera/image consent displays, and that patient's seeded history. **Start New Assessment** opens a Standing/Sitting chooser and passes the patient ID via router state. Missing IDs have recovery links. |
| `/assessments` | Illustrated chooser for the two available posture previews. The illustrations are navigation artwork. An approved reference image comparison does not exist. |
| `/assessments/standing`, `/assessments/sitting` | Select a demo patient, manually choose a view, toggle the visualization, and explicitly start or stop a local camera and overlay. Both use the shared workspace. The optional Standing access panel described below changes only the Standing route when configured. |
| `/history`, `/history/:assessmentId` | Filter synthetic assessments by patient name/ID, posture type and inclusive local-calendar dates. Valid results are newest first. Details display fixture metadata. Snapshot, camera view, measurements, and observations are placeholders. Live runs never append to this list. |
| `/reports`, `/reports/:assessmentId` | Reuses the history filter/list and opens a read-only HTML preview from an existing synthetic record. PDF generation, download and print controls are disabled. The preview has placeholders for camera view, snapshot, measurements, quality and observations. |
| Other paths | A not-found screen is rendered inside the application shell. |

**Demo review:** With a demo patient selected, **Preview Demo Review** opens a mock summary for the current view, selected measurement names, and a temporary physiotherapist observation field (up to 2,000 characters). Values and quality are `Unavailable`, there is no snapshot, and the date is `Not recorded`. **Back to Assessment** retains selections and the observation while the draft identity stays the same. Changing patient, mode, view or the selected measurement set resets the observation. Entering review removes the camera workspace, so returning requires starting the preview again. `Capture Snapshot`, `Review Assessment` and `Finalize Assessment` are disabled. Nothing from the review is saved or added to history. [Assessment workspace](frontend/src/features/assessment/AssessmentLayout.tsx) · [Review](frontend/src/features/assessment/AssessmentReview.tsx) · [Actions](frontend/src/features/assessment/AssessmentActions.tsx)

### Standing access boundary in the working tree

- Leave `VITE_STANDING_ACCESS_PATH` unset or empty to use the normal Standing demo with patient selection and webcam. Sitting always uses its demo path.
- With a nonempty value in `frontend/.env.local`, `/assessments/standing` renders a separate status panel in place of the demo workspace. The working tree does not ship an endpoint. `/api/standing-access` is an example used in tests.
- The adapter accepts a same-origin pathname beginning with `/`. It rejects protocol-relative, cross-origin, backslash-containing, query-string and fragment-bearing inputs. It issues a `GET` with same-origin credentials, `no-store` caching, redirect-as-error and an abort signal. It sends no request body, patient ID or camera data. The React effect aborts when the panel goes away or the request is replaced.
- `204` maps to access-check passed with clinical patient selection pending. `401` asks for a current clinician session. `403` shows access denied. Other statuses and invalid paths, redirect or network failures show the service as unavailable and expose a Retry action. A `204` does not open the demo, camera, or clinical workflow. It confirms only the access-probe response.
- The original worktree changes are `.env.example`, the Standing route and page, their route test and `Patients.integration.test.tsx` (wait for the history table and retry temporary-profile cleanup). `assessmentApi.ts`, `assessmentApi.test.ts`, `tasks1.md` and `docs/standing-feasibility-results.md` were untracked when this handoff was prepared. A clone at `1964626` lacks those working-tree changes. [Adapter](frontend/src/features/assessment/assessmentApi.ts) · [Panel](frontend/src/pages/PostureAssessmentPage.tsx) · [Environment template](.env.example)

## 5. Standing Posture Assessment S01

### Camera and pose pipeline

1. Open `/assessments/standing` with the access path unset. Select a synthetic patient or arrive from a patient profile. The assessment starts at Front, with skeleton on, reference and deviation off, mirror off, no measurements selected, and the camera off. Changing patient or mode remounts the workspace and resets its draft.
2. **Start Camera** requests video only with an ideal 1280 × 720 resolution. The browser negotiates the actual dimensions. A local video element receives the stream through `srcObject`. Camera permission requires localhost or a secure HTTPS origin. Pending requests are guarded against double starts. If the operator stops or leaves while a permission request is pending, a stream delivered later is released immediately. The permission dialog is browser-controlled and may need to settle before another request.
3. A live stream triggers a dynamic import of `livePosePreview.ts`. It acquires the Full model, fetches the model and runtime from the app's origin, and uses the shared model session to dispose and serialize initialization. Both apps call the same browser model with `numPoses: 1`. In the main app, status shows model loading, waiting for video, person detected, no person detected, or an error, with the delegate on applicable states. The camera can be live while the model is loading or unavailable.
4. The detector uses `requestVideoFrameCallback` when supported and falls back to `requestAnimationFrame` with frame-count or video-time deduplication. It processes distinct ready frames and supplies strictly increasing timestamps to `detectForVideo`. MediaPipe returns normalized image landmarks (33 when a full pose result is present) and can return estimated 3D world landmarks. The main preview feeds image landmarks to Canvas. It does not consume world coordinates for Standing. The detector takes the first pose. It neither knows the patient's identity nor confirms the intended body orientation.
5. The renderer matches the video content rectangle, including letterboxing, scales for device-pixel ratio, and redraws on resize. Mirroring flips video and projected drawing together. Anatomical left and right remain tied to landmark indices. View changes update the drawing policy on the existing stream. The selection does not turn, reposition, or switch the physical camera.
6. The live pose clears on loss of landmarks, interruption or video emptying. Muted/stalled delivery clears stale output, with a provisional watchdog of 1,500 ms since the last distinct completed inference. A later fresh frame can restore the overlay. Explicit Stop, review entry, patient/mode changes, route exit, and page hide release the preview's resources through stream and effect cleanup. The code handles denied permission, no device, a device that cannot open, disconnection, and model or inference errors. The usual retry for pose failure is to stop and restart the camera after correcting the cause. [Camera lifecycle](frontend/src/features/assessment/cameraCapture.ts) · [Preview adapter](frontend/src/features/assessment/livePosePreview.ts) · [Frame loop](shared/pose/poseDetection.ts) · [Renderer](shared/pose/skeletonRenderer.ts)

### Camera views and drawn landmarks

| UI view | Intended view and code mapping | Static overlay policy | Measurement names offered |
| --- | --- | --- | --- |
| Front | Anterior, `front` | Bilateral markers at ears `7/8`, shoulders `11/12`, hips `23/24`, knees `25/26`, ankles `27/28`. Connects hip–knee–ankle on each side. An eligible head-to-shoulder guide links the ear midpoint to the shoulder midpoint. Eligible shoulder, hip and trunk segments can also be drawn. | Shoulder alignment, hip alignment, trunk inclination |
| Back | Posterior, `back` in the app and `rear` in the shared renderer | Same bilateral policy as Front. Occluded or low-confidence points remove their associated drawing. There is no posterior-only detector or specialist landmark set. | Shoulder alignment, hip alignment, trunk inclination |
| Left Side | Left lateral, `left` → `left_side` | Draws anatomical left ear `7`, shoulder `11`, hip `23`, knee `25`, ankle `27`, connecting ear–shoulder and hip–knee–ankle. Only the trunk segment has a static alignment guide here. Its current calculation still needs both shoulders and hips. | Trunk inclination |
| Right Side | Right lateral, `right` → `right_side` | Right counterparts `8`, `12`, `24`, `26`, `28` with the corresponding connections. The same bilateral dependency applies to trunk. | Trunk inclination |

The checklist requires anterior, lateral and posterior view families. Whether one specified lateral side or both sides must be captured is a clinical protocol decision. The four UI choices work as manual display settings. They do not represent stored captures or support for simultaneous multi-view measurement. The static marker filter is provisional visibility `0.50` with finite in-frame coordinates. Alignment geometry additionally uses the measurement filter of `0.70` for both points in a required pair. Visibility is a model quality signal. It does not establish anatomical correctness or clinical acceptance. [View policy](shared/pose/postureVisualization.ts) · [Quality filter](shared/pose/measurementQuality.ts)

### Exactly what the static overlay calculates

The first step converts normalized coordinate differences to differences in intrinsic video pixels. For two points, `dx = abs((x2 - x1) * videoWidth)` and `dy = abs((y2 - y1) * videoHeight)`. This corrects unequal image-axis scales. It provides neither physical scale nor camera calibration. The code rejects missing or low-visibility points, non-finite or out-of-frame inputs, invalid dimensions, and effectively coincident endpoints.

| Prototype quantity | Endpoints and computation |
| --- | --- |
| Shoulder alignment tilt | Join `11` and `12`. Guide is image-horizontal through their midpoint. Unsigned tilt is `atan2(dy, dx) × 180 / π`. |
| Hip alignment tilt | Join `23` and `24`. Same unsigned angle and midpoint reference. These are estimated hip points, without direct ASIS or PSIS localization. |
| Trunk inclination | Join the midpoint of `23/24` to the midpoint of `11/12`. Guide is image-vertical through the hip midpoint. Unsigned deviation is `atan2(dx, dy) × 180 / π`. Both bilateral pairs must pass, even on a lateral view that shows only one side's markers. |

In the static renderer, the skeleton and eligible alignment segments are purple, reference guides are green, and the deviation toggle draws eligible detected segments in red in place of the purple stroke. Red indicates the display layer. The code can draw red at **zero** tilt and can show reference/deviation layers with skeleton toggled off. Static modes draw lines and markers with no numeric angle labels or angle arcs. The code computes transient frame geometry inside the renderer. It exposes no selected per-observation values in the main workspace or demo review. The checkboxes and **Select all**/**Clear** change UI state and the demo review rows only. Switching views prunes selections that no longer apply. No signed direction, hold averaging, report value, or clinically approved normal range comes from this code. [Static geometry](shared/pose/postureDeviation.ts) · [Static renderer](shared/pose/skeletonRenderer.ts) · [Assessment state](frontend/src/features/assessment/assessmentState.ts)

### Standing requirements still awaiting implementation

The latest requirements record in `tasks1.md` has the following coverage. These are proposed observations to measure or document in an approved workflow. None of the 41 rows currently has a validated result path in the app. Prototype shoulder and hip lines, the head guide, or the 2D joint angles may help investigate particular rows.

| View | Checklist coverage |
| --- | --- |
| Anterior · 17 (`A01–A17`) | Head tilt, rotation, symmetry. Shoulder height and alignment. Clavicle, chest and rib cage symmetry. Pelvis ASIS alignment and hip symmetry. Genu valgum and varum observations. Patella and ankle alignment. Flat foot, pronation and supination. |
| Lateral · 12 (`L01–L12`) | Forward head, cervical alignment, rounded shoulders, thoracic kyphosis, lumbar lordosis, anterior and posterior pelvic tilt, hip flexion and extension position, genu recurvatum, knee flexion position, and ankle alignment. |
| Posterior · 12 (`P01–P12`) | Head alignment, shoulder height difference, scapular winging/elevation/depression, spinal alignment and lateral deviation, pelvic PSIS symmetry, gluteal fold symmetry, knee alignment, Achilles tendon alignment, and calcaneal alignment. |

Some rows may have usable 2D proxies under controlled capture. Others need detailed points MediaPipe Pose lacks, including clavicular endpoints, spinal processes, scapular borders, ASIS/PSIS, patellar or malleolar details, foot arch and rearfoot axes. No Face/Hand model, manual marking/entry for individual observations, alternative instrument integration, calibration, automatic view check, physical angle or distance reference, or per-view clinical capture is implemented. The roadmap records proposed approaches and independent comparisons for every row. Its quality and validation proposals still require clinical approval. [Standing observation matrix](tasks1.md#observation-design-and-validation-rules)

**Sitting S02:** The Sitting route and the POC static Sitting mode reuse the Standing-style renderer and the same four views and three candidate names. There is no separate clinical chair protocol, seating detection or chair geometry, Sitting-specific formula/validation, or save path. A chair can hide hip landmarks that the shared geometry needs. [Sitting configuration](frontend/src/features/assessment/assessmentConfig.ts) · [Clinical scope](docs/client-clinical-clarifications.md#project-owner-selection--initial-release)

## 6. What works in the standalone proof of concept

The POC starts in **General Movement**, loads Full on page load with the camera off, and exposes a Full/Lite selector and the active delegate. You can check model loading, switching and failure recovery without requesting camera permission. Starting capture adds the actual frame loop, a person status, landmark count, skeleton and optional overlays. General Movement draws MediaPipe connections and an eligible ear-midpoint to shoulder-midpoint visual line. Its reference and deviation display can show experimental image-plane guides, lines and annotations. Standing/Sitting switch to the static policy above. Those modes require a manual view before displaying reference/deviation guides. The trial's metadata view and the visualization view are separate controls. A mismatch is surfaced in the UI. [POC screen](poc/src/App.tsx) · [POC setup and diagnostics](poc/README.md)

### Experimental joint angles and diagnostics

The POC computes six included angles at a vertex B. It forms the two vectors `A − B` and `C − B`, takes the dot product of the unit vectors, clamps it to `[-1, 1]`, and converts `acos` to degrees. The triplets are **hip–shoulder–elbow** for the shoulder, **shoulder–elbow–wrist** for the elbow, and **hip–knee–ankle** for the knee, separately for anatomical left and right. This produces unsigned `0–180°` geometric angles. A straight knee can be close to `180°` under this convention. Clinical ROM protocols can use different zero points and movement definitions.

- **2D Image**, the default, uses normalized `x/y` scaled by intrinsic video width/height. **3D World** uses model-estimated `x/y/z` from `worldLandmarks` and still requires valid corresponding image landmarks. It does not use the normalized image `z` or a physically measured depth sensor. Both methods validate required points against the same provisional `0.70` image visibility threshold and report unavailable reasons for ineligible frames or bad geometry.
- The General Movement numeric panel shows degrees to one decimal place, the minimum eligible landmark visibility when known, and unavailable reasons. Numeric UI publication is throttled to roughly five updates per second, with invalidation able to publish immediately. The drawing can use fresher frame geometry. General Movement draws joint arcs for the 2D method. Static modes hide the numeric joint panel, while the recorder still uses the joint path.
- Diagnostics report completed inference calls, detection FPS, and mean, median and P95 latency over the latest 120 valid timings. Timing surrounds `detectForVideo` and excludes initialization, downstream measurements and drawing. The rolling samples and throughput are engineering diagnostics, with no measured Full-versus-Lite conclusion for the Standing clinical workflow. [Angles](shared/pose/jointAngles.ts) · [Measurements](shared/pose/jointMeasurements.ts) · [Performance](shared/pose/inferencePerformance.ts)

### Local feasibility-trial CSV

- Start explicitly with camera running, the model ready, and valid trial metadata. Use a trial ID `T` plus 3–10 digits, volunteer code `V` plus 3–10 digits, and the protocol's allowed test, movement and view choices. The recorder freezes those fields and the model, delegate and joint method for the run.
- A retained inference produces a timing row, including when there is no pose. The first retained completion in each occupied 100 ms bucket also produces six joint rows for that same frame, with scalar angle, quality or unavailable reason, and minimum visibility when available. It stores these rows in memory. Selecting a static view does not add Standing observation rows. The CSV contains no frames, photos, raw landmarks or patient identifiers.
- The run ends manually, on camera stop/disconnect, on model or method change, on inference failure, or at 180 seconds or 30,000 data rows including the stop row. It reserves the terminal row and omits an entire next frame group if keeping it would exceed capacity. **Export CSV** is a manual browser download after stopping with retained frames. **Clear Trial** discards the current run and permits a new one. Refresh or exit discards unexported data. Browser background throttling and synchronous inference can delay deadline callbacks. The recorder excludes completions outside the time window.
- Use the protocol for consented non-patient feasibility testing, test IDs, private evidence handling and independent reference comparisons. The export helps investigate tracking and six joint angles. It does not save a clinical assessment or a Standing posture measurement. [Recorder implementation](poc/src/trialRecorder.ts) · [CSV protocol](docs/phase-0-live-testing-protocol.md#local-csv-recording-specification-for-10p6)

## 7. Work completed, evidence and known limits

### Completed development and verification

- The Git history starts with project rules, then adds POC webcam and pose tracking, stronger stream lifecycle and privacy controls, experimental geometry and diagnostics, research/approval documents, local CSV, and static visualization refinements. `29eef51` reports completion of eight **frontend UI** milestones, including the demo login through report experience. `1964626` adds the working webcam/overlay path to the main app. The current Standing access probe is working-tree scaffolding. Those milestones do not imply completed clinical workflow phases.
- **Current working tree, checked for this handoff:** no-emit application TypeScript checks passed for both apps. Non-browser Vitest passed **119 tests across 14 frontend files** and **232 tests across 11 POC files** on Node 22.14.0 and npm 10.9.2. Both local model file hashes match `poc/README.md`. Production builds, browser integrations and physical webcam use were not rerun for this handoff.
- **Recorded at `1964626`:** clean-copy TypeScript checks and production builds passed and both builds included the local model/runtime assets. Non-browser tests passed at the earlier counts of 105 frontend and 232 POC. In the command sandbox the frontend Chromium test timed out and the POC Chromium GPU process exited before assertions. Both original browser tests passed outside the command sandbox on the same host, using fresh headless Chrome profiles. The frontend exercised a synthetic `320 × 240` canvas stream, camera errors/cleanup and mirroring, observed same-origin model/runtime fetches, and reported `No person detected · GPU` on the blank stream. The POC checked static canvas behavior with fixture landmarks. CPU initialization fallback has mocked test coverage. [Recorded test evidence](docs/standing-feasibility-results.md#phase-0-step-1--automated-baseline)
- **Recorded camera-off readiness:** Windows enumerated an integrated webcam. The POC loaded Full → Lite → Full on GPU both in Vite dev and production preview, and recovered after a deliberately failed Lite fetch. No physical camera access was requested in that probe. The MediaPipe SDK attempted a connection to `https://odml.pa.googleapis.com`; the Vite `connect-src 'self'` policy blocked it and the probe observed no remote response. Synthetic/camera-off requests and browser storage checks provide limited evidence. Sustained live privacy and eventual production hosting still require verification. [Camera-off evidence](docs/standing-feasibility-results.md#phase-0-readiness--hardware-and-camera-off-verification)

### Practical problems and limitations

| Issue | Impact in the current checkout |
| --- | --- |
| Browser launch and GPU in sandbox | Runner timeout and GPU-process failures occurred in earlier sandbox runs. Passing runs outside the sandbox resolve the recorded automated baseline. Neither outcome establishes accuracy on a real person. The current integration file has local test reliability edits. |
| Real webcam permission and resources | Device enumeration alone does not verify capture. The browser can deny, delay or mute camera access. Other apps can hold the camera, and permission requests can settle after leaving an assessment. Cleanup has code and test coverage. Controlled recovery evidence on real equipment is still missing from the workspace. |
| Missing model files in a fresh checkout | `.task` files are ignored by Git. The UI can render with models absent, but the pose model cannot initialize until the required files are restored. Both apps use `shared/public/mediapipe/`. |
| Camera setup and visibility | Roll shifts image horizontals and verticals. Perspective, rotation, lens distortion, distance, framing, clothing, occlusion and lighting can change apparent angles or hide points. Lateral trunk currently depends on far-side landmarks, and the Sitting chair can hide hips. One RGB view supplies approximate visible geometry. Model-estimated world coordinates do not establish calibrated physical distances or deep/bony anatomy. |
| Visual meaning and stale or unavailable inputs | A red segment can mean zero tilt. Static modes supply no numeric values and existing measurement checkboxes do not drive the Canvas. Missing/low-quality landmarks cause segments to disappear. The app has no per-Standing-observation missing reason, sign convention, quality result, or retained hold. The requested and screenshot example palettes are still subject to clinician/client confirmation. |
| Performance and identity | The detector runs synchronously on the main thread with one pose and no patient identity or selected-view verification. There is no Worker benchmark evidence or controlled main-app throughput comparison. No clinical accuracy, repeatability or availability rate has been established for the 41 S01 rows. |
| Clinical and data features | Consent is display-only, login is local validation, and patient/history data are synthetic. There is no authoritative clinical store, approved reference comparison, score, rule engine, individualized observations workflow, protected report delivery or production deployment. |

### Gate 0 and Phase 1 status

On **14 December 2026**, the project owner **reported Gate 0 complete and directed work to proceed to Phase 1**, according to the top of `docs/standing-feasibility-results.md`. The same file preserves earlier verified results and pending rows for consented anterior/lateral/posterior B01 trials, matched Full/Lite live runs, independent comparisons, sustained live privacy, and sign-off. The live trial records and signed decision are still awaiting attachment. Earlier plans describe Gate 0 as pending because they record an older baseline. Treat Phase 1 as owner-directed work in progress, with the opt-in access probe present. The underlying clinical evidence, final signed decision and agreed production service contract are not independently established by this checkout. [Latest handoff and retained evidence](docs/standing-feasibility-results.md)

## 8. Remaining work and dependencies

The original plan has Phases 0–10 and Gates 0–4. `tasks1.md` maps these to Standing. The steps below summarize that roadmap and its dependencies. They describe remaining work, with completion tracked separately from demo UI.

| Phase | Remaining work |
| --- | --- |
| 0 · Feasibility evidence | Attach the latest gate decision and live evidence as available. Resolve the outstanding three-view B01 records, matched model tests, independent reference comparisons and sustained privacy/recovery evidence described in the evidence log. |
| 1 · Frontend boundary | Agree and verify the same-origin service contract. The adapter and panel already represent the proposed read-only access response. Authorized patient context and connected service are still pending. |
| 2 · Backend and versioned records | Implement FastAPI/Pydantic validation, SQLAlchemy, Alembic and PostgreSQL. Define versioned protocols and structured measurement rows with view/side, units, method, quality/unavailable reason, provenance and finalized revisions. Resolve how multiple captures relate to one assessment. Architecture calls for validated JSONB for flexible configuration, structured result rows, and a distinction between measured zero and unavailable. |
| 3 · Clinician and patient access | Implement clinician authentication, revocable sessions, authorization/ownership, real patient records, audited consent and independent image permission. Keep measurement-only sessions possible. The existing login and access probe do not provide these capabilities. |
| 4 · Protocol and catalogue | Obtain written Release 1 scope and revised gate criteria. Give all 41 Standing IDs an approved measurement or observation definition and feasibility disposition. Approve views and lateral side policy, anatomical points, stance, axes, units, sign, references, unavailable reasons and independent acceptance criteria. Formalize Sitting independently. |
| 5 · Capture setup and quality | Validate camera positioning, calibration where needed, eligible inputs and setup invalidation, including support across devices. Evaluate a Worker and any approved targeted tracking or clinician-marked fallback using evidence. |
| 6 · Measurements and holds | Connect view-specific selected observations to shared live values, quality and matching overlays. Implement approved signed geometry where appropriate and distinct-frame hold capture/aggregation with explicit missing-data and stability rules. |
| 7 · Session, review and save | Complete an authorized, multi-view session with retakes, eligible values, provenance, clinician review, finalized revisions and retry-safe save. Independently validate agreement. If approved, support a private small JPEG tied to a frame or documented hold. |
| 8 · History and conditional scoring | Retrieve authorized finalized revisions with view, side, values, unavailable reasons, quality and clinician observations. Implement scoring only with approved versioned rules and policy. Keep any historical comparison within approved comparable methods. |
| 9 · Reports | Generate a reviewed report from the finalized revision with authorized data and approved wording/assets. Add protected PDF retrieval if confirmed in scope. |
| 10 · Release evidence | Validate the live clinical workflow across target equipment and conditions. Verify security, production CSP, privacy, retention and asset controls, backup and restore, approved pilot behavior and release sign-off. |

The wider catalogue remains future scope, including supine, prone, formal ROM protocols and dynamic tasks such as gait, squatting, forward bending, single-leg standing, sit-to-stand and stairs. The POC's joint geometry does not count as an implementation of those protocols. The screenshots' example flexibility scores and categories are design references. Obtain approved ranges, formulas, missing-data rules, observation wording and acceptable measurement error from the physiotherapist before clinical use. [Release and gates](docs/release-oriented-master-plan.md#9-gates-and-approval-milestones) · [Standing phases](tasks1.md#phase-1--prepare-the-standing-frontend-boundary) · [Scoring decisions](docs/architecture-decisions.md#d06--clinical-scoring-and-observations)

## 9. Run and verify the checkout

### Prerequisites and model files

Use PowerShell and Node.js 22.14.0/npm 10.9.2 to match the checked environment. The installed Vite 8.4.2 package declares Node `^20.19.0 || >=22.12.0`. Use a browser with webcam access for a live preview. Start with synthetic records and consenting non-patient participants for any camera testing. No Python, PostgreSQL, Docker or credentials are needed for either current app. Keep the two application directories side by side. `npm.cmd` and `npx.cmd` work if PowerShell blocks the npm script shims.

The WASM runtime comes from the installed MediaPipe package. The `.task` models are local files, present in this workspace and absent after a plain clone. Follow the [model setup in the POC README](poc/README.md#pose-landmarker-proof-of-concept) and verify both hashes before serving or building. Full is required by the main app. Lite is required for testing the POC's model switch. During app use, the files load from the local app origin.

| Model | Expected SHA-256 |
| --- | --- |
| Full | `5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1` |
| Lite | `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a` |

### Main app

```powershell
Set-Location C:\physio-posture\frontend
npm.cmd ci
npm.cmd run dev -- --host 127.0.0.1 --port 5174
```

1. Open `http://127.0.0.1:5174/`. Leave `VITE_STANDING_ACCESS_PATH` unset when trying the camera demo.
2. Explore **Patients**, add a synthetic patient, and open a profile. Go to **Assessments → Standing** or choose **Start New Assessment** in a profile. Pick a demo patient if needed. The controls become available after selection.
3. Select a view, use **Start Camera**, and grant browser permission. Wait for the local Full model. Try skeleton, reference guides, deviation lines and mirroring. Preview requires actual suitable visible landmarks to show lines. **Stop Camera** or leave the screen to release it.
4. Use **Preview Demo Review**, then open **History** or **Reports** to see the fixtures. Creating a demo patient and previewing a live assessment will not create a history entry. Refresh restores patient fixtures. Open `/login` separately if you want to inspect the mock login.

### Standalone POC

```powershell
Set-Location C:\physio-posture\poc
npm.cmd ci
npm.cmd run dev -- --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173/`. With the camera off, verify Full reaches **Model ready**, then try Lite and switch back. To try the diagnostics, explicitly start the camera, allow access and use **General Movement**. Switch between the 2D Image and 3D World methods and observe the unavailable states as points leave view. Choose Standing or Sitting plus a manual view to see the static overlay policy. The POC README describes camera-off model failure/recovery and the trial protocol. [POC walkthrough](poc/README.md#test-without-a-webcam)

### Type checks, builds and tests

Run these common checks from either `frontend/` or `poc/`:

```powershell
node.exe node_modules/typescript/bin/tsc --noEmit --incremental false --project tsconfig.app.json
npm.cmd run build
```

The production build emits that app's `dist/`. Serve it with `npm.cmd run preview -- --host 127.0.0.1` from the same directory. For all tests, the frontend script is `npm.cmd test`. The POC has no `test` script, so use `npx.cmd vitest run` there. The baseline checks below exclude the one Chromium integration suite in each folder and use the runner settings that worked in this workspace. Vite warned that `--configLoader runner` is deprecated.

```powershell
Set-Location C:\physio-posture\frontend
node.exe node_modules/vitest/vitest.mjs run --configLoader runner --no-cache --no-fsModuleCache --exclude src/pages/Patients.integration.test.tsx

Set-Location C:\physio-posture\poc
node.exe node_modules/vitest/vitest.mjs run --configLoader runner --no-cache --no-fsModuleCache --exclude src/postureVisualization.integration.test.tsx
```

For a browser-specific run, supply the corresponding integration path without `--exclude`. Set `$env:CHROME_PATH` to a valid Chrome or Chromium executable if auto-discovery does not select the intended one. These tests launch headless browsers with temporary contexts/profiles and do not require a physical webcam. The recorded sandbox failures and passing host runs are documented with reproduction commands. [Standing test evidence](docs/standing-feasibility-results.md#reproduction)
