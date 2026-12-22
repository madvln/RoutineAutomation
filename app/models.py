from datetime import date
from typing import Optional

from pydantic import BaseModel, Field


class ServiceUpdate(BaseModel):
    status: Optional[str] = Field(default=None, max_length=32)
    target_date: Optional[date] = None


class BulkUpdate(BaseModel):
    ids: list[int] = Field(min_length=1)
    status: Optional[str] = Field(default=None, max_length=32)
    target_date: Optional[date] = None
