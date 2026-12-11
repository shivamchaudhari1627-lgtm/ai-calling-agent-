import asyncio
import logging
from dataclasses import dataclass, field
from datetime import datetime
from zoneinfo import ZoneInfo

from config import Settings
from exotel_service import ExotelService
from gemini_live_bridge import GeminiLiveBridge
from logger import log_step
from models import CampaignStateResponse, RawLead
from sheets_service import GoogleSheetsService


@dataclass
class ActiveCallContext:
    lead: RawLead
    call_sid: str
    done_event: asyncio.Event = field(default_factory=asyncio.Event)
    transcript: list[str] = field(default_factory=list)
    exotel_status: str | None = None


class CampaignScheduler:
    """
    Executes outbound calling campaigns row-by-row:
      - Reads only empty-Status rows from Raw_Leads
      - Calls 24/7 with no time-of-day restriction
      - Enforces a 30-second gap between consecutive calls
      - Updates Raw_Leads Status (Called / No Answer / Not Interested)
      - Appends interested customers to Interested_Leads
    """

    def __init__(
        self,
        settings: Settings,
        sheets: GoogleSheetsService,
        exotel: ExotelService,
        gemini: GeminiLiveBridge,
        logger: logging.Logger,
    ) -> None:
        self.settings = settings
        self.sheets = sheets
        self.exotel = exotel
        self.gemini = gemini
        self.logger = logger

        self.running = False
        self._worker_task: asyncio.Task | None = None
        self.active_calls: dict[str, ActiveCallContext] = {}

        self.current_lead_phone: str | None = None
        self.processed_count = 0
        self.interested_count = 0
        self.error_count = 0
        self.last_message = "Idle"

    def get_state(self) -> CampaignStateResponse:
        now = datetime.now(ZoneInfo(self.settings.timezone))
        return CampaignStateResponse(
            running=self.running,
            current_ist_time=now.strftime("%Y-%m-%d %H:%M:%S IST"),
            current_lead_phone=self.current_lead_phone,
            processed_count=self.processed_count,
            interested_count=self.interested_count,
            error_count=self.error_count,
            last_message=self.last_message,
        )

    def start(self) -> None:
        if self.running:
            return
        self.running = True
        self._worker_task = asyncio.create_task(self._run_loop())
        log_step(self.logger, "SYSTEM", "Campaign scheduler started.")

    async def stop(self) -> None:
        self.running = False
        if self._worker_task:
            self._worker_task.cancel()
            try:
                await self._worker_task
            except asyncio.CancelledError:
                pass
            self._worker_task = None
        self.current_lead_phone = None
        self.last_message = "Campaign stopped by user."
        log_step(self.logger, "SYSTEM", "Campaign scheduler stopped.")

    def mark_webhook_completed(self, call_sid: str, exotel_status: str) -> None:
        ctx = self.active_calls.get(call_sid)
        if ctx:
            ctx.exotel_status = exotel_status.lower()
            ctx.done_event.set()

    async def _run_loop(self) -> None:
        while self.running:
            try:
                pending_leads = await self.sheets.get_pending_raw_leads()
            except Exception as exc:
                self.error_count += 1
                self.last_message = f"Sheet fetch failed: {exc}"
                await asyncio.sleep(30)
                continue

            if not pending_leads:
                self.last_message = "All rows in Raw_Leads have been processed. Polling again in 60s."
                log_step(self.logger, "SHEET_FETCH", self.last_message)
                await asyncio.sleep(60)
                continue

            for index, lead in enumerate(pending_leads):
                if not self.running:
                    break

                await self._process_single_lead(lead)

                # Mandatory 30-second gap between two calls
                if self.running and index < len(pending_leads) - 1:
                    self.last_message = f"Waiting {self.settings.call_gap_seconds}s before next call..."
                    log_step(
                        self.logger,
                        "GAP_WAIT",
                        f"Sleeping {self.settings.call_gap_seconds}s before dialing next row.",
                    )
                    await asyncio.sleep(self.settings.call_gap_seconds)

    async def _process_single_lead(self, lead: RawLead) -> None:
        self.current_lead_phone = lead.phone
        self.last_message = f"Dialing {lead.name} ({lead.phone})..."

        try:
            call_sid = await self.exotel.trigger_outbound_call(lead)
            ctx = ActiveCallContext(lead=lead, call_sid=call_sid)
            self.active_calls[call_sid] = ctx

            # Wait for call WebSocket + Exotel terminal webhook (bounded by max duration + buffer)
            try:
                await asyncio.wait_for(
                    ctx.done_event.wait(),
                    timeout=self.settings.max_call_duration_seconds + 45,
                )
            except asyncio.TimeoutError:
                log_step(
                    self.logger,
                    "EXOTEL_DIAL",
                    "Call completion wait timed out; finalizing with captured transcript.",
                    level="WARN",
                    lead_phone=lead.phone,
                    call_sid=call_sid,
                )

            outcome = await self.gemini.analyze_transcript(
                lead=lead,
                transcript=ctx.transcript,
                exotel_terminal_status=ctx.exotel_status,
            )

            # Requirement #3: Update Raw_Leads Status (Called / No Answer / Not Interested)
            await self.sheets.update_lead_status(lead.row_number, lead.phone, outcome.status)
            self.processed_count += 1

            # Requirement #4: If interested, append new row to Interested_Leads
            if outcome.interested:
                interested_row = self.gemini.build_interested_row(lead, outcome)
                await self.sheets.append_interested_lead(interested_row)
                self.interested_count += 1

            self.last_message = f"Completed {lead.name}: Status={outcome.status}"
            self.active_calls.pop(call_sid, None)

        except Exception as exc:
            self.error_count += 1
            self.last_message = f"Error processing {lead.name}: {exc}"
            log_step(
                self.logger,
                "PIPELINE_ERROR",
                f"Unhandled error while processing row {lead.row_number}: {exc}",
                level="ERROR",
                lead_phone=lead.phone,
                exc=exc,
            )
        finally:
            self.current_lead_phone = None
