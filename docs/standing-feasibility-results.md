# Standing S01 feasibility evidence

## Phase 1 handoff

On 14 December 2026, the project owner reported Gate 0 complete and directed work to proceed to Phase 1. The entries below preserve the Phase 0 results verified in this workspace. The live trial records and signed decision are awaiting attachment to the repository.

## Phase 0, step 1 — Automated baseline

**Completed on 14 December 2026.** Source-based and browser tests passed from a clean copy of `frontend/` and `poc/` at `1964626`. This entry covers automated verification. The real-webcam Standing trials and Gate 0 remain pending. [Standing roadmap](../tasks1.md#phase-0--verify-the-existing-standing-prototype)

### Environment and asset setup

- Windows build 26300, Node.js 22.14.0, npm 10.9.2, Vite 8.4.2, Vitest 5.1.2, and Chrome 158.0.8127.108. Each browser run used a new headless profile and a loopback test server.
- Created a temporary copy from the repository files and restored dependencies in each application with `npm.cmd ci --offline --no-audit --no-fund --logs-max=0`. Copied in the local Full and Lite model files and verified both SHA-256 hashes against the documented values. Both production builds included the same six model and runtime files, with all 12 source-to-output checksums matching across the two builds. [Model provisioning and checksums](../poc/README.md#pose-landmarker-proof-of-concept)

### Test results

| Check | Frontend | Proof of concept |
| --- | --- | --- |
| No-emit application TypeScript check | Passed | Passed |
| Production build | Passed | Passed |
| Non-browser tests | 105 passed across 13 files | 232 passed across 11 files |
| Browser test in the command sandbox | Timed out after 60 seconds | Chrome GPU process exited before the canvas assertions completed |
| Browser test outside the command sandbox | Passed using the original test | Passed using the original test |

### Browser observations

| Check | Observed evidence |
| --- | --- |
| Runner startup | Both tests ran to completion on the same Windows host outside the command sandbox. A diagnostic frontend rerun confirmed the DevTools connection to the temporary profile. |
| Standing stream | On `/assessments/standing`, the existing browser harness supplied a **320 × 240 synthetic canvas stream**. The frontend reported `Camera: Live`. No physical webcam or participant was used. |
| Model fetch and inference | The frontend diagnostic rerun observed HTTP 200 responses from the same origin for the Full `.task` file and the runtime JavaScript and WASM. The blank synthetic frames yielded `No person detected · GPU`. CPU fallback is covered by the mocked initialization tests. Lite was verified as a bundled asset in this step. |
| Frontend assertions | The browser test passed its permission rejection, start/stop and stream cleanup, mirroring, and observed request and browser-storage checks. The diagnostic copy added logging only and passed the same assertions. [Frontend integration test](../frontend/src/pages/Patients.integration.test.tsx) |
| Standing canvas assertions | With synthetic landmarks, the browser test verified anterior, posterior, left lateral, and right lateral rendering with reference and deviation toggles. These assertions verify the renderer and view policy. The harness replaces the model with a fixture. [Canvas integration test](../poc/src/postureVisualization.integration.test.tsx) |

### Reproduction

Run each check from the relevant application's directory. Use the local model files described above. The Vitest config runner option worked in this environment and emitted a deprecation message.

```powershell
node.exe node_modules/typescript/bin/tsc --noEmit --project tsconfig.app.json
npm.cmd run build

# Frontend test commands
node.exe node_modules/vitest/vitest.mjs run --configLoader runner --no-cache --no-fsModuleCache --exclude src/pages/Patients.integration.test.tsx
node.exe node_modules/vitest/vitest.mjs run --configLoader runner --no-cache --no-fsModuleCache src/pages/Patients.integration.test.tsx

# Proof-of-concept test commands
node.exe node_modules/vitest/vitest.mjs run --configLoader runner --no-cache --no-fsModuleCache --exclude src/postureVisualization.integration.test.tsx
node.exe node_modules/vitest/vitest.mjs run --configLoader runner --no-cache --no-fsModuleCache src/postureVisualization.integration.test.tsx
```

For the browser commands, set `CHROME_PATH` to the target Chrome executable and use an environment that permits Chrome to launch normally. The recorded passing runs used the standard Chrome installation. Browser startup diagnostics distinguish the sandbox failures from the passing runs.

## Phase 0 readiness — Hardware and camera-off verification

**Checked on 14 December 2026.** Windows Plug and Play reported an integrated webcam in the Started state. That confirms device enumeration. Browser access to the physical stream remains unverified. The project owner confirmed the approved setup or volunteer session is still pending, so live capture was left off.

| Camera-off check | Vite development on port 5191 | Vite production preview on port 5192 |
| --- | --- | --- |
| Full → Lite → Full model sequence | All three reached Model ready on GPU | All three reached Model ready on GPU |
| Model and runtime requests | Full, Lite, WASM JavaScript and binary returned HTTP 200 from the local origin | Same four local assets returned HTTP 200 |
| Simulated Lite model fetch failure and recovery | Injected HTTP 503 for the local Lite request. The model showed an initialization error. Full and Lite loaded again after removing interception and reselecting. | Same failure and recovery behavior |
| Fresh document CSP | Enforced `connect-src 'self'` | Enforced `connect-src 'self'` |
| Browser connection and storage observations | Browser reported a CSP violation for the SDK telemetry origin `https://odml.pa.googleapis.com`. No remote HTTP response was observed. Page local and session storage were empty at the end of the probe. | Same observations |
| Camera and inference state | Zero requests to open the camera, no attached stream, and completed inference count unavailable | Same observations |

The probe used the existing proof-of-concept application and fresh headless Chrome profiles. It intercepted camera access as a safeguard and kept the camera off. No frame, photo, volunteer data, or raw landmarks were collected. The results cover the cold startup portions of **E01/E05** and the documented model-error recovery check. They provide no sustained live privacy or Full/Lite throughput results. [Camera-off procedure](../poc/README.md#test-without-a-webcam) · [Live privacy protocol](phase-0-live-testing-protocol.md#step-10e--live-privacy-verification)

## Phase 0 remaining evidence and handoff

| Standing evidence | Status | Requirement to resume |
| --- | --- | --- |
| B01 anterior relaxed Standing repeat | Blocked | Confirm the approved capture setup, supervision, and non-patient volunteer consent. |
| B01 lateral relaxed Standing repeat | Blocked | Confirm the same prerequisites and which lateral side or sides the approved setup requires. |
| B01 posterior relaxed Standing repeat | Blocked | Confirm the approved capture setup, supervision, and non-patient volunteer consent. |
| Live Full/Lite comparison and camera recovery | Blocked | Collect matched, consented trials with the approved camera and conditions. Capture actual resolution, delegate, timing, availability and recovery per applicable case. |
| Independent Standing comparisons and feasibility disposition | Blocked | Agree equivalent reference methods and review criteria with the physiotherapist before collecting quantitative pairs. Use the [Standing observation matrix](../tasks1.md#observation-design-and-validation-rules) to record capability and missing inputs, then reconcile actual evidence with each proposed disposition. |
| Sustained live privacy verification and Gate 0 | Pending | Complete live evidence, the final feasibility report, and the required physiotherapist, project-owner and client review. |

### B01 Standing run sheet

Copy this worksheet to the approved private evidence location for each session. Complete the protocol's shared environment record once per setup and reference it from each trial. Confirm the approved stance and camera setup, required lateral side or sides, supervision, and consent before starting capture. [Environment record and prerequisites](phase-0-live-testing-protocol.md#setup-and-test-environment)

| View | Recorder view code | Scope for this session |
| --- | --- | --- |
| Anterior | `front` | Required |
| Lateral, left | `left_side` | Run if the approved protocol requires this side |
| Lateral, right | `right_side` | Run if the approved protocol requires this side |
| Posterior | `rear` | Required |

Use case `B01` and movement `neutral_standing`. Add one row per approved view, model and repeat. Assign a unique trial ID and use the anonymous volunteer code. Note any planned view or side that could not be run and why.

| Trial ID / volunteer code / environment ID | View / repeat / model / delegate | Actual stream dimensions | Visible and missing landmarks / overlay alignment | Dropouts or stalls / clear and recover / release and restart | Status / reason / private evidence reference |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

1. Select **Standing Posture**, the approved camera view and the test model in the proof of concept. Wait for the model to report ready. Start the camera after confirming consent and record the negotiated stream dimensions.
2. Observe the relaxed hold using the approved setup. Record the visible head, shoulder, hip, knee and ankle points. Note which guides appeared and any visible misalignment, jitter, or loss of landmarks. If a region or guide is unavailable, record the reason where known. Record stop, release and recovery observations in the corresponding approved lifecycle repeat.
3. Stop the camera before repositioning for the next view or repeat. If CSV export is approved, label it with the same trial ID and retain only the supported scalar, quality and timing data in private storage.
4. Record **Pass**, **Fail**, **Blocked**, or **Inconclusive** for each attempted protocol check and add the reason or evidence reference. Use this sheet for visibility and workflow feasibility. Independent measurement comparisons use the separately approved reference protocol. [B01 procedure](phase-0-live-testing-protocol.md#step-10b--skeleton-and-neck-reliability) · [Trial metadata and evidence rules](phase-0-live-testing-protocol.md#local-csv-recording-specification-for-10p6)

At the last directly verified Phase 0 check, the automated baseline and camera-off checks were complete and live Standing results were unavailable in this workspace. The later owner-reported decision is recorded in the handoff above. [Gate 0 criteria](release-oriented-master-plan.md#9-gates-and-approval-milestones)
