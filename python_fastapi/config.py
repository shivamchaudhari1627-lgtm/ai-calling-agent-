from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables / .env file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Server & public webhook URL (e.g. https://your-domain.com)
    app_base_url: str = "https://your-fastapi-domain.com"
    log_level: str = "INFO"
    log_file: str = "logs/vaanidial.log"

    # Google Sheets (Service Account JSON)
    google_service_account_file: str = "service_account.json"
    google_spreadsheet_id: str = "YOUR_GOOGLE_SPREADSHEET_ID"
    raw_leads_sheet_name: str = "Raw_Leads"
    interested_leads_sheet_name: str = "Interested_Leads"

    # Exotel Telephony API
    exotel_api_key: str = ""
    exotel_api_token: str = ""
    exotel_sid: str = ""
    exotel_subdomain: str = "api.exotel.com"
    exotel_caller_id: str = "09513886363"
    exotel_voicebot_app_id: str = "1420128"
    exotel_ring_timeout_seconds: int = 30

    # Gemini Live API & Post-Call Extraction
    gemini_api_key: str = ""
    gemini_live_model: str = "gemini-4-live"
    gemini_analysis_model: str = "gemini-4-hydrogen"
    gemini_voice_name: str = "Kore"
    brand_store_name: str = "VastraBazaar"

    # Pacing & call duration rules (24/7 calling enabled, 30s gap between calls)
    call_gap_seconds: int = 30
    timezone: str = "Asia/Kolkata"
    max_call_duration_seconds: int = 180


@lru_cache
def get_settings() -> Settings:
    return Settings()
