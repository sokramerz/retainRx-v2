from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    DATABASE_URL:     str = "postgresql+asyncpg://retainrx:dev@localhost:5432/retainrx"
    SECRET_KEY:       str = "change-in-production-min-32-chars"
    ALGORITHM:        str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480  # 8h clinical shift
    MODEL_PATH:       str = "models/xgboost_t14.pkl"
    MODEL_T0_PATH:    str = "models/xgboost_t0.pkl"
    ENVIRONMENT:      str = "development"
    WATCH_DIR:        str = "/data/imports"

    class Config:
        env_file = ".env"


settings = Settings()
