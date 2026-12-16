# Release-oriented development master plan

- **Project** — AI-Based Physiotherapy Posture and Movement Assessment System
- **Status** — Phase 0 active. Gate 0 pending. Standing S01 and ordinary chair-based Sitting S02 provisionally selected by the project owner. Written client and clinical approvals remain pending.

## 1. Purpose and source hierarchy

This plan turns the approved architecture decisions into ordered work and acceptance evidence for an initial standing and sitting release. Follow [AGENTS.md](../AGENTS.md) and the project’s standing safety and privacy constraints. The original PDFs preserve the historical roadmap and the detailed plan’s Phases 0–10 and Gates 0–4. The [approved architecture decisions D01–D10](architecture-decisions.md), recorded in commit `adadf3f`, govern explicit amendments. This document translates those decisions into execution tasks. Illustrative work packages and estimates are planning inputs, not new architecture decisions, clinical approval, written release acceptance, or approval to advance a gate.

## 2. Project scope

| Assessment group | Count | Release disposition |
|---|---:|---|
| Upper limb ROM | 15 | Future evaluation |
| Spinal ROM | 8 | Future evaluation |
| Lower limb ROM | 10 | Future evaluation |
| Static assessments | 4 | S01 Standing and S02 ordinary chair-based Sitting provisionally in Release 1. Supine and prone remain future candidates |
| Dynamic assessments | 6 | Future evaluation |
| **Total** | **43** | **2 provisional Release 1 types and 41 retained future entries** |

The 33 ROM movement types are distinct from MediaPipe’s 33 landmarks. Directional and view variants do not add requirements. Preserve the [client ROM reference values](client-rom-reference-values.md) and the [43-entry feasibility matrix](movement-feasibility-matrix.md). The open functional assessment category has no additional counted entry. Later release ordering and automated feasibility remain unapproved.

## 3. Release 1 functional requirements

| Boundary | Intended scope and dependencies |
|---|---|
| **Required shared foundation** | Secure physiotherapist authentication, clinician-managed patient records, assessment consent and separate image consent, protected session and history access, audit, structured persistence, and private assets. No patient accounts or public registration. |
| **Proposed Release 1 workflow** | Select Standing or Sitting and a versioned protocol and camera view. Guide positioning and quality, run pose detection locally, show the live skeleton, approved alignment and deviation lines and angle annotations, and show quality or unavailable reasons. Where approved, present a reference posture alongside the patient view and permit an optional consented JPEG. Route the result through clinician review and observations, finalize it, and expose history and secure PDF generation. |
| **Clinician-dependent** | Approve each protocol, view, reference definition, geometry, units, sign convention, quality criteria, independent comparison method, acceptable error, observation rules, and any scoring rules before clinical use. |
| **Client-dependent** | Confirm the exact initial views and indicators, visual design, reference asset rights, image and report scope, history comparisons, whether scoring is required, and Gate 1/2 demonstration evidence in writing. |
| **Explicitly deferred** | Unapproved scoring, advanced ROM and dynamic protocols, recumbent assessments, automated pose matching, and added tracking or cameras. Their inclusion and order in later releases remain open. |

**Overlay colors are unresolved.** The client verbally requested a green skeleton and a separate differently colored deviation line. The supplied visual examples suggest purple body-alignment lines, green reference lines, and red angle labels. Confirm the palette and the meaning of each line. Use text, line styles, or markers to communicate roles without relying on color alone. Views, reference anchors, signed versus unsigned angles, and reference posture assets remain pending. [Visual assessment requirements](client-visual-assessment-requirements.md) · [Client clarification register](client-clinical-clarifications.md)

## 4. Approved technology stack

| Status | Technologies and boundaries |
|---|---|
| **Existing POC** | React, Vite, TypeScript, plain CSS, browser webcam APIs, MediaPipe Pose Landmarker Full/Lite with local assets, Canvas, TypeScript geometry and quality checks, Vitest, and enforced Vite development/preview CSP. |
| **Retained production stack and documented deployment baseline** | React, Vite, TypeScript, plain CSS, browser-local MediaPipe, Canvas, FastAPI with Python and Pydantic, SQLAlchemy and Alembic, PostgreSQL, and clinician authentication using the original Argon2id and revocable server-cookie design with CSRF and ownership checks. Retain private local development storage and private AWS S3 in production. WeasyPrint/Jinja2, Caddy, Docker Compose, and Mumbai hosting are the documented reporting and deployment baseline, subject to scoped deployment and report verification. |
| **Conditional** | Worker or tested main-thread path after the Phase 5 investigation, approved clinical scoring, authorized JPEG snapshots, and written scope for history and reports. Authenticated same-origin private asset access is preferred for Release 1. |
| **Future research** | Face and Hand Landmarker, temporal analysis, calibration, multiple views, and labelled clinician-entered fallback measurements where approved. |

