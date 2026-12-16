# Architecture decisions

**Project:** AI-Based Physiotherapy Posture and Movement Assessment System

**Purpose:** Record the ten project-owner-approved architecture decisions for Phase 0 planning and subsequent implementation. This document defines the approved technical direction and its limits.

**Status:** All ten decisions are approved by the project owner as reported in Step 10P.4C. No individual approval dates were supplied. Clinical approval, written client acceptance, legal review, implementation, detailed live validation, and Gate 0 clearance remain separate. Phase 0 is in progress.

**Scope and source hierarchy:** Apply [AGENTS.md](../AGENTS.md) and the standing privacy and safety constraints. Use the detailed master plan, Phases 0–10 and Gates 0–4, as the execution baseline. This approved register governs explicit amendments to that baseline. Retain the original PDFs as historical evidence. The current client documents establish requirement provenance and approval status, and the POC establishes implemented behavior. If a source difference is outside an approved amendment, record it for review. Client and clinician approvals must be recorded through their own processes.

## Executive summary

- **Planning and scope.** Use the detailed master plan without rewriting its phase or gate numbers. Prioritize an end-to-end Standing and ordinary chair-based Sitting release while retaining all 43 requirements.
- **Measurement and data.** Use versioned clinician-approved definitions, browser-local TypeScript geometry, structured PostgreSQL measurement rows, and validated JSONB for flexible configuration. Preserve provenance and explicit unavailability.
- **Authority and privacy.** FastAPI validates submitted results and manages clinical records. Scoring has one authoritative backend implementation and remains conditional. Store only authorized results and consented JPEGs, with private image storage and independent production CSP verification.
- **Execution and evidence.** Keep the Phase 0 main-thread POC. Investigate Workers in Phase 5 and select an execution path based on evidence. Reconcile the original Phase 0 study with the 49-case/trial protocol and add privacy-safe local CSV recording in a later step.
- **Expansion.** Reuse the assessment modules and investigate advanced approaches only where justified and approved. Later release ordering remains open.

## Main decision register

### D01 — Master Plan Selection

- **Owner approval:** Approved.
- **Rationale and alternatives:** The architecture PDF’s earlier Phases 0–8 combine work that the detailed plan tracks separately. Using the earlier roadmap as the execution schedule, or merging estimates into a new schedule, would obscure the original dependencies and gates.
- **Approved decision:** Adopt detailed master plan Phases 0–10 and Gates 0–4. Preserve all three original PDFs and all 43 requirements. Apply only explicit approved amendments. Record the timeline discrepancies without assigning a new deadline.
- **Implementation implications and phases:** Applies across Phases 0–10. Distinguish internal phases and gates from client releases in planning, demonstrations, and records.
- **Dependencies and pending approvals:** The original plans and current scope register are the planning inputs. No revised schedule or gate acceptance is approved here.
- **Verification:** Planning references consistently use Phases 0–10 and Gates 0–4, identify amendments, preserve the 43 entries, and retain the original estimates as source statements.

### D02 — Release-Oriented Development Strategy

- **Owner approval:** Approved.
- **Rationale and alternatives:** A narrow, usable workflow exposes integration and clinical review issues earlier than delivering the entire catalogue together. The choices were broad catalogue delivery first, a posture-only demo, or an end-to-end increment.
- **Approved decision:** Prioritize Standing S01 and ordinary chair-based Sitting S02. Build a reusable workflow starting with one approved standing view, then sitting and the remaining approved views. Include physiotherapist authentication, patient management, consent, measurements, clinician review, history, and reports. Scoring is conditional. Retain the other 41 entries. Later release order is unapproved.
- **Implementation implications and phases:** After Gate 0, Phase 1–3 foundation supports the clinician workflow, Phases 4–7 define and run the two assessments, and Phases 8–10 cover history, reports, validation, and deployment. This is a release priority, not authorization to start Phase 1.
- **Dependencies and pending approvals:** Written client confirmation of Release 1, approved views and indicators, and revised Gate 1 and Gate 2 demonstration criteria. The current verbal guidance supports phased delivery.
- **Verification:** A later authorized demonstration covers the clinician flow from login and consent to reviewed results, history, and reports for the approved views. Every other requirement remains traceable in the scope register.

### D03 — Clinical Measurement Definitions

