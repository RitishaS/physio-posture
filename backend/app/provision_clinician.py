from getpass import getpass

from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.clinical_auth import PASSWORD_HASHER
from app.db import make_engine
from app.models.clinical import Clinician
from app.schemas.clinical import ClinicianProfileInput, Credentials


def main():
    email = input("Clinician email: ")
    username = input("Clinician username (optional): ").strip()
    password = getpass("Password: ")
    if password != getpass("Confirm password: ") or len(password) < 15:
        raise SystemExit("Use matching passwords of at least 15 characters.")
    try:
        credentials = Credentials(email=email, password=password)
    except ValidationError:
        raise SystemExit("Invalid email or password length.") from None
    try:
        display_name = ClinicianProfileInput(display_name=username).display_name if username else None
    except ValidationError:
        raise SystemExit("Use a clinician username of at most 120 characters.") from None
    engine = make_engine()
    try:
        with Session(engine) as database, database.begin():
            database.add(Clinician(
                email=credentials.email, display_name=display_name, password_hash=PASSWORD_HASHER.hash(credentials.password),
            ))
    except IntegrityError:
        raise SystemExit("A clinician account already uses that email.") from None
    finally:
        engine.dispose()
    print("Clinician account provisioned.")


if __name__ == "__main__":
    main()
