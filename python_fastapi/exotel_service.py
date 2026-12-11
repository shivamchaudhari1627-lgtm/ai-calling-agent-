import logging
import httpx
from tenacity import retry, stop_after_attempt, wait_exponential

from config import Settings
from logger import log_step
from models import RawLead


class ExotelService:
    """Initiates outbound calls via Exotel Connect API and routes audio to FastAPI Voicebot WebSocket."""

    def __init__(self, settings: Settings, logger: logging.Logger) -> None:
        self.settings = settings
        self.logger = logger

    @retry(stop=stop_after_attempt(2), wait=wait_exponential(multiplier=1, min=2, max=6))
    async def trigger_outbound_call(self, lead: RawLead) -> str:
        """
        Triggers an outbound Exotel call connecting the customer's number (`From`)
        to an Exotel Voicebot Applet (`Url`), which opens a WebSocket back to
        `/exotel/media-stream` with `CustomField` carrying lead metadata.
        """
        if not all([
            self.settings.exotel_api_key,
            self.settings.exotel_api_token,
            self.settings.exotel_sid,
            self.settings.exotel_caller_id,
            self.settings.exotel_voicebot_app_id,
        ]):
            raise RuntimeError(
                "Exotel credentials missing. Configure EXOTEL_API_KEY, EXOTEL_API_TOKEN, "
                "EXOTEL_SID, EXOTEL_CALLER_ID, and EXOTEL_VOICEBOT_APP_ID in .env."
            )

        endpoint = (
            f"https://{self.settings.exotel_subdomain}/v1/Accounts/"
            f"{self.settings.exotel_sid}/Calls/connect.json"
        )
        exotel_applet_url = (
            f"http://my.exotel.com/{self.settings.exotel_sid}/exoml/start_voice/"
            f"{self.settings.exotel_voicebot_app_id}"
        )
        status_callback_url = f"{self.settings.app_base_url.rstrip('/')}/exotel/webhook"

        payload = {
            "From": lead.phone,
            "CallerId": self.settings.exotel_caller_id,
            "Url": exotel_applet_url,
            "TimeOut": str(self.settings.exotel_ring_timeout_seconds),
            "TimeLimit": str(self.settings.max_call_duration_seconds),
            "StatusCallback": status_callback_url,
            "StatusCallbackEvents[0]": "terminal",
            "CustomField": f"row={lead.row_number}|name={lead.name}|phone={lead.phone}",
        }

        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                response = await client.post(
                    endpoint,
                    auth=(self.settings.exotel_api_key, self.settings.exotel_api_token),
                    data=payload,
                )
                response.raise_for_status()
                body = response.json()
                call_sid = body.get("Call", {}).get("Sid")
                if not call_sid:
                    raise ValueError(f"Exotel response missing Call.Sid: {body}")

                log_step(
                    self.logger,
                    "EXOTEL_DIAL",
                    f"Initiated outbound Exotel call for {lead.name}.",
                    lead_phone=lead.phone,
                    call_sid=call_sid,
                )
                return call_sid
        except Exception as exc:
            log_step(
                self.logger,
                "EXOTEL_DIAL",
                f"Exotel outbound call failed for {lead.name}: {exc}",
                level="ERROR",
                lead_phone=lead.phone,
                exc=exc,
            )
            raise
