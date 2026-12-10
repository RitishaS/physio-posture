# Clinical and technical clarifications before Gate 0

- **Project** — AI-Based Physiotherapy Posture and Movement Assessment System
- **Phase** — Phase 0, Proof of Concept
- **Status** — The project owner has provisionally selected the initial release scope. Formal client confirmation, detailed live validation, and Gate 0 approval are pending.

Use this questionnaire to record decisions about clinical protocols, technical options, and release scope. Record verbal guidance with its source and keep approval pending until formal confirmation. Record the approver, date, and any supporting protocol or evidence in the decision register. For an answer that applies only to particular movements or patient groups, identify them explicitly.

**Priorities:** **P0** is required before scope commitment or Gate 0 approval. **P1** is required before the relevant feature is implemented. **P2** is required before final delivery. Where a P1 or P2 choice affects a Gate 0 commitment, record the required scope decision through the applicable P0 question.

## Confirmed baseline and open approvals

- The project owner selected the original client-provided Physiopedia screenshots as the ROM reference source. The [reference document](client-rom-reference-values.md) holds the 33 values. Alternative angles in the additional physiotherapy notes do not replace them. Formal physiotherapist approval and primary-source verification are still pending.
- The [feasibility matrix](movement-feasibility-matrix.md) tracks 43 requirements: R01–R33 (ROM), S01–S04 (static posture), and M01–M06 (dynamic posture). Engineering categories A/B/C/D contain 15/10/10/8 entries, respectively. These are preliminary feasibility judgments. Release commitments and approval of any alternative workflow remain open. Functional movement assessment has no additional defined entry yet.
- The [Phase 0 prototype](../poc/README.md) produces experimental geometric shoulder, elbow, and knee angles. Its [live testing protocol](phase-0-live-testing-protocol.md) is pending execution. Safety, privacy, and scope constraints remain in force. [Project decisions](decisions.md)

### Client-reported verbal clarification

The project owner reports that the client is comfortable receiving **static posture analysis first** and does not need all 43 assessments delivered together in the initial release. This is verbal guidance on phased delivery. Formal written client approval is pending.

### Project-owner selection — initial release

The project owner has provisionally selected **Standing Posture Analysis (S01)** and **Sitting Posture Analysis (S02)** for the initial release and reports that this selection would be acceptable to the client. Written client confirmation of both assessments, their required indicators, and their acceptance criteria is pending.

All 43 identified requirements remain in the overall project scope. **Supine (S03)** and **prone (S04)** are candidates for subsequent releases. The 33 ROM movement types and six dynamic assessments remain in future scope. Functional movement assessment remains an open category for the client to define. The subsequent release sequence requires client approval.

### Proposed initial release workflow

Physiotherapist authentication → patient registration → consent → assessment selection → live posture measurements with measurement quality checks → clinician review → assessment history and reports.

This is a proposed release workflow. Review it against the existing master plan and confirm the release boundaries with the client before implementation. Detailed live validation remains pending.

## 1. Project scope and priorities

| ID | Question | Why clarification is required | Priority | Client response | Approval status |
|---|---|---|---|---|---|
| SCOPE-01 | With all 43 requirements retained in the overall project scope, what sequence should we follow for supine, prone, ROM, dynamic assessments, and any functional assessments once defined? | Establishes later release priorities for written client approval and keeps every requirement in the delivery plan. | P0 | | Pending |
| SCOPE-02 | Do you formally confirm Standing (S01) and Sitting (S02) as the first-release assessments, and which indicators and acceptance criteria are required for each? | Confirms the provisional project-owner selection. Use POST-01–02 for clinical protocols and camera views and VALID-03 for evidence and review. | P0 | Project owner provisionally selected Standing and Sitting and reports that this would be acceptable to the client. Written confirmation is pending. | Pending |
| SCOPE-03 | Which additional tasks fall under functional movement assessment, and what should each task report? | Turns the open category into a defined scope for feasibility review. | P0 | | Pending |
| SCOPE-04 | Which assessments require automated measurement? For which technically challenging assessments would you accept clearly labelled clinician measurement entry as a fallback? | Establishes where an automated result is essential and where a documented manual fallback is acceptable. | P0 | | Pending |
| SCOPE-05 | Is extra hardware acceptable in principle? What equipment, space, budget, or workflow constraints apply? | Sets the boundary for researching additional cameras or instruments. | P0 | | Pending |
| SCOPE-06 | After reviewing the existing master plan, which steps in the proposed initial release workflow should be included, and who will approve the release boundary? | Confirms whether authentication, registration, consent, assessment, review, history, and reports belong in the initial release. | P0 | | Pending |

