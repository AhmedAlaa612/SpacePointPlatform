"""8-question Inventory Analytics Dashboard endpoint."""

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_storekeeper
from app.db.session import get_db
from app.models.user import User
from app.schemas.inventory.dashboard import InventoryDashboardOut
from app.services.inventory.dashboard import build_inventory_dashboard

router = APIRouter(prefix="/inventory", tags=["inventory-dashboard"])


@router.get("/dashboard", response_model=InventoryDashboardOut)
async def get_inventory_dashboard(
    location_id: uuid.UUID | None = None,
    warehouse_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await build_inventory_dashboard(
        db, location_id=location_id, warehouse_id=warehouse_id
    )
