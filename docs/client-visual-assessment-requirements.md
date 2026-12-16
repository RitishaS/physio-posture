# Client visual and functional assessment requirements

- **Project** — AI-Based Physiotherapy Posture and Movement Assessment System
- **Phase** — Phase 0, Proof of Concept
- **Status** — Draft for client and clinical review. Formal Release 1 approval and detailed live validation are pending.
- **Evidence** — The three FlexifyMe screenshot descriptions and verbal request supplied in the task brief. The original screenshots were not independently inspected.

## Sources and scope

| Basis | Requirement or observation | Status |
|---|---|---|
| Client verbal request | Show a green skeleton and a differently colored line representing posture deviation. | Explicit visual request. The exact palette, line meaning, and measurement definition remain pending. |
| Standing posture screenshot description | Anterior, posterior, and lateral views, body and reference alignment lines, angular annotations, and ideal posture illustrations. | Functional and visual reference. Required views, clinical references, and measurement definitions remain pending. |
| Standing Forward Fold screenshot description | Patient posture beside reference posture, assessment observations, and a flexibility score. | Future protocol candidate under **M03, Forward bending**. |
| Seated butterfly-style screenshot description | Seated floor posture beside a reference posture, observations, and a flexibility score. | Possible future functional assessment. The client still needs to define its scope. |
| Project-owner selection | **Standing Posture Analysis (S01)** and **Sitting Posture Analysis (S02)** are provisionally selected for Release 1. | The client verbally accepted phased delivery. Formal written confirmation of the specific scope remains pending. |

The screenshots indicate what the interface displays. They provide no measurement algorithms, scoring formulas, clinical validation, or reusable proprietary assets. Use an original interface and do not copy FlexifyMe branding or assets. Neither example adds a requirement entry. The project retains **43 identified requirements**: 33 ROM, 4 static, and 6 dynamic. Supine, prone, ROM, and dynamic assessments remain in future scope, and additional functional assessment remains open for clarification. The screenshot-derived [client ROM reference values](client-rom-reference-values.md) remain unchanged and pending formal approval. [Feasibility matrix](movement-feasibility-matrix.md) · [Clinical clarification register](client-clinical-clarifications.md)

## Live posture visualization

Propose a live camera preview with body landmark markers, a skeleton, selected body-segment alignment lines, separate reference lines, and a deviation line whose meaning is defined for each measurement. Show supported angle annotations directly on the patient image with a measurement label and degree symbol, such as `Trunk inclination · [value]°`. Provide a readable legend and a view label. Use line styles, markers, line labels such as **Measured**, **Reference**, and **Deviation**, and text status cues so color is never the only distinction. When inputs are unavailable, clear stale geometry and show the reason where known.

**Color decision pending.** The verbal request specifies a green skeleton and a differently colored deviation line. The supplied screenshot descriptions suggest purple body-alignment lines, green reference lines, and red angle labels. These descriptions assign green to different elements. Confirm the final roles, colors, line styles, and readable contrast with the client before implementation. A red label should carry no implied clinical severity.

### Reference alignment and deviation

For each approved measurement, define the camera view and plane, patient position, anatomical landmarks or segment axes, anchor points for both lines, and the horizontal or vertical reference axis when applicable. Specify where the deviation line starts and ends and what it represents. Define whether the output is a signed deviation or an unsigned magnitude. For a signed angle, specify the positive direction and how anatomical side and mirrored previews are handled.

Verify camera height, orientation, roll, perspective, and the needed calibration before using projected angles or distances. Use a scale or calibrated geometry when required by a physical-distance definition. Model-estimated world coordinates alone do not provide that calibration. Agree on view-specific landmark visibility and quality rules and mark unsupported frames unavailable. A vertical or horizontal guide may describe the camera setup or an approved measurement reference. It does not define a universally healthy posture. Estimated surface landmarks do not directly measure spinal anatomy. Formulas and clinical thresholds remain open until approved.

## Standing Posture Analysis — proposed Release 1

Candidate views are **anterior, posterior, left lateral, and right lateral**. Confirm which are mandatory and whether they are captured as separate positioned views. Standardize stance, camera setup, framing, and anatomical side labels before comparing results.