## 2. ROM assessment protocols

Apply these questions to every entry R01–R33. Record the entry ID and separate left/right answers where needed. A shared protocol may be referenced for multiple entries if the physiotherapist confirms where it applies.

| ID | Question | Why clarification is required | Priority | Client response | Approval status |
|---|---|---|---|---|---|
| ROM-01 | Do you approve the screenshot-derived values for the intended reference use, and which primary sources should be checked before approval is recorded? | Establishes the clinical status and provenance of the selected references. | P0 | | Pending |
| ROM-02 | For each movement, should the system support active ROM, passive ROM measured by a clinician, or both? | Determines how the assessment is performed and how its source is labelled. The webcam cannot determine passive ROM directly. | P0 | | Pending |
| ROM-03 | For each movement, what neutral starting position, anatomical reference points, and measurement plane should be used? | Defines the angle and makes the prototype and reference measurements comparable. | P1 | | Pending |
| ROM-04 | Which camera views are required for each movement, and which movements must be tested and reported separately for the left and right sides? | Determines capture setup and side-specific records. | P1 | | Pending |
| ROM-05 | How many repetitions are required, and should the result be the maximum, the average, or another approved summary of valid attempts? | Determines how repeated measurements are recorded and summarized. | P1 | | Pending |
| ROM-06 | Which compensations should be recorded for each movement, and when should the clinician annotate, repeat, or exclude an attempt? | Makes compensation handling consistent across attempts and reviewers. | P1 | | Pending |
| ROM-07 | Which movements require age-specific or patient-specific reference targets, and who selects or approves those targets? | Determines when the screenshot value should be shown for context and when a separate target needs approval. | P1 | | Pending |
| ROM-08 | For each movement, what independent reference method and acceptable measurement error will you approve? Identify the subset and criteria needed to judge Phase 0 results first. | Defines the comparison method and provides a review basis without assuming an error threshold. | P0 | | Pending |

## 3. Cervical spine assessment

The current line between ear and shoulder midpoints is an estimated visual overlay. It cannot establish cervical joint centers or validated cervical ROM. Use the values below from the selected screenshots. Separate right and left protocols for lateral flexion and rotation retain the four cervical movement-type entries in the matrix.

| ID | Question | Why clarification is required | Priority | Client response | Approval status |
|---|---|---|---|---|---|
| CERV-01 | For flexion (R16, 45°), what head and trunk starting positions, anatomical references, and camera view should be used? | Defines forward head movement relative to the trunk and the intended viewing plane. | P1 | | Pending |
| CERV-02 | For extension (R17, 45°), what starting positions, anatomical references, and camera view should be used? | Defines backward head movement and the reference needed when head visibility changes. | P1 | | Pending |
| CERV-03 | For right lateral flexion (R18, 45°), what starting positions, anatomical references, and camera view should be used? | Establishes a repeatable right-side tilt assessment. | P1 | | Pending |
| CERV-04 | For left lateral flexion (R18, 45°), should the right-side setup be mirrored, or are different positions, references, or views required? | Confirms the left-side protocol explicitly. | P1 | | Pending |
| CERV-05 | For right rotation (R19, 80°), what starting positions, head and trunk references, and camera view should be used? | Defines how a right turn is distinguished from shoulder or thoracic rotation. | P1 | | Pending |
| CERV-06 | For left rotation (R19, 80°), should the right-side setup be mirrored, or are different positions, references, or views required? | Confirms the left-side protocol explicitly. | P1 | | Pending |
| CERV-07 | For the six directions, which thoracic or shoulder compensations should be noted, and which independent instrument or method should be used? | Supports comparison of head motion relative to the trunk and consistent rejection of invalid attempts. | P1 | | Pending |

Approval to investigate face tracking is requested in TECH-04.

## 4. Static posture assessment

For each posture, specify the required indicators, anatomical alignment references, anterior/posterior/lateral views, patient position, observation duration, and equipment. Record the output format and any asymmetry interpretation under POST-05. Visible landmarks can support descriptions of projected alignment. Clinical diagnosis and anatomical abnormalities cannot be established from that overlay.

