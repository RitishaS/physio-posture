from os import environ
from pathlib import Path
from uuid import uuid4

from alembic import command
from alembic.config import Config
import pytest
from sqlalchemy import create_engine
from sqlalchemy.schema import CreateSchema, DropSchema

from app.db import database_url, make_engine


@pytest.fixture
def postgres():
    url = environ.get("PHYSIO_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set PHYSIO_TEST_DATABASE_URL to a disposable PostgreSQL test database.")
    schema = "standing_test_" + uuid4().hex
    admin_engine = make_engine(url)
    with admin_engine.begin() as connection:
        connection.execute(CreateSchema(schema))
    engine = create_engine(database_url(url), connect_args={"options": f"-c search_path={schema}"})
    try:
        with engine.connect() as connection:
            config = Config(Path(__file__).resolve().parents[1] / "alembic.ini")
            config.attributes["connection"] = connection
            command.upgrade(config, "head")
        yield engine
    finally:
        engine.dispose()
        with admin_engine.begin() as connection:
            connection.execute(DropSchema(schema, cascade=True))
        admin_engine.dispose()
