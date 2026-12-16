from os import environ

from fastapi import HTTPException, Request
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine, URL, make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.orm import DeclarativeBase, Session


class Base(DeclarativeBase):
    pass


def database_url(value: str | None = None) -> URL:
    try:
        url = make_url(value if value is not None else environ.get("DATABASE_URL", ""))
        if url.drivername == "postgresql":
            url = url.set(drivername="postgresql+psycopg")
        if url.drivername == "postgresql+psycopg" and url.database:
            return url
    except (ArgumentError, ValueError):
        pass
    raise ValueError("DATABASE_URL must identify a PostgreSQL database using psycopg.") from None


def make_engine(url: str | None = None) -> Engine:
    return create_engine(
        database_url(url),
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={"connect_timeout": 3},
    )


def database_session(request: Request):
    engine = request.app.state.engine
    if engine is None:
        raise HTTPException(status_code=503, detail="Database unavailable.")
    with Session(engine) as session:
        yield session
