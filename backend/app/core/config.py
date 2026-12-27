from pathlib import Path

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=PROJECT_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )

    database_url: str = ""
    test_database_url: str = ""
    jwt_secret: SecretStr = SecretStr("")
    jwt_expiry_minutes: int = Field(default=30, ge=1, le=1440)
    mcp_allowed_hosts: str = ""
    mcp_allowed_origins: str = ""
