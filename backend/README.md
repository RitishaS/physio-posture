# Standing backend foundation

## Run locally

Use Python 3.11 or newer and a local PostgreSQL database. Set `DATABASE_URL` in the process environment with local credentials. [Windows PostgreSQL downloads](https://www.postgresql.org/download/windows/)

From the repository root:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements-test.txt
Set-Location backend
..\.venv\Scripts\python.exe -m alembic upgrade head
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

`GET /api/health` checks the API process. `GET /api/ready` checks the database connection. Apply migrations before using Standing records.

The Vite development and preview servers proxy `/api/` on the frontend's origin to `http://127.0.0.1:8000`. Set `PHYSIO_DEV_API_TARGET` in `frontend/.env.local` or the frontend process environment if the API uses another port. Sign in at `/login` and start assessments from the patient profile.

## Serve the clinic on a Windows workstation

Use a certificate trusted by the clinician's browser for the hostname they will open. Keep its private key outside the frontend build and out of Git. Build the frontend from the repository root and start the clinic using the existing `DATABASE_URL`:

```powershell
npm.cmd --prefix frontend run build
Set-Location backend
..\.venv\Scripts\python.exe -m uvicorn app.clinic:create_clinic_app --factory --host 127.0.0.1 --port 8443 --no-proxy-headers --ssl-certfile $clinicCertificatePath --ssl-keyfile $clinicPrivateKeyPath
```

Set `$clinicCertificatePath` and `$clinicPrivateKeyPath` to the approved PEM files before starting the command. For a certificate issued to `localhost`, open `https://localhost:8443/login`. FastAPI serves the built frontend, pose assets and API at that address. [Uvicorn TLS settings](https://uvicorn.dev/settings/#https)

If you also run Vite over HTTP on the same workstation, set `VITE_PHYSIO_CLINIC_HTTPS_ORIGIN=https://localhost:8443` in `frontend/.env.local` so its sign-in page links to the HTTPS clinic before asking for credentials.

## Clinician access and camera use

After migrating, an administrator provisions clinician accounts from `backend/` with `..\.venv\Scripts\python.exe -m app.provision_clinician`. The command prompts for an email, optional username, and password. It stores an Argon2id password hash. The sidebar shows the saved username and email after sign-in. For accounts without a saved username, the sidebar uses the part of the email before the @.

- Serve the clinician flow over HTTPS. For an isolated local test, set `PHYSIO_ALLOW_HTTP_LOOPBACK=1` in the backend process environment. The service limits that exception to loopback. The cookie is HttpOnly and SameSite Strict, and HTTPS uses Secure cookies. The server stores only the token hash. Sessions expire after eight hours and logout revokes them. Unsafe requests require the same origin and the session's CSRF header.
- The login attempt limit is in memory, with ten attempts per minute per peer. A deployment with multiple workers or a reverse proxy needs its own shared rate limiting and trusted proxy configuration. See the [OWASP authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) and [CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
- In Full Assessment, ask the patient verbally before starting the camera. **Stop Camera** releases the feed, and **End Session** opens the review. The assessment records measurements and progress. Video and raw landmarks stay in the browser.
- Full Assessment opens a patient-scoped capture with `purpose: "full-assessment"` and rechecks its session access while it is active. `PHYSIO_CONSENT_POLICY_VERSION` applies to the legacy Standing revision API, which continues to require a Standing capture in `X-Standing-Capture`.

## Standing contract

- `GET` and `PUT /api/assessments/standing/{assessment_id}/revisions/{number}` use a capture ID and a positive revision number. The initial schema binds each record to one camera view, lateral side when applicable, clinician, patient and protocol version. How separately captured views are grouped for review remains a protocol decision.
- The record captures the versioned protocol definition in use. Observation codes follow the Standing roadmap. Each available value uses the measurement unit or descriptive label defined in that protocol version. Method ID, method version, and source must match the same definition. An unavailable result carries a reason and empty result fields. Zero is a valid finite numeric result.
- A repeat `PUT` with the same revision content returns the existing revision. Conflicting writes receive `409`. A finalized revision records the server-authorized reviewer and closes the current revision chain. A correction workflow requires its approved later-phase rules.
- The service scopes records to the authorized clinician and patient. Tests use synthetic accounts and protocol definitions. The migration leaves clinical protocols unseeded. The JSON contract accepts structured observations and rejects unexpected fields, including media and raw landmarks.

## Ordered assessment execution

- The clinician's saved Static Posture configuration is the execution plan. `POST /api/clinician/assessment-executions` snapshots its ordered steps and durations for the patient and an active capture owned by the same clinician session. `GET` and `PUT /api/clinician/assessment-executions/{execution_id}` retrieve and revision-check execution progress and clinician review.
- `GET /api/clinician/assessment-executions/previous` returns the latest reviewed, completed hold for the same patient, category, and assessment ID. Terminal sessions can be reviewed after the camera closes. Review edits update clinician observations while detection and timing remain tied to the recorded hold.
- Step results persist completion/skip status, elapsed configured time, aggregate detector samples, maximum landmark count, and physiotherapist observations. For supported static views, available image-plane angles from the final hold frame are stored under `preview_angles`. These angles use the existing geometric formulas and visibility filter. Clinical validity and classification await an approved protocol. The API rejects raw media, raw landmarks, and any `result_valid: true` claim.
- The `0004_assessment_executions` migration adds the session table. Apply `alembic upgrade head` before using the execution route. Final approval stores the authenticated reviewer; finalized records cannot be changed.
- Add approved reference assets to `shared/public/references/`. In `app/schemas/static_posture_catalog.json`, each pose accepts optional `instructions` and `approvedReference` fields. Set `approvedReference.image` and `approvedReference.video` to the deployed same-origin asset paths, such as `/references/cobra.jpg` and `/references/cobra.webm`. Use `approvedReference.captions` for an optional WebVTT track. When no asset is configured, the workspace shows a placeholder. The holding duration comes from the patient's saved sequence.

## Clinical records

The clinical app starts with an empty patient directory. PostgreSQL stores patient details, assessment plans, saved measurements, and clinician reviews. Dashboard and History read those records. Comparisons and report previews or PDFs are generated from the saved records when requested. A clinician can reopen and finalize a saved pending review from Assessment History after the camera session has ended.

## Verify

Keep test accounts and fixtures in the disposable PostgreSQL test environment.

From `backend/`:

```powershell
..\.venv\Scripts\python.exe -m pytest
```

Set `PHYSIO_TEST_DATABASE_URL` to a disposable PostgreSQL database to include the migration and persistence tests. The integration suite creates and drops uniquely named schemas on that database. It verifies schema round trips, patient isolation, finalized revision history, assessment execution, and concurrent writes.