| Candidate indicator | Proposed visualization | Candidate view | Limitation | Clinical approval needed |
|---|---|---|---|---|
| Head inclination | Head alignment line, labelled reference axis, and angle annotation | Anterior or posterior for lateral tilt. Lateral for sagittal inclination if separately defined | Head rotation and weak ear or face visibility can change the projection | Define the head axis, plane, neutral position, and angle convention |
| Forward head position | Mark visible head and shoulder or trunk anchors and trace the offset against an approved reference | Left or right lateral, with the near-side anchors visible | Perspective and trunk position affect the estimate. The visual neck line does not measure cervical anatomy | Approve the anchors, reference direction, and whether to report an angle, a calibrated distance, or a description |
| Shoulder alignment | Shoulder-to-shoulder line compared with an approved horizontal guide | Anterior or posterior | Body rotation and shoulder landmark placement affect apparent level | Approve landmark definitions, view, and interpretation of side differences |
| Trunk inclination | Shoulder-to-hip segment proxy and a labelled reference axis | Lateral for forward inclination. Anterior or posterior for sideways inclination | A gross segment line cannot isolate spinal motion or curvature | Approve the trunk axis, reference, and compensation handling |
| Estimated pelvic alignment | Hip-to-hip line or another approved visible proxy, labelled as estimated | Anterior or posterior for apparent level. Lateral only if a suitable reference is defined | Pose hip points do not directly identify pelvic bony landmarks | Confirm the intended measure and validate a visible proxy against an independent reference |
| Visible knee alignment | Draw selected thigh and shank segments with a labelled angle or alignment cue | Anterior or posterior for apparent alignment. Lateral for a separately defined included angle | Rotation and perspective can alter projections. The cue cannot establish a structural abnormality | Define the task, axes, view, and permitted interpretation |

## Sitting Posture Analysis — proposed Release 1

Ordinary seated posture assessment and butterfly-style floor sitting use different positions, references, and indicators. An ordinary seated protocol is a Release 1 candidate. Confirm the exact protocol, including chair and seat height, supports, foot placement, arm position, camera views, and required measurements. Butterfly-style sitting remains a possible additional functional assessment and does not automatically enter Release 1.

| Candidate indicator | Proposed visualization and view | Limitation | Clinical approval needed |
|---|---|---|---|
| Head alignment | Head line and approved guide in an anterior or posterior view | Rotation or missing facial landmarks can distort apparent tilt | Define the head axis and required view |
| Forward head position | Head-to-trunk offset cue in a left or right lateral view | Chair position and trunk posture affect the reference | Approve anchors and angle or offset definition |
| Shoulder symmetry | Bilateral shoulder line and guide in an anterior or posterior view | Backrest, armrests, or rotation can obscure or shift projected landmarks | Define seating, arm position, and reporting of side differences |
| Forward and lateral trunk inclination | Trunk segment guide in lateral and anterior/posterior views, respectively | Backrest and pelvic position can hide or bias the proxy | Approve the two view-specific definitions and support conditions |
| Estimated pelvic alignment | Visible hip proxy and guide in an approved view, with availability shown | Chair and clothing can obscure hips. Pose points cannot establish pelvic anatomy | Approve positioning, proxy, view, and unavailable rules |
| Hip and knee geometric angles | Label included angles over approved segment anchors in a side-on view | Only a generic knee angle is currently implemented. A chair can obscure the hip. A projected angle is sensitive to camera alignment | Define equivalent reference geometry for each joint, camera placement, and acceptable error |

## Patient and reference posture comparison

Propose a side-by-side result with the consented patient assessment image and its skeleton, segment, reference, deviation, and measurement overlays. Label the patient view and show the values, measurement availability, and quality status. Pair it with a clinician-approved reference illustration or image for the same view and protocol. Obtain an original asset, an appropriately licensed asset, or written permission for a supplied asset. Confirm when an alternative reference is appropriate for an individual patient. If image consent is absent, keep the image out of the result and use the approved non-image presentation.

## Assessment observations

Propose a rule-based engine that creates draft observations from valid measurements only when the physiotherapist has approved the rules for that assessment and view. Record the source measurement and rule version so a clinician can review, edit, or remove the draft before finalizing the assessment.

- **Direct geometric measurements** are values calculated from eligible landmarks and shown with method and quality.
- **Measurement-based observations** may describe a shoulder alignment difference, visible head inclination, or trunk inclination using approved wording and criteria.
- **Clinician-entered observations** record findings or contextual information from professional review.
- **Patient-reported symptoms**, including pain, are explicitly attributed to the patient.
- **Clinical interpretations** require professional assessment. Webcam landmarks cannot establish pain, muscle tightness, muscle weakness, spinal abnormalities, or diagnoses.

## Scoring examples and approvals

The supplied flexibility screenshot descriptions include scores of **37** and **83**. The reported interface labels are **0–35: Very inflexible**, **36–70: Moderately flexible**, and **71–100: Flexible**. These are observed interface examples only. They are not adopted as scoring rules, clinical thresholds, or static posture categories.

