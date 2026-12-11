from typing import Literal, Optional
from pydantic import BaseModel, Field

LeadStatus = Literal["Called", "No Answer", "Not Interested"]
GenderCategory = Literal["Men", "Women", "Kids"]


class RawLead(BaseModel):
    row_number: int = Field(..., ge=2, description="1-indexed row in Raw_Leads sheet")
    name: str
    phone: str
    status: str = ""


class CallOutcome(BaseModel):
    status: LeadStatus = Field(
        ...,
        description="Final call status: Called, No Answer, or Not Interested",
    )
    interested: bool = Field(
        default=False,
        description="True only if customer explicitly expressed interest in products",
    )
    gender: GenderCategory = Field(
        default="Men",
        description="Target apparel segment: Men, Women, or Kids",
    )
    interested_category: str = Field(
        default="",
        description="Specific product category customer asked about",
    )
    notes: str = Field(
        default="",
        description="Concise summary of customer interest, preferences, or callback time",
    )


class InterestedLeadRow(BaseModel):
    name: str
    phone: str
    gender: GenderCategory
    interested_category: str
    date_time: str
    notes: str

    def to_sheet_row(self) -> list[str]:
        return [
            self.name,
            self.phone,
            self.gender,
            self.interested_category,
            self.date_time,
            self.notes,
        ]


class CampaignStateResponse(BaseModel):
    running: bool
    current_ist_time: str
    current_lead_phone: Optional[str] = None
    processed_count: int = 0
    interested_count: int = 0
    error_count: int = 0
    last_message: str = ""
