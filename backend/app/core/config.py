from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[3]
ENV_FILE = ROOT_DIR / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE) if ENV_FILE.exists() else None,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    app_name: str = "Pharmacy AI Support Platform"
    app_secret_key: str = "dev-change-me-before-production"
    api_prefix: str = "/api/v1"

    # Local Phase 1 default: SQLite. Production/Docker: PostgreSQL.
    database_url: str = f"sqlite+aiosqlite:///{ROOT_DIR / 'data' / 'pharmacy_ai.db'}"
    redis_url: str = "redis://localhost:6379/0"

    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = 14
    jwt_algorithm: str = "HS256"

    bootstrap_admin_email: str = "adminitsupport"
    bootstrap_admin_password: str = "change-me-dev-password"
    bootstrap_admin_name: str = "IT Support Admin"

    rate_limit_auth_per_minute: int = 20
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    telegram_bot_token: str = ""
    telegram_webhook_secret: str = ""
    telegram_mode: str = "polling"  # polling | webhook | off

    upload_dir: str = str(ROOT_DIR / "data" / "uploads")
    max_upload_bytes: int = 15 * 1024 * 1024

    ai_provider: str = "groq"
    groq_api_key: str = ""
    groq_model: str = "qwen/qwen3.8-27b"
    groq_vision_model: str = "qwen/qwen3.8-27b"
    groq_stt_model: str = "whisper-large-v3"

    # Rasm tahlili provayderi: "groq" (standart) yoki "gemini" (kalit bo'lsa; xato bo'lsa Groq ga qaytadi)
    vision_provider: str = "groq"
    gemini_api_key: str = ""
    gemini_vision_model: str = "gemini-3.5-flash-lite"
    gemini_text_model: str = "gemini-3.5-flash-lite"

    cloudflare_api_token: str = ""
    cloudflare_account_id: str = ""
    cloudflare_text_model: str = "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
    # Cloudflare bepul reja: kuniga 10 000 neyron (00:00 UTC da yangilanadi)
    cloudflare_daily_neuron_limit: int = 10_000

    # Gemini kunlik so'rov limiti (RPD). Google token limitini e'lon qilmaydi —
    # aniq raqamni Google AI Studio → Rate limit sahifasidan oling va .env ga yozing. 0 = noma'lum.
    gemini_daily_request_limit: int = 0

    # IT eskalatsiya telefonlari (vergul bilan). Faqat og'ir holatda ko'rsatiladi.
    escalation_phones: str = "+998971112233,+998901234567"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def escalation_phone_list(self) -> list[str]:
        return [p.strip() for p in self.escalation_phones.split(",") if p.strip()]

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


@lru_cache
def get_settings() -> Settings:
    return Settings()
