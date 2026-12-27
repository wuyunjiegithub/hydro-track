"""SQLite database connection, session factory, and initialization."""

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import DATABASE_URL, DEFAULT_SETTINGS


class Base(DeclarativeBase):
    pass


engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False},
    echo=False,
    future=True,
)


@event.listens_for(engine, "connect")
def _set_sqlite_pragma(dbapi_connection, _connection_record):
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA synchronous=NORMAL")
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, class_=Session)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Create all SQLite tables and seed default application settings."""
    # Ensure all ORM models are registered on Base.metadata
    import app.models  # noqa: F401
    from app.models.settings import AppSetting

    Base.metadata.create_all(bind=engine)

    db = SessionLocal()
    try:
        for key, (default_val, desc) in DEFAULT_SETTINGS.items():
            existing = db.query(AppSetting).filter(AppSetting.key == key).first()
            if existing is None:
                db.add(AppSetting(key=key, value=default_val, description=desc))
        db.commit()
    finally:
        db.close()