- **Owner approval:** Approved.
- **Rationale and alternatives:** Fixed joint-angle code and visual guides are useful prototypes. Versioned clinical definitions support reproducible capture and interpretation across views and visits.
- **Approved decision:** Each clinical measurement requires a clinician-approved version covering camera view, patient positioning, anatomical landmarks, reference axis, calculation method, angle convention, quality criteria, independent reference method, and acceptable measurement error. Preserve the screenshot-derived ROM values, distinguish static alignment from clinical ROM, and return unavailable for unreliable readings. No invented thresholds or automated diagnoses.
- **Implementation implications and phases:** Phase 0 establishes feasibility, Phase 4 records the definitions, Phase 6 implements approved geometry and eligibility checks, and Phases 7–10 carry the definition version through capture, review, reporting, and validation.
- **Dependencies and pending approvals:** The physiotherapist must approve the definitions, measurement protocols, equivalence of reference measurements, and acceptable error. ROM source verification and formal approval remain pending.
- **Verification:** Each reported indicator traces to an approved version and equivalent reference method. Invalid or missing inputs yield an unavailable result with a reason. Static alignment results never substitute for clinical ROM.

### D04 — Database and Measurement Versioning

- **Owner approval:** Approved.
- **Rationale and alternatives:** A single mutable document risks losing historical context. Structured measurements with versioned definitions support comparison, auditing, and reproducible reports.
- **Approved decision:** Retain PostgreSQL, SQLAlchemy, and Alembic. Extend the original model to cover versioned protocols, measurement definitions, reference assets, measurement quality, observation rules, score versions, and finalized assessment revisions. Use validated JSONB for flexible configuration and structured rows for measurements. Preserve historical provenance. A NULL or unavailable value is distinct from a measured zero. Keep images in private file storage.
- **Implementation implications and phases:** Phase 2 designs the schema and migration strategy. Phases 4 and 6–9 add definitions, capture, review, history, and report generation against the selected revision.
- **Dependencies and pending approvals:** The exact schema, entity boundaries, version identifiers, and lifecycle rules are pending Phase 2 design. Clinical definitions, image rules, and retention policies constrain that work.
- **Verification:** Version changes leave prior results explainable. Queries distinguish zero from NULL, configuration is validated, and a finalized report traces to the relevant assessment and rule versions without image binaries in measurement records.

### D05 — Frontend and Backend Responsibilities

- **Owner approval:** Approved.
- **Rationale and alternatives:** Server-side pose or geometry would require sending underlying data and would change the privacy boundary. Browser-local geometry supports a responsive live view and limits what reaches the API.
- **Approved decision:** Keep the camera, MediaPipe inference, TypeScript measurement engine, and quality checks browser-local. Canvas renders the visualization. FastAPI validates authorized submitted values and manages records and approved rules. The backend cannot independently certify geometric accuracy without underlying evidence. Send only authorized structured results and consented JPEGs. Raw video and landmarks are neither uploaded nor persisted.
- **Implementation implications and phases:** Preserve the core stack. Define the API boundary in Phases 2–3 and integrate it through Phases 5–9. Validation covers authorization, expected fields, units, eligibility status, and provenance. Independent comparison is the basis for evaluating measurement accuracy.
- **Dependencies and pending approvals:** Approved protocol identifiers, result payload contract, and consent policy. Production traffic and server logs still need verification.
- **Verification:** Browser and API tests verify that the authorized result path works and that raw video and landmarks never enter transport or persistence. Assessment records identify the browser-supplied method and version.

### D06 — Clinical Scoring and Observations

- **Owner approval:** Approved.
- **Rationale and alternatives:** Browser and backend scorers could diverge or reinterpret historical results. Tying all history and reporting to scoring would block recording when approved rules are unavailable.
- **Approved decision:** Use a single authoritative backend scorer with approved, versioned rules. Keep descriptive measurements, approved rule-based observations, and clinician interpretation distinct. No invented formulas, screenshot-derived thresholds, or LLM-generated clinical scores. Missing required measurements make a score unavailable unless an approved missing-data policy permits calculation. History and PDFs may work without scores, subject to client acceptance. Preserve historical score versions and reviewed corrections.
- **Implementation implications and phases:** Phase 7 saves measurements and supports review. Phase 8 implements scoring only when approved. Phases 8–9 can present and report reviewed results with score unavailable. Clinician corrections remain traceable rather than silently rewriting previous results.
- **Dependencies and pending approvals:** Confirm whether scoring is mandatory for Release 1. The clinician must approve the formula, interpretation, weights, normalization, and missing-data policy. The client must accept history and PDFs without scores if that path is used.
- **Verification:** Tests prove that approved rules are used, missing inputs follow the approved policy, and prior results remain reproducible. Reports show unavailable scores honestly and distinguish rule-generated observations from clinician interpretation.

