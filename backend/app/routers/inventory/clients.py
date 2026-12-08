"""Inventory Clients Hub routes (Individuals & Organizations)."""

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_admin, require_inventory_manage, require_storekeeper
from app.db.session import get_db
from app.models.user import User
from app.schemas.inventory.clients import (
    ClientIndividualCreate,
    ClientIndividualDetailOut,
    ClientIndividualOut,
    ClientIndividualUpdate,
    ClientOrganizationCreate,
    ClientOrganizationDetailOut,
    ClientOrganizationOut,
    ClientOrganizationUpdate,
)
from app.schemas.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PaginatedResponse, slice_page
from app.services.inventory.clients import (
    create_individual_client,
    create_organization_client,
    delete_individual_client,
    get_individual_client_detail,
    get_organization_client_detail,
    list_individual_clients,
    list_organization_clients,
    update_individual_client,
    update_organization_client,
)

router = APIRouter(prefix="/inventory/clients", tags=["inventory-clients"])


@router.get("/individuals/paged", response_model=PaginatedResponse[ClientIndividualOut])
async def list_individual_clients_paged_route(
    q: str | None = None,
    clients_only: bool = Query(default=True),
    stage: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    rows = await list_individual_clients(
        db, q=q, clients_only=clients_only, stage=stage, limit=5000, offset=0
    )
    return slice_page(rows, page=page, page_size=page_size)


@router.get("/individuals", response_model=list[ClientIndividualOut])
async def list_individual_clients_route(
    q: str | None = None,
    clients_only: bool = Query(default=True),
    stage: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await list_individual_clients(
        db, q=q, clients_only=clients_only, stage=stage, limit=limit, offset=offset
    )


@router.post(
    "/individuals",
    response_model=ClientIndividualDetailOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_individual_client_route(
    body: ClientIndividualCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    return await create_individual_client(
        db, actor_user_id=current_user.id, data=body.model_dump()
    )


@router.get("/individuals/{contact_id}", response_model=ClientIndividualDetailOut)
async def get_individual_client_route(
    contact_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await get_individual_client_detail(db, contact_id)


@router.patch("/individuals/{contact_id}", response_model=ClientIndividualDetailOut)
async def update_individual_client_route(
    contact_id: uuid.UUID,
    body: ClientIndividualUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await update_individual_client(
        db, contact_id=contact_id, data=body.model_dump(exclude_unset=True)
    )


@router.delete("/individuals/{contact_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_individual_client_route(
    contact_id: uuid.UUID,
    mode: Literal["hard", "hide"] = Query(default="hard"),
    delete_records: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    await delete_individual_client(
        db,
        contact_id=contact_id,
        mode=mode,
        delete_records=delete_records,
        actor_user_id=current_user.id,
    )
    return None


@router.get("/organizations", response_model=list[ClientOrganizationOut])
async def list_organization_clients_route(
    q: str | None = None,
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await list_organization_clients(db, q=q, limit=limit, offset=offset)


@router.post(
    "/organizations",
    response_model=ClientOrganizationDetailOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_organization_client_route(
    body: ClientOrganizationCreate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await create_organization_client(db, data=body.model_dump())


@router.get("/organizations/{org_id}", response_model=ClientOrganizationDetailOut)
async def get_organization_client_route(
    org_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await get_organization_client_detail(db, org_id)


@router.patch("/organizations/{org_id}", response_model=ClientOrganizationDetailOut)
async def update_organization_client_route(
    org_id: uuid.UUID,
    body: ClientOrganizationUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_inventory_manage),
):
    return await update_organization_client(
        db, org_id=org_id, data=body.model_dump(exclude_unset=True)
    )