| ID | Question | Why clarification is required | Priority | Client response | Approval status |
|---|---|---|---|---|---|
| POST-01 | For Standing (S01), which alignment indicators should be assessed, how should each be measured, and what anatomical references, stance, camera views, and observation duration should the protocol use? | Defines a repeatable first-release standing protocol and the measurements to validate. | P0 | | Pending |
| POST-02 | For Sitting (S02), which indicators should be measured and how? What anatomical references, camera views, observation duration, chair, seating position, and support should the protocol use? | Defines a repeatable first-release sitting protocol and accounts for chair-related landmark occlusion. | P0 | | Pending |
| POST-03 | For supine (S03), which indicators, alignment references, views, observation duration, and surface or supports are required? | Determines whether the necessary points can be seen safely on the assessment surface. | P1 | | Pending |
| POST-04 | For prone (S04), which indicators, alignment references, views, observation duration, and positioning supports are required? | Defines what can be observed when the surface obscures anterior landmarks. | P1 | | Pending |
| POST-05 | By posture and view, how should acceptable asymmetry be defined, and should results be numerical, descriptive, or both? | Defines the output and reserves clinical interpretation for approved criteria. | P1 | | Pending |

## 5. Dynamic posture assessment

All protocols require physiotherapist approval and appropriate participant safety safeguards. Use the supervision, support, and stopping decisions recorded in SAFE-02 and SAFE-03 before attempting the relevant protocol.

| ID | Question | Why clarification is required | Priority | Client response | Approval status |
|---|---|---|---|---|---|
| DYN-01 | For walking and gait analysis (M01), which timing, phase, joint-motion, symmetry, or spatial measures are needed? What walking distance, speed instructions, views, and trial count should be used? | Defines the task length, outputs and whether spatial calibration is needed. | P1 | | Pending |
| DYN-02 | For squatting (M02), what squat type, depth, repetitions, movement phases, and compensation criteria should be used? | Establishes a consistent definition of a repetition and of observable compensations. | P1 | | Pending |
| DYN-03 | For forward bending (M03), do you need trunk inclination, hip movement, isolated spinal ROM, or a combination? Which phases and indicators matter? | Separates gross trunk motion from a spinal measurement that needs a different reference. | P1 | | Pending |
| DYN-04 | For single-leg standing (M04), which side or sides, duration, arm position, eyes-open or eyes-closed conditions, support, and task-specific stopping criteria should apply? | Defines repeatable conditions and when a hold is completed safely. | P1 | | Pending |
| DYN-05 | For sit-to-stand (M05), is a standardized clinical test expected? Specify chair height, arm position, repetition count, timing boundaries, and permitted support. | Establishes whether timing and counts must follow a named protocol. | P1 | | Pending |
| DYN-06 | For stair climbing (M06), should ascent, descent, or both be assessed? Specify stair dimensions, step count, handrail use, camera placement, and indicators. | Defines the safe setup and which steps and movements must be observable. | P1 | | Pending |

## 6. Clinical scoring and interpretation

| ID | Question | Why clarification is required | Priority | Client response | Approval status |
|---|---|---|---|---|---|
| SCORE-01 | Which assessments need raw measurements only, and which require a clinical score or interpreted result? | Separates measurement scope from any proposed scoring feature. | P0 | | Pending |
| SCORE-02 | Where scoring is required, which approved formulas, interpretation categories, severity classifications if any, and patient-specific adjustments should be used? | Ensures clinical logic comes from an approved protocol. | P1 | | Pending |
| SCORE-03 | When a result is unavailable or unreliable, should it be shown as unavailable, repeated, or referred for clinician review? How should this affect any score? | Keeps missing results distinct from zero and defines safe follow-up handling. | P1 | | Pending |
| SCORE-04 | Who may review or override a result, and what reason, original value, and revision history should be retained? | Defines clinical accountability and how changes are traced. | P1 | | Pending |

## 7. Pain, muscles, and clinical observations

Keep camera-derived measurements, patient-reported symptoms, clinician observations, and educational content distinct in data and reports. A webcam cannot directly measure pain, activation, strength, or applied force.