### D07 — Image Storage, Consent and Privacy

- **Owner approval:** Approved.
- **Rationale and alternatives:** Direct signed storage links and authenticated same-origin delivery are both possible. Same-origin delivery is preferred for the initial release because it fits the stated authorization and CSP boundary. Measurement-only assessment is needed when image capture is unauthorized.
- **Approved decision:** Separate camera and image-storage permissions. Require explicit consent before snapshot capture and backend authorization before upload and retrieval. Support authorized measurement-only assessments. Associate a snapshot with the same-frame measurements or explicitly document its relationship to aggregate measurements. Store the minimum necessary JPEG representation in private local storage during development and private AWS S3 in production. Prefer authenticated same-origin asset endpoints over direct signed S3 URLs initially. Preserve CSP telemetry protection and independently verify production CSP. Require secure image validation, metadata removal, encryption, access control, and audit. No raw patient video or landmark persistence and no public patient asset URLs.
- **Implementation implications and phases:** Phase 3 defines scoped consent and authorization. Phase 7 covers capture, validation, private storage, and measurement-only paths. Phase 9 controls report access, and Phase 10 verifies traffic, access, and deployment behavior. Keep the clinician-managed patient workflow private, without public registration or patient accounts.
- **Dependencies and pending approvals:** Consent withdrawal, retention, deletion, backup, and report-sharing policies. Confirm consent evidence and image limits before use. Finalize asset endpoints and production hosting policy before patient deployment.
- **Verification:** Denied image consent prevents capture and upload without blocking authorized measurement-only work. Verify JPEG validation, stripped metadata, private encrypted storage, access isolation, audit events, snapshot provenance, and CSP enforcement during live use in the production configuration.

### D08 — Web Worker Strategy

- **Owner approval:** Approved.
- **Rationale and alternatives:** A mandatory Worker may add compatibility and resource-handling costs. A main-thread-only commitment could constrain responsiveness. A common interface and measured comparison keep both options available.
- **Approved decision:** Retain the main-thread POC for Phase 0. During Phase 5, design a common Pose Client interface and time-box a Worker feasibility investigation. Compare responsiveness, inference time, latency, compatibility, memory, and measurement consistency. Prefer a Worker only where justified by evidence and permit a tested main-thread fallback. Keep one active inference execution path. Prevent stale frames, backlog, and resource leaks. Preserve local processing and privacy.
- **Implementation implications and phases:** Phase 0 proceeds on the existing path. Phase 5 supplies the adapter, experiment, and execution-path decision before relying on it in later assessment screens.
- **Dependencies and pending approvals:** Target browser and device matrix, Phase 0 performance baseline, and comparative results. Final runtime choice remains evidence-dependent.
- **Verification:** Document comparable results for both paths. Exercise switching, stop, reset, and fallback with no stale publication, growing backlog, or unreleased resources.

### D09 — Phase 0 Testing Requirements

- **Owner approval:** Approved.
- **Rationale and alternatives:** The original study requires recording, comparisons, and feasibility evidence. The current 49-case/trial protocol covers more live behavior. Map them explicitly so additional checks preserve the original evidence goals.
- **Approved decision:** Reconcile the two protocols. In a later Phase 0 step, implement explicitly started, privacy-safe local CSV testing that records pseudonymous trial metadata, numerical measurements, quality, unavailable reasons, and performance. Exclude raw landmarks, images, and video. Use 3–5 consenting non-patient volunteers, at least eight approved movement cases, controlled repeated Full/Lite comparisons, and independent equivalent angle references. Analyze accuracy, jitter, unusable-frame rates, and performance. Distinguish rolling statistics from whole-trial results. Include basic standing and sitting feasibility, camera lifecycle, and live privacy checks. The feasibility report and Gate 0 approval precede Phase 1.
- **Implementation implications and phases:** Applies to Phase 0 only at this stage. This record does not implement CSV recording or start testing. Keep exports local and handle them under the approved evidence policy.
- **Dependencies and pending approvals:** Working webcam access and clinical acceptance criteria remain blockers. Approve the movement cases, reference methods, trial conditions, and volunteer consent process before execution.
- **Verification:** Trace each original study criterion to test evidence or an explicitly approved substitution. Verify privacy-safe export contents, manual pairing, repeated comparisons, unavailable counts, and results supported by observed evidence. Record unresolved cases in the feasibility report before Gate 0 review.

