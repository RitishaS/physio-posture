import re
from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints, field_validator

from app.schemas.assessments import Payload, Token

ConsentScope = Literal["camera", "image"]
Gender = Literal["Female", "Male", "Non-binary", "Other", "Prefer not to say"]
GenderFilter = Literal[Gender, "not_recorded"]
PositiveMeasurement = Annotated[float, Field(strict=True, gt=0, allow_inf_nan=False)]
ClinicalNote = Annotated[str, StringConstraints(strict=True, strip_whitespace=True, max_length=2000)]


class Credentials(Payload):
    email: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, max_length=254)]
    password: Annotated[str, StringConstraints(strict=True, min_length=1, max_length=256)]

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        if value.count("@") != 1 or any(character.isspace() for character in value):
            raise ValueError("Enter an email address.")
        local, domain = value.split("@")
        if not local or not domain:
            raise ValueError("Enter an email address.")
        return value.lower()


class SessionDetails(Payload):
    csrf_token: str
    expires_at: datetime
    email: str
    display_name: str | None


class ClinicianProfileInput(Payload):
    display_name: Annotated[
        str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=120),
    ]


class PatientInput(Payload):
    full_name: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=120)]
    date_of_birth: date
    gender: Gender | None = None
    contact_number: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, max_length=40)] | None = None
    height_cm: PositiveMeasurement | None = None
    weight_kg: PositiveMeasurement | None = None
    medical_history: ClinicalNote | None = None
    health_issues: ClinicalNote | None = None
    pain_level: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, max_length=200)] | None = None

    @field_validator("date_of_birth")
    @classmethod
    def check_birth_date(cls, value: date) -> date:
        if value > date.today():
            raise ValueError("Date of birth cannot be in the future.")
        return value

    @field_validator("contact_number")
    @classmethod
    def check_contact(cls, value: str | None) -> str | None:
        if not value:
            return None
        if not re.fullmatch(r"\+?[0-9 ()-]+", value) or not 7 <= len(re.sub(r"[^0-9]", "", value)) <= 15:
            raise ValueError("Enter a contact number with 7–15 digits.")
        return value

    @field_validator("medical_history", "health_issues", "pain_level")
    @classmethod
    def blank_note(cls, value: str | None) -> str | None:
        return value or None


class PatientRecord(PatientInput):
    id: UUID


class PatientSummary(Payload):
    id: UUID
    full_name: str
    date_of_birth: date
    gender: Gender | None


class PatientAssessment(Payload):
    id: UUID
    kind: Literal["full", "standing"]
    recorded_at: datetime
    status: Literal["completed", "stopped", "recorded", "in_progress"]
    finalized: bool
    view: str | None = None
    side: str | None = None


class PatientDetails(PatientRecord):
    assessments: list[PatientAssessment]


class PatientSearch(Payload):
    query: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, max_length=120)] = ""
    gender: GenderFilter | None = None
    assessments: Literal["with", "without"] | None = None
    offset: Annotated[int, Field(strict=True, ge=0, le=2_147_483_647)] = 0
    limit: Annotated[int, Field(strict=True, ge=1, le=51)] = 50


class ConsentStatus(Payload):
    state: Literal["not_recorded", "granted", "withdrawn", "renewal_required"]
    recorded_at: datetime | None = None
    version: Token | None = None


class PatientConsent(Payload):
    camera: ConsentStatus
    image: ConsentStatus
    policy_version: Token | None


class ConsentChange(Payload):
    granted: Annotated[bool, Field(strict=True)]
    policy_version: Token | None = None


class CaptureInput(Payload):
    patient_id: UUID
    purpose: Literal["standing", "full-assessment"] = "standing"


class CaptureDetails(Payload):
    id: UUID
    patient_id: UUID
    image_permitted: bool