| ID | Question | Why clarification is required | Priority | Client response | Approval status |
|---|---|---|---|---|---|
| OBS-01 | How and when should patients report pain, which scale should they use, and who should record the response? | Defines symptom collection and source labelling. | P1 | | Pending |
| OBS-02 | How should clinicians record movement restrictions and compensations? Do they need structured fields, free-text notes, or both? | Establishes a way to record observations the camera cannot confirm independently. | P1 | | Pending |
| OBS-03 | Should the report include educational information about muscles involved in each movement? Who approves that content? | Keeps anatomy education distinct from measured findings. | P2 | | Pending |

## 8. Technical limitations and alternative approaches

Manual entry is a proposed fallback with a separately labelled source. Its availability does not establish equivalent automated measurement. The current architecture is a single RGB camera and browser-local Pose inference. Any additional hardware, tracking technology, or architecture change requires approval.

| ID | Question | Why clarification is required | Priority | Client response | Approval status |
|---|---|---|---|---|---|
| TECH-01 | Which first-release tasks must work with one camera when landmarks are hidden or a limb rotates about its length? When is a repeat from a different angle acceptable? | Establishes realistic capture coverage and when to evaluate a fallback. | P0 | | Pending |
| TECH-02 | For supine and prone tests, what safe placements and surfaces are available? For stairs, what camera positions preserve visibility without obstructing a participant or rail? | Determines whether recumbent and stair assessments can be tested in the available space. | P0 | | Pending |
| TECH-03 | If approved in principle under SCOPE-05, can staff perform camera calibration, reposition one camera between trials, or operate simultaneous camera views where needed? | Distinguishes practical setup choices and their validation implications. | P1 | | Pending |
| TECH-04 | May we investigate additional hand tracking for wrist or forearm measurements, or face tracking for head orientation? Are there conditions on which tasks or data are permitted? | Establishes whether added tracking can be researched under the privacy constraints. | P1 | | Pending |
| TECH-05 | For each unresolved automated assessment, which alternative equipment or clinician-entered measurement would be acceptable, and how should the method be identified to report readers? | Defines specific approved fallbacks after the scope decision in SCOPE-04. | P1 | | Pending |

## 9. Validation and acceptance

| ID | Question | Why clarification is required | Priority | Client response | Approval status |
|---|---|---|---|---|---|
| VALID-01 | Do you approve the proposed Phase 0 volunteer testing protocol, or what changes are needed to participant eligibility, number of volunteers, movement cases, or supervision? | Authorizes the proposed non-patient feasibility trials under defined conditions. | P0 | | Pending |
| VALID-02 | For the approved instruments and error criteria in ROM-08, what repeated-trial, session, or operator agreement is needed, and which results must be marked unavailable? | Defines reproducibility and separates valid measurements from results that cannot be interpreted. | P0 | | Pending |
| VALID-03 | For Standing and Sitting, who reviews validation, and what reference observations, repeatability evidence, quality checks, and acceptance criteria are required for each indicator and camera view? Who approves further research on technically challenging requirements? | Prioritizes validation of the provisional first-release assessments and identifies the approval route for unresolved entries. | P0 | | Pending |
| VALID-04 | What evidence, unresolved-issue disposition, and sign-off are required to approve Gate 0 and proceed to Phase 1? | Establishes the approval decision and its owner. | P0 | | Pending |

## 10. Patient safety and privacy

Phase 0 uses consenting non-patient volunteers. Raw patient video may never be stored or uploaded. Keep patient records private. Image capture is limited to explicitly approved small JPEG snapshots under the project constraints and requires a defined approval process. [Project data decisions](decisions.md)

| ID | Question | Why clarification is required | Priority | Client response | Approval status |
|---|---|---|---|---|---|
| SAFE-01 | What consent is required for future patient assessments, and who obtains and records it? What consent applies to the Phase 0 volunteer sessions? | Defines separate consent workflows before any testing or patient use. | P0 | | Pending |
| SAFE-02 | Which tests require direct supervision, and what contraindications, symptoms, or other conditions prevent starting or require stopping? | Gives the tester an approved safety decision path. | P0 | | Pending |
| SAFE-03 | What fall-risk precautions, supports or assistance, and staffing are required for walking, single-leg standing, sit-to-stand, and stairs? | Identifies safety controls before assessing higher-risk tasks. | P0 | | Pending |
| SAFE-04 | Are approved patient snapshots needed? If so, what separate consent, capture and size limits, retention periods, deletion process, and access rules should apply? | Defines the minimum authorized image evidence and its handling. | P1 | | Pending |
| SAFE-05 | What patient record retention and deletion requirements apply, and which roles may access measurements and reports? | Sets constraints for the later records and reporting workflow. | P1 | | Pending |

