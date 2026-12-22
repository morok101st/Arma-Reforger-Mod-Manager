from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, computed_field

from app.schema_enums import ModStatus, TrackingReason


class ModCreate(BaseModel):
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{3,80}$")
    current_version: str | None = Field(default=None, max_length=80)
    pinned: bool = False


class UserModUpdate(BaseModel):
    current_version: str | None = Field(default=None, max_length=80)
    pinned: bool | None = None
    is_core: bool | None = None
    load_order: int | None = Field(default=None, ge=0, le=999999)


class ModVersionSelection(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    current_version: str = Field(min_length=1, max_length=80)
    latest_version: str = Field(min_length=1, max_length=80)


class DependencyRead(BaseModel):
    id: str | None = None
    name: str
    url: str | None = None


class ModReferenceRead(BaseModel):
    id: str
    name: str | None = None
    source_url: str | None = None


class ModVersionRead(BaseModel):
    id: int
    version: str
    changelog: str | None
    published_at: datetime | None
    last_modified_at: datetime | None
    created_at: datetime

    model_config = {"from_attributes": True}


class ModRead(BaseModel):
    export_position: int | None = None
    export_order_mode: str = Field(default="independent", json_schema_extra={"deprecated": True, "description": "Compatibility field; use order_mode."})
    derived_modsets_count: int = Field(default=0, json_schema_extra={"deprecated": True, "description": "Compatibility field; use child_modsets_count."})
    inherited_from_modset_id: int | None = Field(default=None, json_schema_extra={"deprecated": True, "description": "Compatibility field; use parent_modset_id."})
    inherited_from_modset_name: str | None = Field(default=None, json_schema_extra={"deprecated": True, "description": "Compatibility field; use parent_modset_name."})
    id: str
    name: str | None
    summary: str | None
    description: str | None
    latest_version: str | None
    metadata_refresh_pending: bool = False
    game_version: str | None
    size: str | None
    dependencies: list[DependencyRead]
    dependents: list[ModReferenceRead] = Field(default_factory=list)
    source_url: str | None
    last_checked: datetime | None
    current_version: str | None
    pinned: bool
    is_core: bool
    dependency_origin: bool
    load_order: int
    is_dependency: bool
    tracking_reason: TrackingReason
    blocking_dependents: list[ModReferenceRead] = Field(default_factory=list)
    core_dependents: list[ModReferenceRead] = Field(default_factory=list)
    delete_blocked: bool = False
    status: ModStatus
    versions: list[ModVersionRead] = []

    @computed_field
    @property
    def parent_modset_id(self) -> int | None:
        return self.inherited_from_modset_id

    @computed_field
    @property
    def parent_modset_name(self) -> str | None:
        return self.inherited_from_modset_name

    @computed_field
    @property
    def child_modsets_count(self) -> int:
        return self.derived_modsets_count

    @computed_field
    @property
    def order_mode(self) -> Literal["parent", "independent"]:
        return "parent" if self.export_order_mode == "base" else "independent"


class RefreshResult(BaseModel):
    refreshed: int
    failed: dict[str, str]


class ModRefreshJobRead(BaseModel):
    mod_id: str
    modset_id: int
    attempt: str
    state: Literal["queued", "running", "succeeded", "failed"]
    requested_at: datetime
    started_at: datetime | None
    completed_at: datetime | None
    error: str | None

    model_config = {"from_attributes": True}
