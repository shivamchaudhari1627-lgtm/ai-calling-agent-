import asyncio
import logging
import gspread
from google.oauth2.service_account import Credentials
from tenacity import retry, stop_after_attempt, wait_exponential

from config import Settings
from logger import log_step
from models import InterestedLeadRow, LeadStatus, RawLead

SCOPES = ["https://www.googleapis.com/auth/spreadsheets"]
INTERESTED_HEADERS = [
    "Name",
    "Phone",
    "Gender",
    "Interested Category",
    "Date-Time",
    "Notes",
]


class GoogleSheetsService:
    """Thread-safe async wrapper around gspread for Raw_Leads & Interested_Leads."""

    def __init__(self, settings: Settings, logger: logging.Logger) -> None:
        self.settings = settings
        self.logger = logger
        self._client: gspread.Client | None = None
        self._spreadsheet: gspread.Spreadsheet | None = None

    def _connect_sync(self) -> gspread.Spreadsheet:
        if self._spreadsheet is not None:
            return self._spreadsheet

        creds = Credentials.from_service_account_file(
            self.settings.google_service_account_file,
            scopes=SCOPES,
        )
        self._client = gspread.authorize(creds)
        self._spreadsheet = self._client.open_by_key(self.settings.google_spreadsheet_id)
        return self._spreadsheet

    @retry(stop=stop_after_attempt(3), wait=wait_exponential(multiplier=1, min=2, max=10))
    def _get_pending_sync(self) -> list[RawLead]:
        sheet = self._connect_sync().worksheet(self.settings.raw_leads_sheet_name)
        all_rows = sheet.get_all_values()
        if len(all_rows) <= 1:
            return []

        pending: list[RawLead] = []
        for idx, row in enumerate(all_rows[1:], start=2):
            name = row[0].strip() if len(row) > 0 else ""
            phone = row[1].strip() if len(row) > 1 else ""
            status = row[2].strip() if len(row) > 2 else ""

            if name and phone and status == "":
                pending.append(
                    RawLead(row_number=idx, name=name, phone=phone, status="")
                )
        return pending

    async def get_pending_raw_leads(self) -> list[RawLead]:
        try:
            leads = await asyncio.to_thread(self._get_pending_sync)
            log_step(
                self.logger,
                "SHEET_FETCH",
                f"Fetched {len(leads)} pending lead(s) with blank Status from {self.settings.raw_leads_sheet_name}.",
            )
            return leads
        except Exception as exc:
            log_step(
                self.logger,
                "SHEET_FETCH",
                f"Failed to read {self.settings.raw_leads_sheet_name}: {exc}",
                level="ERROR",
                exc=exc,
            )
            raise

    @retry(stop=stop_after_attempt(3), wait=wait_exponential(multiplier=1, min=2, max=10))
    def _update_status_sync(self, row_number: int, status: LeadStatus) -> None:
        sheet = self._connect_sync().worksheet(self.settings.raw_leads_sheet_name)
        # Column C (index 3) is the Status column in Raw_Leads (Name, Phone, Status)
        sheet.update_cell(row_number, 3, status)

    async def update_lead_status(
        self, row_number: int, phone: str, status: LeadStatus
    ) -> None:
        try:
            await asyncio.to_thread(self._update_status_sync, row_number, status)
            log_step(
                self.logger,
                "STATUS_UPDATE",
                f"Updated {self.settings.raw_leads_sheet_name} row {row_number} Status -> '{status}'.",
                lead_phone=phone,
            )
        except Exception as exc:
            log_step(
                self.logger,
                "STATUS_UPDATE",
                f"Failed to update row {row_number} Status to '{status}': {exc}",
                level="ERROR",
                lead_phone=phone,
                exc=exc,
            )
            raise

    @retry(stop=stop_after_attempt(3), wait=wait_exponential(multiplier=1, min=2, max=10))
    def _append_interested_sync(self, lead_row: InterestedLeadRow) -> None:
        spreadsheet = self._connect_sync()
        try:
            sheet = spreadsheet.worksheet(self.settings.interested_leads_sheet_name)
        except gspread.WorksheetNotFound:
            sheet = spreadsheet.add_worksheet(
                title=self.settings.interested_leads_sheet_name,
                rows=1000,
                cols=len(INTERESTED_HEADERS),
            )
            sheet.append_row(INTERESTED_HEADERS, value_input_option="USER_ENTERED")

        existing_header = sheet.row_values(1)
        if not existing_header:
            sheet.append_row(INTERESTED_HEADERS, value_input_option="USER_ENTERED")

        sheet.append_row(lead_row.to_sheet_row(), value_input_option="USER_ENTERED")

    async def append_interested_lead(self, lead_row: InterestedLeadRow) -> None:
        try:
            await asyncio.to_thread(self._append_interested_sync, lead_row)
            log_step(
                self.logger,
                "INTERESTED_APPEND",
                f"Added interested lead ({lead_row.gender} · {lead_row.interested_category}) to {self.settings.interested_leads_sheet_name}.",
                lead_phone=lead_row.phone,
            )
        except Exception as exc:
            log_step(
                self.logger,
                "INTERESTED_APPEND",
                f"Failed to append interested lead row: {exc}",
                level="ERROR",
                lead_phone=lead_row.phone,
                exc=exc,
            )
            raise