### D10 — Advanced Assessment Feasibility

- **Owner approval:** Approved.
- **Rationale and alternatives:** Promising automation for all entries upfront would ignore known observation limits. Incremental, research-driven evaluation preserves scope without committing to unreliable results.
- **Approved decision:** Retain all 43 requirements and reuse shared modules as scope expands. Investigate Face Landmarker, Hand Landmarker, temporal analysis, camera calibration, multi-view capture, or manual measurement only when justified and approved. Manual measurement is a proposed fallback with labelled provenance. Preserve clinical and privacy boundaries. Release 2 onward ordering is illustrative and unapproved. No dependencies or models are added now and automated feasibility is not guaranteed.
- **Implementation implications and phases:** Keep reusable definitions, geometry, and quality boundaries for later work after the initial standing and sitting path. Evaluate recumbent positioning, axial rotations, hand and foot visibility, time-based tasks, and occlusions in separate approved investigations as needed.
- **Dependencies and pending approvals:** Later client sequencing, clinical protocols, reference methods, privacy review, and approval for any additional tracking, equipment, or dependencies.
- **Verification:** The requirement register stays complete. Each research decision has a defined hypothesis, reference method, measured outcome, and scope disposition. Unsupported measurements remain unavailable.

## Contradiction-resolution register

The source labels below identify exact original filenames in [Original sources](#original-sources). The locations refer to printed PDF pages. Resolutions in this table are limited to the approved decisions above.

The retained master-plan gate mapping is Gate 0 at Phase 0 (feasibility), Gate 1 at Phase 4 (MVP scope and catalogue), Gate 2 at Phase 7 (end-to-end assessment), Gate 3 at Phase 9 (PDF review), and Gate 4 at Phase 10 (pilot readiness). The original dates in Part 2 §11.2, p. 51, remain historical planning references.

| Conflict or ambiguity | Original evidence | Approved resolution and remaining work |
|---|---|---|
| Roadmap, totals, and requirements count | Architecture §10.1, pp. 30–31, lists Phases 0–8 and prints 27–30 weeks. Those rows total 27–28 weeks. Part 1 §1, pp. 1–2, lists Phases 0–10 and prints 28–33 weeks. Those rows total 29–32 weeks. Part 2 §11, pp. 49–51, plots 32 weeks but calls it the midpoint. Architecture §§7.6 and 11, pp. 24, 33, refers to 41 assessments. | D01 adopts the detailed phase and gate baseline, retains all 43 current entries, and preserves the printed estimates. No revised deadline is approved. |
| Broad demos and first-release scope | Architecture §10.2, p. 32, describes a broader MVP. Part 2 §8, Phases 4 and 7, pp. 31, 34, specifies five-item and three-assessment demos. | D02 prioritizes two assessment types. Revised demonstration criteria and written client acceptance remain pending. |
| Scoring authority and report dependency | Architecture §§5 and 7, pp. 17, 21, puts scoring in the browser. Part 2 §§6.2–6.3, pp. 21–22, puts it on the server. Part 2 Phase 7, p. 34, uses a null scoring placeholder, and §11.1, p. 51, lists Phase 8 before Phase 9. | D05 retains browser geometry. D06 assigns approved scoring to one backend implementation and permits score-free history and reports subject to client acceptance. Exact phase handoffs remain to be planned within the approved baseline. |
| JSONB and structured measurements | Architecture §§3.6 and 4, pp. 9, 15, mentions JSONB for measurements, while §6, pp. 19–20, specifies measurement rows. Part 2 §§5.2–5.3, pp. 16–18, uses JSONB definitions and structured results. | D04 adopts validated configuration JSONB and structured measurement rows. Exact schema remains pending Phase 2 design. |
| Snapshot capture and cross-origin asset access | Part 2 Phase 7, p. 34, shows snapshot upload in the workflow. §10.2, p. 43, limits snapshots to consent. §§6.2 and 10.3, pp. 21, 44, describe signed links. §10.5, p. 47, uses a same-origin production CSP. | D07 allows measurement-only assessment, requires explicit snapshot consent and backend authorization, and prefers authenticated same-origin asset endpoints. Gate 2 evidence and deployment behavior remain to be confirmed. |
| Required Worker versus fallback | Architecture §4, p. 15, calls the Worker mandatory. Part 2 Phase 5, p. 32, permits fallback after a time-boxed investigation. | D08 keeps main-thread Phase 0 and makes the Phase 5 choice evidence-dependent. |
| Phase 0 recording and study coverage | Part 2 §§4.3–4.7, pp. 8–14, specifies CSV, timed performance runs, and an eight-movement study. The current protocol has 49 cases/trials with results pending, and the POC does not yet record those CSVs. | D09 requires a reconciled study and later explicit local recording. The exact mapping and acceptance criteria remain pending. |
| Reference comparison and optional video direction | Architecture §10.2, p. 32, defers reference-pose comparison while Part 2 Phase 7, p. 34, shows a reference image alongside live video. Architecture §§3.2 and 9.3, pp. 5, 30, mentions a future uploaded-video service. | D02 prioritizes the approved measurement and review workflow. Exact visual comparison requirements and asset choices remain pending. D05 and D07 exclude raw video and landmark uploads regardless of the historical option. Automated pose matching remains unapproved research. |

## Technology and conceptual architecture

- **Retained core:** React, Vite, TypeScript, and plain CSS. Browser MediaPipe Pose Landmarker, local camera access, Canvas, and TypeScript geometry and quality checks. Python, FastAPI, Pydantic, SQLAlchemy, Alembic, and PostgreSQL for the planned clinical application.
- **Documented deployment and reporting baseline:** Private local development storage and private AWS S3 in production, with authenticated same-origin asset delivery preferred. The historical plan specifies server-side WeasyPrint/Jinja2, Caddy, Docker Compose, and Mumbai hosting. Production details, report scope, and deployment verification remain open. No platform change or dependency installation follows from this record.
- **Conditional:** Web Worker after the Phase 5 investigation, clinical scoring after approval, authorized snapshots, and backend report and history capabilities per written release scope.
- **Future research:** Face and Hand Landmarker, temporal analysis, calibration, multi-view capture, and clinician-entered fallback measurements. OpenPose and YOLO are outside the project boundary.

**Data flow:** Camera → local pose inference → versioned TypeScript geometry and quality results → Canvas and clinician review → authorized structured results and optional explicitly consented JPEG → FastAPI authorization and validation → PostgreSQL records and private image storage → reviewed history and reports. Approved scoring, if enabled, is authoritative on the backend. Finalized revisions preserve the versions behind the result. The browser keeps raw frames and landmarks local and transient.

## Release scope, clinical safety, and governance

| Scope | Count |
|---|---:|
| Upper limb ROM | 15 |
| Spinal ROM | 8 |
| Lower limb ROM | 10 |
| Static assessments | 4 |
| Dynamic assessments | 6 |
| **Total** | **43** |
| **Provisional Release 1: Standing S01 and ordinary chair-based Sitting S02** | **2 types** |
| **Remaining future scope** | **41 entries** |

The ROM subtotal is 33 movement types, separate from the 33 MediaPipe pose landmarks. Directional and view variants use the existing type IDs. Supine and prone remain future candidates. Standing Forward Fold can be investigated under forward bending, and butterfly-style sitting is a possible functional protocol pending clarification. Neither adds a counted entry. Preserve the [screenshot-derived ROM values](client-rom-reference-values.md).

Treat geometric estimates, approved clinical measurements, rule-based observations, clinician interpretation, and patient-reported symptoms as distinct information. The overlay, visibility thresholds, and neck line do not establish clinical accuracy or diagnosis. Do not use screenshot flexibility categories as clinical rules. Use consent, least-privilege access, encryption, audit, and data minimization. Do not commit identifiable patient images or identifiers, transmit patient information to unauthorized destinations, or use raw patient media for testing. Patient-specific policy and legal acceptance remain separate.

## Pending approval register

| Required approval or decision | Responsible stakeholder | Required milestone | Status |
|---|---|---|---|
| Written Release 1 scope, workflow boundary, and required views and visual presentation | Client and project owner | Before scope commitment | Pending |
| Revised Gate 1 and Gate 2 demonstration evidence | Client, physiotherapist, and project owner | Before committing the affected gate criteria | Pending |
| Measurement definitions, independent references, acceptable error, and ROM source approval | Physiotherapist | Before clinical measurement use and applicable Gate 0 review | Pending |
| Trial protocol, volunteer consent, webcam access, and final Phase 0 feasibility report | Physiotherapist and project owner | Before Gate 0 sign-off | Pending |
| Gate 0 clearance | Physiotherapist and project owner under the master plan, with required client review | Before Phase 1 | Pending |
| Versioned schema and submission contract | Project owner and implementation team | Phase 2 design and before assessment API implementation | Pending |
| Observation wording, scoring rules, missing-data policy, and acceptance of score-free history and reports | Physiotherapist and client | Before scoring or report scope is finalized | Pending |
| Reference asset rights, snapshot capture and handling, consent withdrawal, retention, deletion, backup, and report sharing | Client and project owner with privacy and legal review | Before patient image capture, persistence, or pilot as applicable | Pending |
| Production CSP and private asset delivery verification | Project owner and deployment/security reviewers | Before production patient data use | Pending |
| Worker path selection and later assessment order, hardware, or new models | Project owner, with client and clinician for scope and clinical implications | Phase 5 evidence or before any later expansion commitment | Pending |

## Phase 0 status and blockers

- **Implemented:** Main-thread webcam lifecycle, MediaPipe Full/Lite selection and GPU/CPU initialization path, pose loop, skeleton and visual neck connection, experimental shoulder/elbow/knee angles, measurement quality checks, inference diagnostics, and Vite development/preview CSP.
- **Last reported verification:** 114 tests passed across eight files, production builds passed on both computers, Chrome GPU initialization and switching passed with the camera off, camera-off telemetry blocking was observed, and a basic neck-overlay visual check was reported. These are prior results. Detailed live inference, privacy, accuracy and device performance remain pending.
- **Pending validation:** Webcam availability, clinician-approved reference and acceptance criteria, volunteer runs, controlled Full/Lite comparisons, standing and sitting feasibility, camera recovery, live network observation, and the final feasibility report. Gate 0 is open.
- **Proposed future work:** Phase 0 CSV recorder, then later-phase schema, protected workflows, versioned measurements, storage, reports, conditional scoring, and the Phase 5 Worker investigation. Approval of direction does not establish implementation.

## Change control

For each future change, record the decision it amends, the reason, alternatives, affected release scope and phase/gate dependencies, privacy and clinical impact, required tests, and the approver and approval date when available. Obtain explicit project-owner approval before adopting the change. Record clinician, client, or legal approval separately where required. Keep prior decisions and versions traceable. Update affected planning and implementation documents only under authorized scope. Keep the original PDFs intact. Surface unresolved conflicts for a decision before implementation.

## Traceability

- [Project rules](../AGENTS.md), [repository overview](../README.md), and [existing project decisions](decisions.md) establish the standing stack and constraints.
- [Client ROM references](client-rom-reference-values.md) and [movement feasibility matrix](movement-feasibility-matrix.md) are the source for reference values and the 43-entry register.
- [Clinical clarification register](client-clinical-clarifications.md) and [visual assessment requirements](client-visual-assessment-requirements.md) distinguish owner selection, client verbal guidance, and pending approvals.
- [Phase 0 live testing protocol](phase-0-live-testing-protocol.md) and [POC README](../poc/README.md) supply the 49-case/trial plan and reported implementation evidence. Relevant entry points include [camera control](../poc/src/App.tsx), [detection](../shared/pose/poseDetection.ts), [geometry and quality](../shared/pose/jointMeasurements.ts), and [CSP](../poc/vite.config.ts).
- Step 10P.4C is the source for owner approval of all ten amendments. The exact Phase 2 schema, release gate demos, later release sequence, image and report policies, and clinical acceptance criteria remain open.

### Original sources

- **Architecture (36 pages):** [AI Physiotherapy Posture Assessment Feasibility and Architecture.pdf](<original-reference/AI Physiotherapy Posture Assessment Feasibility and Architecture.pdf>).
- **Part 1 (6 pages):** [Prototype and Development Master Plan.pdf](<original-reference/Prototype and Development Master Plan.pdf>).
- **Part 2 (56 pages):** [Prototype and Development Master Plan – Part 2 (Sections 3 to 12).pdf](<original-reference/Prototype and Development Master Plan – Part 2 (Sections 3 to 12).pdf>).