Confirm whether scoring is mandatory for Release 1. Before introducing a score, obtain approval of the formula, measurement weights, normalization, missing-measurement handling, interpretation categories, patient-specific considerations, version control, and validation method. Show scores as **Unavailable** until approved scoring exists. A missing input never becomes a fabricated score.

## Proposed results and reports

Include assessment type, view and date, patient posture image where consent permits, clinician-approved reference illustration, skeleton and deviation overlays, angle values with quality and availability, approved observations, physiotherapist comments, and approved scoring results when available. Provide historical comparison only under approved conditions, with the view, protocol, and measurement or scoring version visible where needed to interpret a change. The result page, persistence, and clinical reports are proposals.

## Technical mapping and review

| Proposed responsibility | Technology and review implications |
|---|---|
| Body landmarks | **MediaPipe Pose Landmarker** in the browser. Validate view coverage and measurement availability with both models. |
| Live and result overlays | **Canvas** for skeleton, selected segment lines, reference/deviation lines, and degree labels. Check coordinate mapping, clipping, mirroring, and readability. |
| Measurement definitions | **Biomechanics modules** for view-specific geometry, reference anchors, and quality rules after clinical approval. |
| Draft observations and scoring | **Rule-based observation engine** and a separate **clinician-approved scoring engine**. Review versioning, missing-data handling, and clinician sign-off. |
| Assessment and comparison screens | **React** for view selection, live assessment, comparison, review, and result presentation. Review how these fit the proposed consent and clinician workflow. |
| Validation and authoritative persistence | **FastAPI** for validation and assessment persistence and **PostgreSQL** for assessment records and history. Review access rules, schemas, measurement provenance, approved observation revisions, and history comparability. |
| Approved assessment images | **Private image storage** for permitted small JPEG snapshots. Review consent, authorization, retention, and deletion before adding capture or storage. |
| PDF generation | **WeasyPrint** as a proposed reporting candidate. Review dependency and deployment fit, private asset access, and reproducible report output before selection. |

Review the feature dependencies and release order against the master plan, especially image consent and storage, clinician review, assessment history, and PDF generation. The [architecture decisions](decisions.md) and [proposed Release 1 workflow](client-clinical-clarifications.md#proposed-initial-release-workflow) remain the planning baseline. This mapping adds no dependency or architecture change.

## Privacy and safety

- Never store or upload raw patient video. Capture assessment images only with appropriate consent and approval under the project policy for small JPEGs.
- Keep approved patient images private. Prevent unauthorized external image transmission. Do not commit identifiable patient images or dashboard identifiers to GitHub.
- Use quality and availability states for missing or unreliable landmarks. Clear stale visuals and avoid fabricated measurements, observations, and scores.
- Preserve clinician review and oversight. Automated clinical diagnosis is outside scope.

## Current POC and pending work

| Implemented in the POC | Pending implementation or validation |
|---|---|
| Live webcam preview, browser-based MediaPipe pose detection and landmark visualization, Full/Lite model selection, skeleton overlay, and visual ear-to-shoulder connection | Clinically defined standing and sitting measurements, reference alignment and deviation calculations, and on-image deviation angle labels |
| Experimental 2D and 3D geometric shoulder, elbow, and knee angles, quality checks, and inference performance statistics | Approved posture references and patient comparison, approved observation rules and clinical scoring, patient assessment history, and clinical reports |
| Camera lifecycle handling and Vite development/preview CSP privacy protection | Detailed live validation, including accuracy, view coverage, reliability, and live privacy. Equivalent production hosting protection requires separate configuration |

[POC setup and diagnostics](../poc/README.md) · [Renderer](../shared/pose/skeletonRenderer.ts) · [Measurement implementation](../shared/pose/jointMeasurements.ts) · [Vite policy](../poc/vite.config.ts) · [Phase 0 live testing protocol](phase-0-live-testing-protocol.md)

## Release 1 decisions to confirm

1. Confirm Standing and Sitting in writing, including whether the sitting protocol is ordinary chair seating and which camera views and indicators are mandatory.
2. Approve the anatomical definitions, axes and anchor points, positioning, calibration needs, and signed or unsigned deviation conventions for each view.
3. Confirm overlay colors, line styles, labels, and the legend. Select authorized reference posture assets and define when to use patient-specific alternatives.
4. Approve required observations, their rules and wording, and the clinician review process. Decide whether Release 1 requires scoring and, if so, approve the formula and interpretation before implementation.
5. Approve assessment image consent, image access and retention, and the result and report behavior when images are unavailable.
6. Approve independent reference measurement methods, acceptable error, repeatability and availability criteria, and the evidence required for acceptance. Review the proposed workflow and dependencies against the master plan before committing Release 1 features.
