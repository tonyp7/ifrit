import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, Field, model_validator

from app.models.project import ProjectStatus, ProjectType, ReferenceKind, Uom

# A guardrail against a runaway client or paste, far above what a real project carries.
MAX_PROJECT_REFERENCES = 50
MAX_PROJECT_MANAGERS = 200
MAX_SERVICE_LINE_CONSULTANTS = 1000
# A reorder sends every id the project has, and nothing limits how many milestones or
# references that is, so these are far above what a project could realistically hold.
MAX_BILLING_MILESTONE_ORDER_IDS = 1000
MAX_PROJECT_REFERENCE_ORDER_IDS = 1000
# What the name columns hold: a longer one would fail in the database, as a server error.
_NAME_MAX = 255
_REFERENCE_VALUE_MAX = 255
_REFERENCE_LABEL_MAX = 100
_MILESTONE_DESCRIPTION_MAX = 255


class ProjectReferenceWrite(BaseModel):
    kind: ReferenceKind
    # Required for `custom` and forbidden for every other kind, whose name is the kind.
    label: str | None = None
    value: str

    @model_validator(mode="after")
    def check_fields(self) -> ProjectReferenceWrite:
        self.value = self.value.strip()
        if not self.value:
            raise ValueError("value must not be empty")
        if len(self.value) > _REFERENCE_VALUE_MAX:
            raise ValueError(f"value must be at most {_REFERENCE_VALUE_MAX} characters")
        if self.kind == "custom":
            label = (self.label or "").strip()
            if not label:
                raise ValueError("label is required for a custom reference")
            if len(label) > _REFERENCE_LABEL_MAX:
                raise ValueError(
                    f"label must be at most {_REFERENCE_LABEL_MAX} characters"
                )
            self.label = label
        elif self.label is not None:
            raise ValueError("label is only allowed on a custom reference")
        return self


class ProjectWrite(BaseModel):
    name: str = Field(max_length=_NAME_MAX)
    vendor_company_id: uuid.UUID
    client_company_id: uuid.UUID
    invoicing_currency: str
    project_type: ProjectType
    status: ProjectStatus = "draft"
    # Held/saved as part of the Project itself, not a separate child-entity flow with
    # its own create/update/delete endpoints.
    project_manager_ids: list[uuid.UUID] = Field(
        default_factory=list, max_length=MAX_PROJECT_MANAGERS
    )

    @model_validator(mode="after")
    def check_name(self) -> ProjectWrite:
        if not self.name.strip():
            raise ValueError("name must not be empty")
        return self


class ProjectListItem(BaseModel):
    id: uuid.UUID
    name: str
    status: ProjectStatus
    project_type: ProjectType
    client_company_id: uuid.UUID | None
    client_company_name: str | None
    vendor_company_id: uuid.UUID | None
    vendor_company_name: str | None
    created_at: datetime


class ProjectListResponse(BaseModel):
    items: list[ProjectListItem]
    total: int
    page: int
    page_size: int


class ServiceLineWrite(BaseModel):
    name: str | None = Field(default=None, max_length=_NAME_MAX)
    quantity: Decimal
    uom: Uom
    unit_price: Decimal
    user_ids: list[uuid.UUID] = Field(
        default_factory=list, max_length=MAX_SERVICE_LINE_CONSULTANTS
    )

    @model_validator(mode="after")
    def check_amounts(self) -> ServiceLineWrite:
        if self.quantity <= 0:
            raise ValueError("quantity must be greater than zero")
        if self.unit_price < 0:
            raise ValueError("unit_price must not be negative")
        return self


class ServiceLineConsultantOut(BaseModel):
    id: uuid.UUID
    full_name: str
    # False for a since-deleted user who is still on the line (history): shown in red
    # and removable, but can't be saved back onto a line.
    is_active: bool


class ProjectManagerOut(BaseModel):
    id: uuid.UUID
    full_name: str


class ServiceLineOut(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    name: str | None
    quantity: Decimal
    uom: Uom
    unit_price: Decimal
    value: Decimal
    is_active: bool
    users: list[ServiceLineConsultantOut]


# NUMERIC(14, 4) holds at most 10 integer digits: anything larger would fail in the
# database rather than as a validation error.
_MILESTONE_VALUE_LIMIT = Decimal(10) ** 10


class BillingMilestoneWrite(BaseModel):
    description: str = Field(max_length=_MILESTONE_DESCRIPTION_MAX)
    due_date: date | None = None
    # No percentage: it is always derived from the project's current contract value, so
    # storing one would let it drift from the value it was computed from.
    value: Decimal

    @model_validator(mode="after")
    def check_fields(self) -> BillingMilestoneWrite:
        if not self.description.strip():
            raise ValueError("description must not be empty")
        if self.value < 0:
            raise ValueError("value must not be negative")
        if self.value >= _MILESTONE_VALUE_LIMIT:
            raise ValueError("value is too large")
        return self


class BillingMilestoneOrder(BaseModel):
    # The project's complete list of milestone ids, in the new order.
    ids: list[uuid.UUID] = Field(max_length=MAX_BILLING_MILESTONE_ORDER_IDS)


class BillingMilestoneOut(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    description: str
    due_date: date | None
    value: Decimal
    position: int


class ProjectReferenceOrder(BaseModel):
    # The project's complete list of reference ids, in the new order.
    ids: list[uuid.UUID] = Field(max_length=MAX_PROJECT_REFERENCE_ORDER_IDS)


class ProjectReferenceOut(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    kind: ReferenceKind
    # Only on a `custom` reference.
    label: str | None
    value: str
    position: int


class ProjectDetail(BaseModel):
    id: uuid.UUID
    name: str
    # Null only on a duplicate whose source company was soft-deleted. A non-null company
    # with *_is_active = false is still a valid link, but must be replaced on next edit.
    vendor_company_id: uuid.UUID | None
    vendor_company_name: str | None
    vendor_company_is_active: bool | None
    client_company_id: uuid.UUID | None
    client_company_name: str | None
    client_company_is_active: bool | None
    invoicing_currency: str
    project_type: ProjectType
    status: ProjectStatus
    is_active: bool
    created_at: datetime
    updated_at: datetime
    service_lines: list[ServiceLineOut]
    project_managers: list[ProjectManagerOut]
    # In saved order.
    project_references: list[ProjectReferenceOut]
    # In saved order. Always empty unless the project is Fixed Price.
    billing_milestones: list[BillingMilestoneOut]
    total_value: Decimal