## 11. Reports and clinical workflow

| ID | Question | Why clarification is required | Priority | Client response | Approval status |
|---|---|---|---|---|---|
| REPORT-01 | Which report sections are required, and how should reference values, camera-derived measurements, clinician observations, patient-reported symptoms, and approved images be displayed? | Defines report content and keeps information sources clear to readers. | P2 | | Pending |
| REPORT-02 | What measurement history and progress comparisons are needed? Should comparisons require matching side, method, and approved protocol? | Determines how repeated assessments are presented and compared. | P2 | | Pending |
| REPORT-03 | Where should physiotherapist comments appear, and who reviews, approves, and releases reports or revised versions? | Defines the final report workflow and responsibility. | P2 | | Pending |

## 12. Meeting agenda and decision register

1. Confirm Standing and Sitting in writing. Prioritize their protocols, indicators, camera views, validation, and acceptance criteria (SCOPE-02, POST-01–02, VALID-03).
2. Review the selected ROM references, Phase 0 volunteer safety, comparison methods, and pilot acceptance criteria (ROM-01, ROM-02, ROM-08, SAFE-01–03, VALID-01–03).
3. Review the proposed workflow against the master plan, agree on the subsequent release sequence for the retained scope, and confirm Gate 0 evidence and approvers (SCOPE-01, SCOPE-06, VALID-04).

**Pending decision register.** The confirmed project baseline above is separate from these client approvals. Record explicit decisions, their scope, approvers, and dates as outcomes are agreed.

| Decision | Type | Pending approval or decision | Question IDs | Recorded decision | Approver and date | Approval status |
|---|---|---|---|---|---|---|
| DEC-01 | Scope | Written confirmation of the initial release, its indicators and acceptance criteria, and approval of subsequent release sequencing | SCOPE-01–03, POST-01–05, VALID-03 | Owner provisionally selected Standing (S01) and Sitting (S02) and reports that the selection would be acceptable to the client. The client's verbal guidance supports static posture first and phased delivery. All 43 identified requirements remain in scope. | | Pending |
| DEC-02 | Scope | Automated coverage, clinical scoring scope, and fallback boundary | SCOPE-04, SCORE-01 | | | Pending |
| DEC-03 | Clinical | Screenshot reference approval, active/passive scope, and movement protocols | ROM-01–07, CERV-01–07, POST-01–05, DYN-01–06 | | | Pending |
| DEC-04 | Clinical | Pilot reference methods, error, repeatability, and clinical review | ROM-08, VALID-01–04, SCORE-02–04 | | | Pending |
| DEC-05 | Technical | Camera coverage, approved additional tracking, calibration, views, hardware, and alternative equipment | SCOPE-05, TECH-01–05 | | | Pending |
| DEC-06 | Clinical | Consent, supervision, stopping, and fall-risk precautions | SAFE-01–03 | | | Pending |
| DEC-07 | Clinical and technical | Privacy, clinical observations, and reporting workflow | SAFE-04–05, OBS-01–03, REPORT-01–03 | | | Pending |
| DEC-08 | Scope and technical | Review the proposed initial workflow against the existing master plan and confirm its release boundary | SCOPE-06, SAFE-01, SAFE-05, REPORT-01–03 | Proposed workflow documented for review and client approval. | | Pending |

### Gate 0 approval checklist

- [ ] Obtain written confirmation of Standing and Sitting, including their clinical protocols, required indicators, camera views, validation methods, and acceptance criteria. Record any agreed fallback or unresolved coverage.
- [ ] Review the proposed initial release workflow against the existing master plan and record the approved release boundary.
- [ ] Obtain client approval of the subsequent release sequence while retaining all 43 identified requirements in the overall project scope.
- [ ] Record reference approval or explicitly document what remains pending and how that affects scope commitment.
- [ ] Approve the Phase 0 test protocol, volunteer safeguards, independent reference methods, and criteria for reviewing accuracy and repeatability.
- [ ] Complete planned live validation or document unresolved cases and their impact, including live privacy verification and technically challenging assessments.
- [ ] Review the Phase 0 feasibility report, observed limitations, and remaining technical risks with the client.
- [ ] Obtain explicit client sign-off that Gate 0 acceptance requirements are met before beginning Phase 1.