No dependencies, applications, or deployment configuration are added by this plan. [Approved technology and boundaries](architecture-decisions.md#technology-and-conceptual-architecture)

## 5. Current Phase 0 status

- **Confirmed by repository inspection:** The POC includes camera start, stop, recovery and track cleanup, local MediaPipe initialization with GPU/CPU paths, Full/Lite switching, a pose loop, skeleton and visual ear-to-shoulder connection, and six geometric outputs for the left and right shoulder, elbow, and knee. It supports 2D image and estimated 3D world methods, per-joint quality and unavailable states, inference FPS and latency summaries, and Vite development/preview CSP restricting telemetry connections.
- **Last reported evidence:** 114 automated tests passed across eight files. Production builds passed on both computers. Camera-off Chrome GPU initialization, switching, and CSP blocking were reported. Basic live skeleton and neck visualization was reported. These are prior results. This planning task did not rerun them.
- **Still pending:** Detailed live performance, numerical agreement, skeleton reliability, camera recovery, live privacy, and the feasibility report. A working webcam on the testing setup and clinician-approved acceptance criteria remain blockers. The six outputs are experimental geometric angles. Live anatomical or clinical accuracy has not been established.

[POC README](../poc/README.md) · [Camera lifecycle](../poc/src/App.tsx) · [Model initialization](../shared/pose/poseLandmarker.ts) · [Detection loop](../shared/pose/poseDetection.ts) · [Renderer](../shared/pose/skeletonRenderer.ts) · [Measurements](../shared/pose/jointMeasurements.ts) · [Quality checks](../shared/pose/measurementQuality.ts) · [Performance](../shared/pose/inferencePerformance.ts) · [CSP](../poc/vite.config.ts)

## 6. Remaining Phase 0 execution plan

Retain the [49 planned cases/trials](phase-0-live-testing-protocol.md), with all new live results pending. Map them to the original eight-movement study, timed Full/Lite runs, and evidence requirements before treating the protocols as equivalent. Recruit **3–5 consenting non-patient volunteers** and validate **at least eight approved movement cases**, including basic standing and ordinary sitting feasibility. Agree with the physiotherapist on an independent method that measures equivalent geometry, paired readings, required references and views, and safe movement limits. Record unavailable counts and reasons separately from valid readings. Use approved criteria for accuracy and repeatability.

### Work possible without a functioning camera

| ID | Task and prerequisite | Expected evidence |
|---|---|---|
| **10P.5** | Reconcile the original study and the 49-case/trial protocol. Map or explicitly propose substitutions for the original case set, target-device timings, reference pairing, unusable frames, jitter, delegate and background-tab checks, and standing/sitting feasibility. Identify which changes require clinician or owner approval. | Approved or pending-marked study crosswalk, trial fields, evidence rules, and blockers. **Next actionable task.** |
| **10P.6** | After the protocol specifies the necessary fields and the task is authorized, implement explicitly started and stoppable local CSV recording. Capture pseudonymous trial metadata, measurements, quality, unavailable reasons, and performance. | Local export bounded to the approved fields, with no raw landmarks, images, or video and no automated uploads. |
| **10P.7** | After 10P.6, add and run automated recorder verification with safe fixtures. | Tests for start/stop, empty and unavailable values, CSV formatting, separate trials, and absence of prohibited fields. Mark real capture behavior pending. |
| **10P.8** | After reconciliation and recorder verification, draft the preliminary feasibility report. | Document verified POC evidence, methodology, blockers, and pending result fields. A preliminary report cannot satisfy Gate 0. |

### Work requiring a functioning camera and approved volunteer participation

| ID | Task and prerequisite | Expected evidence |
|---|---|---|
| **10A** | Run repeated matched Full/Lite trials on the approved equipment and observation conditions. Record model, delegate, negotiated resolution, interruptions, and the sampling window. | Complete performance record distinguishing displayed FPS and rolling latency from any separately measured whole-trial statistics. |
| **10B** | Exercise view coverage, tracking, skeleton and neck behavior, with basic Standing and Sitting feasibility checks. | Visible alignment, availability, recovery, and documented limitations. |
| **10C** | Compare approved movements against independent, equivalent angle references using repeated comfortable holds. | Valid paired errors and jitter, with unusable-frame and unavailable indicators reported separately. |
| **10D** | Exercise permission, manual stop, restart, disconnect, model switching, and recovery. | Resource release, fresh output on restart, and clearing of stale results. |
| **10E** | Verify development and preview live network behavior under enforced CSP, including model switching and sustained use beyond the SDK logging interval. | Same-origin model/runtime requests, CSP blocks, and observed external traffic and limitations. Production checks remain separate. |
| **P0-FINAL** | After live execution, reconcile all recorded evidence, including limitations and any blocked cases. | Final Phase 0 feasibility analysis and report, with disposition of unsupported items and the proposed MVP list. |
| **P0-GATE** | Present the final report and required evidence to the physiotherapist and project owner and obtain any required client review. | Recorded Gate 0 outcome. Phase 1 remains blocked until approval. |

No Phase 0 execution task in this section is started by this document. The webcam and clinical approvals block the live evidence, while documentation and separately authorized offline recorder work can proceed in order.

## 7. Detailed phase-by-phase roadmap

Task IDs below are planning references. Within each phase, follow the listed dependencies and task order. Expected deliverables describe future work. The historical phase titles come from Part 2 §8, pp. 28–36.

### Phase 0 — Technical proof of concept

- **Objective and Release 1 scope:** Establish technical feasibility, with explicit evidence for basic standing and chair-based sitting and the existing experimental geometry.
- **Prerequisites and ordered tasks:** Use 10P.5 → 10P.6 → 10P.7 → 10P.8. Execute 10A–10E once a functioning camera, approved protocol, and consenting volunteers are available. Complete P0-FINAL → P0-GATE.
- **Deliverables and reuse:** Retain the current webcam, model, detection, renderer, angle, quality and diagnostic modules. Produce the agreed local evidence and final report.
- **Decisions and approvals:** D01–D03, D05, D07–D10. Obtain clinician agreement on the study and sign-off as required by Gate 0.
- **Verification and privacy:** Run automated recorder and POC regressions in the designated work. Manually verify paired readings, target-device behavior, camera teardown, and live outbound traffic. Collect no raw landmarks or media.
- **Completion and deferrals:** Report findings and blockers, then record Gate 0 approval. No production application foundations or Worker implementation in Phase 0.

### Phase 1 — Frontend foundation

- **Objective and Release 1 scope:** Establish a navigable application shell for clinician, patient, assessment, review, history, and report screens.
- **Prerequisites and ordered tasks:** Gate 0 approval. **P01-A** scaffold routes and plain CSS layout. **P01-B** define a same-origin API client with error and session-state handling. **P01-C** add placeholder views and build/test setup.
- **Deliverables and reuse:** Frontend shell, route map, and API conventions. Review the POC preview layout as a reuse candidate without changing the Phase 0 app.
- **Decisions and approvals:** D01, D02, D05. Confirm provisional screens against written release scope. No clinical indicators are approved by creating routes.
- **Verification and privacy:** Automated route/component and build checks. Manually navigate placeholders and confirm error states. Use synthetic data and keep patient information out of browser telemetry and logs.
- **Completion and deferrals:** Every agreed shell route opens and checks pass. Live clinical workflow, production authentication, and visual comparison follow later.

### Phase 2 — Backend foundation

- **Objective and Release 1 scope:** Establish FastAPI and PostgreSQL foundations and design the initial versioned data contract.
- **Prerequisites and ordered tasks:** Gate 0 approval. The original dependency table allows Phase 2 independently of Phase 1. **P02-A** configure service, health check, test database, and Alembic baseline. **P02-B** review entity and version boundaries for consent, definitions, measurements, review, and reporting. **P02-C** establish validation and error conventions.
- **Deliverables and reuse:** Running local API, migration baseline, and proposed schema and submission contracts. Map POC structured results and quality reasons without introducing landmark uploads.
- **Decisions and approvals:** D01, D04, D05. Exact schema requires owner approval. Clinical result fields depend on approved definitions.
- **Verification and privacy:** Automated health, database, migration up/down, and schema tests. Manually run the service and confirm environment configuration. Use non-patient data, isolated secrets, and minimal logs.
- **Completion and deferrals:** Baseline API and migrations work and the first contract is reviewable. Patient operations, clinical persistence, and scoring belong to their later phases.

### Phase 3 — Authentication and patients

- **Objective and Release 1 scope:** Enable a physiotherapist to authenticate and manage only authorized patients and consent records.
- **Prerequisites and ordered tasks:** Phases 1 and 2, agreed patient fields and consent notice. **P03-A** implement provisioned clinician login, session revocation, CSRF, and audit. **P03-B** add clinician-managed patient registration and search. **P03-C** record and enforce camera and image consent separately.
- **Deliverables and reuse:** Protected clinician workflow, patient records, versioned consent, and access audit. Reuse the POC’s distinction between browser camera permission and capture state when connecting the later workflow.
- **Decisions and approvals:** D02, D04, D05, D07. Client and privacy/legal reviewers confirm consent wording and handling. Owner confirms clinician-only access.
- **Verification and privacy:** Test wrong credentials, expiry, revocation, CSRF, ownership isolation, validation, withdrawal, and audit. Demonstrate clinician login and consent changes with synthetic patients. No public signup or patient accounts.
- **Completion and deferrals:** Protected patient and consent workflow passes isolation and review. Assessment execution and images remain later work.

### Phase 4 — Assessment catalogue and routines

- **Objective and Release 1 scope:** Specify versioned Standing and Sitting entries and a minimal reusable selection and routine workflow.
- **Prerequisites and ordered tasks:** Phase 3, confirmed assessment scope, approved candidate views and reference asset provenance. **P04-A** define S01/S02 protocols, view and side variants, and references. **P04-B** expose selection and approved routine operations. **P04-C** demonstrate catalogue and routine behavior against agreed gate evidence.
- **Deliverables and reuse:** Versioned catalogue, assessment selection, routine records, and retained 43-entry traceability. Reuse POC measurement identifiers only where their geometry and definitions match.
- **Decisions and approvals:** D01–D04, D10. Physiotherapist approves intended measurement definitions. Client approves revised Gate 1 demo criteria and written scope.
- **Verification and privacy:** Test validation, identifiers, version preservation, ordering and ownership. Manually save, reopen and edit a routine. Use authorized reference assets without embedding patient content.
- **Completion and deferrals:** Gate 1 evidence accepted, including the original five-item criterion or an explicitly approved replacement. Broader catalogue population and research-dependent definitions remain later work.

### Phase 5 — Camera and pose detection in the app

- **Objective and Release 1 scope:** Integrate reliable browser capture and pose visualization for approved views, starting with the approved Standing view.
- **Prerequisites and ordered tasks:** Phase 4, Phase 0 findings, target device and approved view setup. **P05-A** introduce a common Pose Client and local assets. **P05-B** integrate camera controls, setup feedback, skeleton, and quality/status UI. **P05-C** time-box the Worker investigation, compare both paths, and record the selected runtime.
- **Deliverables and reuse:** Application camera screen, pose adapter, and evidence-backed execution-path decision. Reuse camera lifecycle, Full/Lite model leases, detection loop, canvas projection, and runtime diagnostics.
- **Decisions and approvals:** D02, D05, D07, D08. Owner approves execution-path selection based on evidence. Physiotherapist approves the positioning and setup criteria relevant to each view.
- **Verification and privacy:** Test stale frames, cleanup, one active inference path, and setup failure. Compare responsiveness, inference time, latency, memory, compatibility, and measurement consistency on approved devices. Keep assets and inference local and inspect network traffic.
- **Completion and deferrals:** Stable live preview, setup messages, and cleanup are demonstrated and the Worker decision recorded. Additional tracking, camera views outside scope, and recording are deferred.

### Phase 6 — Biomechanics engine

- **Objective and Release 1 scope:** Produce approved standing and sitting measurements and quality outcomes for supported views.
- **Prerequisites and ordered tasks:** Phase 5 and versioned clinician-approved definitions. **P06-A** implement pure landmark, alignment, and deviation calculations for the approved Standing view. **P06-B** associate annotations and quality with the same input frame or defined hold aggregate. **P06-C** add Sitting and other approved views in reusable modules.
- **Deliverables and reuse:** Versioned measurement engine and overlay data. Reuse POC vectors, coordinate projection, and unavailable-result patterns without treating existing experimental angles as clinical ROM.
- **Decisions and approvals:** D02–D05, D08. Physiotherapist approves reference axes, conventions, accepted inputs, reference method, and error criteria. Client confirms colors and presentation.
- **Verification and privacy:** Unit test known geometry, invalid and hidden landmarks, mirroring, view and side, hold behavior, and valid zero versus unavailable. Compare approved positions with independent equivalents on the target setup. Use synthetic or approved non-patient fixtures with no retained raw landmark sequences.
- **Completion and deferrals:** Each enabled indicator has an approved definition, automated checks, and traceable validation evidence or a clearly stated limitation. Unapproved indicators, thresholds, and advanced biomechanics remain excluded from release execution.

### Phase 7 — Assessment execution

- **Objective and Release 1 scope:** Complete the authorized measurement-to-review path for Standing, then Sitting and remaining approved views.
- **Prerequisites and ordered tasks:** Phases 3–6, approved protocol views, consent rules, and reference assets. **P07-A** create the assessment session and run the Standing view through setup and measurement. **P07-B** save structured results with quality and provenance, enable clinician review and finalization, and handle retries and missing results. **P07-C** add approved comparison and optional JPEG capture, integrate Sitting and other approved views, and demonstrate the full flow.
- **Deliverables and reuse:** Protected assessment screen, finalized result and review workflow, and approved measurement-only and consented image paths. Reuse the POC data flow and renderer through the Phase 5 adapter.
- **Decisions and approvals:** D02–D07. Owner and client confirm revised Gate 2 criteria. Physiotherapist approves review and observation behavior. Capture needs approved consent and asset policies.
- **Verification and privacy:** Test unauthorized access, denied image consent, unavailable values, invalid JPEG, stale or mismatched measurement/image provenance, retry, and finalization. Manually demonstrate the workflow with a consenting volunteer. Authorize upload and retrieval, remove metadata, use private encrypted storage, and audit access.
- **Completion and deferrals:** Gate 2 accepts the original demonstration or an explicitly approved revision. Unapproved scores remain unavailable. Future assessment types and automated pose matching remain deferred.

### Phase 8 — Scoring, ranges and history

- **Objective and Release 1 scope:** Present authorized assessment history and reviewed observations. Add a score only if required and approved.
- **Prerequisites and ordered tasks:** Phase 7 finalized results and agreed comparison scope. **P08-A** implement history with view, method, and version context. **P08-B** preserve clinician-reviewed observations and correction provenance. **P08-C** if clinically approved, implement one authoritative backend scorer with version binding and approved missing-data behavior.
- **Deliverables and reuse:** History, observation review, and score-unavailable behavior. Reuse POC quality and availability states in the result presentation. Any score depends on approved definitions.
- **Decisions and approvals:** D03–D06. Client confirms whether scores are required and accepts score-free history and reports where applicable. Physiotherapist approves rules, interpretation, and version changes.
- **Verification and privacy:** Test ownership, comparable versions, corrections, absent inputs, and preservation of past results. Where scoring is approved, compare to clinician-approved worked examples. Manually review history with and without scores. Restrict and audit clinical record access.
- **Completion and deferrals:** Authorized reviewers can interpret history and a finalized result can feed reporting. Unapproved scoring and comparisons across incompatible protocols remain unavailable.

### Phase 9 — PDF report

- **Objective and Release 1 scope:** Generate a secure PDF from the finalized assessment revision and approved observations.
- **Prerequisites and ordered tasks:** Original dependency is Phase 8. Under D06, use approved measurements, observations, and optional scores as the report contract, subject to client acceptance. **P09-A** confirm report wording, reference assets, and score-free layout. **P09-B** render versioned PDFs from authorized data using the approved technology direction. **P09-C** secure access and organize clinician review.
- **Deliverables and reuse:** Reviewed PDF, report versions, and authorized access. Reuse measurement labels, quality statuses, and renderer-derived evidence only when approved. Preserve units and provenance.
- **Decisions and approvals:** D02, D04, D06, D07. Approve layout, wording, consent-dependent images, sharing rules, and any report behavior without scores.
- **Verification and privacy:** Test valid output, values, versions, missing image/score states, ownership and access controls. Manually review a representative report with the physiotherapist. Never expose patient assets through public URLs or unauthorized links.
- **Completion and deferrals:** Gate 3 accepts a report and its clinical wording. Richer templates, advanced comparisons and unapproved scoring remain deferred.

### Phase 10 — Testing, security and deployment preparation

- **Objective and Release 1 scope:** Establish release evidence for the approved Standing and Sitting workflows before pilot use.
- **Prerequisites and ordered tasks:** Applicable Phases 1–9 completed, client scope and clinician criteria recorded, and pilot and privacy prerequisites approved. **P10-A** run independent agreement, camera and performance, and end-to-end system tests. **P10-B** rehearse deployment, production CSP, private assets, and authorization. **P10-C** verify encrypted backup and restore, close or record risks, and seek Gate 4 approval.
- **Deliverables and reuse:** Accuracy and limitations report, verified security and privacy checklist, restore evidence, deployment rehearsal, and approved pilot results. Reuse POC benchmark procedure and test cases as starting references.
- **Decisions and approvals:** D01–D10 as applicable. Client approves Gate 4 and the pilot scope. Physiotherapist approves measurement interpretation and acceptance. Privacy/security and legal reviews are separate prerequisites for patient use.
- **Verification and privacy:** Automate browser workflow, authorizations, consent, report, and regression checks. Manually verify representative hardware, live network traffic, CSP including cached navigations, privacy controls, independent measurements, restore, and pilot evidence.
- **Completion and deferrals:** Gate 4 sign-off on evidence and limitations. Advanced assessments, unapproved algorithms, and later release sequencing remain deferred pending approval.

## 8. Vertical-slice strategy

1. After Gate 0, build the shared application foundation in Phases 1–3.
2. Use Phases 4–6 for one approved Standing view, including definitions, camera setup, and measurement verification.
3. In Phase 7, complete that view through authorized persistence and clinician review, then integrate Sitting and remaining approved views with the same workflow. Retain measurement-only operation.
4. Use Phases 8–9 for history, finalized revisions, and PDF review. Keep the score unavailable until approved. Scoring should not block otherwise valid measurement, review, and reporting unless the client explicitly requires it.
5. Complete Phase 10 release validation and deployment evidence before Gate 4.

These are work packages within the original numbered phases. D02 authorizes a narrow end-to-end direction, and D06 allows score-free history and reports subject to client acceptance. Starting new phases early or changing gate deliverables beyond those decisions would require explicit approval.

## 9. Gates and approval milestones

| Gate and phase | Original requirement | Release 1 interpretation and evidence | Approver, pass/fail, and blocked work |
|---|---|---|---|
| **Gate 0 · Phase 0** | Feasibility report, target-device FPS, green/yellow/red movement findings and go/no-go. | Reconciled evidence, volunteer comparisons, basic Standing/Sitting findings, and provisional MVP disposition. | Physiotherapist and project owner, with required client review. Pass only on recorded approval with evidence. Missing data or withheld sign-off leaves it pending. **Phase 1 and Phase 2 remain blocked.** |
| **Gate 1 · Phase 4** | Working login/patients, written MVP freeze, and a five-item routine that can be saved and edited. | Standing/Sitting catalogue, approved views and routine operations. **Any revised demo criterion is pending client approval.** | Client, with owner coordination. Pass on written scope and evidence satisfying the original or formally revised demo. Otherwise dependent assessment execution work remains blocked. |
| **Gate 2 · Phase 7** | End-to-end live volunteer assessment, including the planned three-assessment routine and saved snapshots. | Authorized Standing/Sitting run through review and save, including measurement-only handling and a consented snapshot path when permitted. **Any revised demo criterion is pending client approval.** | Physiotherapist, with client and owner approval of any criterion change. Pass only on recorded evidence. Otherwise final workflow acceptance and dependent history/report readiness remain blocked. |
| **Gate 3 · Phase 9** | Physiotherapist approves wording and layout of a real PDF from a real session. | Review approved standing/sitting measurements, quality, comments, and image/score availability in a representative completed session. | Physiotherapist. Pass on documented review and authorized output. Otherwise report release and downstream pilot readiness remain blocked. |
| **Gate 4 · Phase 10** | Client reviews accuracy, security checklist, backup restore, and pilot evidence. | Review approved indicators and limits, deployment and live privacy verification, restore evidence, and the approved pilot outcome. | Client, with clinician and technical evidence and separate legal/privacy review where needed. Pass on explicit sign-off. Otherwise release or real-patient rollout remains blocked. |

Original gates and historical target dates are in Master Plan Part 2 §11.2, p. 51. All five gates are pending in this plan.

## 10. Testing strategy

| Verification | Phases and evidence |
|---|---|
| Unit tests and geometry | **0–2, 4–9.** Verify recorder controls when authorized, components, health/configuration, definitions, pixel scaling, angles, mirroring, quality gates, versions, history, and scoring only when approved. |
| Integration and access control | **2–4, 7–10.** Exercise migrations, APIs, login/session/CSRF, ownership, validation, consent withdrawal, private file and report access, retry consistency, and audit. |
| Browser and camera lifecycle | **0, 5, 7, 10.** Verify initialization, Full/Lite switching, setup, permission denial, disconnect/restart, track release, stale outputs, and the complete browser workflow. Separate automated browser fixtures from real webcam evidence. |
| Clinical reference comparison | **0, 6, 10.** Use approved equivalent geometry, repeated paired readings, unavailable counts, and observed limitations. Report agreement separately by defined condition. Acceptance limits require clinician approval. |
| Performance and stability | **0, 5, 7, 10.** Record device, resolution, model, delegate, observed timing window, responsiveness, and stability. Distinguish rolling metrics from whole-trial results. |
| Consent, private storage, CSP and network | **0, 3, 5, 7, 9–10.** Check live traffic and CSP, authorization, metadata removal, consented image-only paths and measurement-only paths, storage access, and deployment policy. |
| Reports, backups, and pilot | **8–10.** Verify revision and source correctness, unavailable values, authorization, representative PDF output, backup and restore, and recorded clinician/client acceptance of the authorized pilot. |

## 11. Data and clinical safety

Keep inference, camera frames, and geometry in the browser. Do not upload or persist raw patient video, raw landmark sequences, or patient landmark snapshots. The backend validates authorized structured results and their provenance. That validation cannot independently verify geometric accuracy without measurement evidence. Separate patient consent and browser permission. Capture and store only minimum necessary approved private JPEGs with explicit consent, correct measurement association, backend authorization, metadata removal, secure validation, encryption, and audited access. Prefer authenticated same-origin delivery. Approve withdrawal, retention, deletion, backup, and report sharing before their relevant implementation or use.

Distinguish geometric estimates, clinician-approved measurement definitions, reviewed observations, and clinical interpretations. A zero is a valid numeric reading and must never represent unavailable data. Do not invent scores, clinical acceptance thresholds, or diagnoses. Preserve the client screenshot ROM references without turning them into scoring rules. Apply access controls in Phase 3, image and persistence controls in Phase 7, and report controls in Phase 9. Phase 10 independently verifies the complete production path, including CSP, network privacy, and authorized access.

## 12. Timeline and estimation

| Planning horizon | Estimate or status |
|---|---|
| **Original architecture roadmap** | Architecture §10.1, pp. 30–31, prints 27–30 weeks across its older Phases 0–8. Its phase rows total 27–28 weeks. |
| **Original detailed full-project estimate** | Master Plan Part 1 §1, pp. 1–2, estimates Phase 0: 1–2 weeks, Phase 1: 1–2, Phase 2: 1–2, Phases 3–5: 3 each, Phase 6: 4, Phases 7–9: 3 each, and Phase 10: 4. The printed total is 28–33 weeks, while those rows add to 29–32. Part 2 §11, pp. 49–51, uses a 32-week plot and describes it as a midpoint. Its historical calendar assumes a 14 December 2026 start, Gate 4 on 25 July 2027, and about six weeks of buffer. These source estimates are preserved without reconciliation into a new deadline. |
| **Remaining Phase 0** | **TBD.** Offline review, local recording, and verification are separable from study execution. Live elapsed time depends on webcam access, clinician availability, volunteer scheduling, reference methods, and remediation after testing. |
| **Proposed Release 1 effort** | **TBD by phase.** Estimate only after the written workflow, required views, clinical protocols, testing requirements, and availability are known. The original phase durations provide historical context and are not Release 1 commitments. A smaller catalogue does not remove auth, evaluation, security, history, PDF, or approval work. |
| **Future expansion** | **TBD** per approved research and validated assessment package. No order or delivery date is approved. |

Critical inputs are the working webcam, clinician time for protocol and equivalent reference comparisons, written client scope and gate decisions, reference asset rights, and agreement on image and reporting policies. Assume no fixed owner, collaborator, or clinician capacity until confirmed. Rework risk is highest where view coverage and validation are still unproven. Offline documentation and authorized recording work can be scheduled while waiting for hardware. The original dependency table supports moving Phase 1 or Phase 2 first after Gate 0 where needed. Any further cross-phase sequencing changes require approval.

## 13. Future assessment expansion

All 41 future entries remain in the register. For each candidate, first test existing Pose Landmarker coverage with controlled geometry and visibility. Where needed, evaluate advanced biomechanics, temporal analysis, optional face/hand research, calibration, or multi-view approaches as distinct approved studies. Consider clinician-entered manual measurements as a labelled fallback with separate provenance. Validate against an independent clinical reference and obtain client and clinician approval before commitment. Do not add new model or capture dependencies merely to fill a catalogue entry.

## 14. Risks and open decisions

| Risk or unresolved decision | Impact | Mitigation | Responsible stakeholder | Milestone | Status |
|---|---|---|---|---|---|
| Working webcam and volunteer access | Blocks detailed live evidence | Confirm equipment, volunteer consent, testing time, and clinician reference availability | Owner, collaborator, physiotherapist | Before 10A–10E | Blocked by webcam availability |
| Clinical definitions and acceptable error | Measurements may be incomparable or overinterpreted | Approve exact setup, reference and validation criteria per indicator | Physiotherapist | Before relevant trials and Phase 6 implementation | Pending |
| Written scope and Gate 1/2 demo criteria | Misaligned acceptance and rework | Confirm S01/S02 workflow and preserve original demos until changes are approved | Client and owner | Before scope commitment and affected demos | Pending |
| Client colors and reference asset rights | Unclear or unauthorized presentation | Confirm palette and non-color cues, and acquire appropriate assets by view | Client and owner, with physiotherapist review | Before comparison and overlays | Pending |
| Scoring inclusion and interpretation | May delay review and reporting | Separate scoring from finalized results and obtain approval for score-free output or rules | Client and physiotherapist | Before Phases 7–9 contracts | Pending |
| Patient privacy, image consent, and same-origin delivery | Leakage or unauthorized use | Approve consent and lifecycle policies, test protected assets and production CSP | Owner, client and privacy/security reviewers | Before patient use, then Gate 4 | Pending |
| Target-device responsiveness | Stalls or missing measurements | Matched Phase 0 tests and Phase 5 Worker investigation with tested fallback | Owner and implementation team | Gate 0 evidence and Phase 5 | Pending |
| Versioned data model and report accuracy | Historical results may lose context | Bind definitions, reviewed revisions and reports to versions | Owner and implementation team | Phase 2 contract, verified by Gate 3 | Pending |
| Feasibility of later movements | Automation may be unsupported | Stage approved research and consider labelled manual alternatives | Client, physiotherapist and owner | Before later release commitment | Pending |

## 15. Immediate next actions

1. **Next actionable task: 10P.5 — Phase 0 Testing Protocol Reconciliation.** Obtain authorization to begin it separately. Map the original study evidence to the 49 planned cases/trials and list outstanding clinical choices.
2. Confirm webcam access, independent references, volunteer eligibility and consent, device test conditions, and clinical acceptance criteria.
3. Once separately authorized and specified, complete 10P.6, 10P.7, and 10P.8 while awaiting live access where practical.
4. Run 10A–10E after the live prerequisites are met. Record actual evidence and limitations privately.
5. Complete P0-FINAL and P0-GATE, obtain sign-off, and advance only after Gate 0 is cleared.

## 16. Traceability and change control

| Source requirement and disposition | Approved decisions | Execution reference and gate |
|---|---|---|
| **Retained** detailed phases and gates. Earlier phase numbering and timeline totals remain historical | D01 | All roadmap phases and Gates 0–4 |
| **Amended** initial release focus. Original Gate 1/2 demos retained pending revised approval | D02, D10 | P04-A–C, P07-A–C, Gates 1 and 2 |
| **Retained and extended** view-dependent geometry, clinical ownership, and measurement provenance | D03, D04, D05 | P02-B, P04-A, P06-A–C, P07-B, Gates 1 and 2 |
| **Amended and conditional** scoring authority and score-free output | D06 | P07-B, P08-A–C, P09-A–C, Gates 2 and 3 |
| **Retained and extended** consented snapshots, secure storage, and same-origin preference | D07 | P03-C, P07-C, P09-C, P10-B, Gates 2–4 |
| **Amended** originally mandatory Worker. Selection remains evidence-dependent | D08 | P05-A–C, Phase 5 completion |
| **Unresolved evidence** original CSV and volunteer study versus 49 planned cases/trials | D09 | 10P.5–10P.8, 10A–10E, P0-FINAL, Gate 0 |
| **Conditional research** later assessment automation and sequencing | D10 | Future expansion evaluation, separate client and clinical approval |

**Verified original references:** [Feasibility and Architecture](<original-reference/AI Physiotherapy Posture Assessment Feasibility and Architecture.pdf>) §§4–7, pp. 13–25, and §10, pp. 30–32. [Master Plan Part 1](<original-reference/Prototype and Development Master Plan.pdf>) §1, pp. 1–2. [Master Plan Part 2](<original-reference/Prototype and Development Master Plan – Part 2 (Sections 3 to 12).pdf>) §4, pp. 5–14, §§5–6, pp. 14–22, §8, pp. 27–36, §§9–10, pp. 37–49, and §11, pp. 49–53.

**Supporting repository sources:** [Project overview](../README.md) · [Project decisions](decisions.md) · [Approved architecture decisions](architecture-decisions.md) · [Client ROM references](client-rom-reference-values.md) · [Phase 0 protocol](phase-0-live-testing-protocol.md) · [Feasibility matrix](movement-feasibility-matrix.md) · [Clinical clarifications](client-clinical-clarifications.md) · [Visual assessment requirements](client-visual-assessment-requirements.md) · [POC README](../poc/README.md).

For any change to scope, dependencies, gate criteria, technology, data boundaries or architecture, record the affected source and task IDs, rationale, alternatives, impact, evidence, and explicit owner approval. Obtain client and clinician approval separately where required. Record dates when known, leave unresolved items pending, and preserve historical versions and the original PDFs.
