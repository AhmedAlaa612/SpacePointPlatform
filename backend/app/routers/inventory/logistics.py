"""Shop Logistics, Jeebly Rate Card, Warehouse Pickup & Store Visibility routes (M3)."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_storekeeper
from app.db.session import get_db
from app.models.user import User
from app.schemas.inventory.logistics import (
    LogisticsSimulateIn,
    LogisticsSimulateOut,
    ShopLogisticsSettingsOut,
    ShopLogisticsSettingsUpdate,
)
from app.services.inventory.logistics import (
    get_logistics_config,
    get_logistics_settings,
    simulate_shipping,
    update_logistics_settings,
)

router = APIRouter(prefix="/inventory/logistics", tags=["inventory-logistics"])


@router.get("/settings", response_model=ShopLogisticsSettingsOut)
async def get_logistics_settings_route(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    return await get_logistics_settings(db)


@router.put("/settings", response_model=ShopLogisticsSettingsOut)
async def update_logistics_settings_route(
    body: ShopLogisticsSettingsUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_storekeeper),
):
    store_visible_arg = body.store_visible
    if body.store_visible is not None:
        roles = set(current_user.role_values or [])
        if not (roles & {"admin", "coo", "operations"}):
            current = await get_logistics_settings(db)
            if bool(body.store_visible) != bool(current.store_visible):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only operations, COO, or admin can freeze or unfreeze the store",
                )
            store_visible_arg = None
    return await update_logistics_settings(
        db, store_visible=store_visible_arg, config=body.config
    )


@router.post("/simulate", response_model=LogisticsSimulateOut)
async def simulate_logistics_route(
    body: LogisticsSimulateIn,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_storekeeper),
):
    config = await get_logistics_config(db)
    return simulate_shipping(
        config,
        order_subtotal_aed=body.order_subtotal_aed,
        weight_kg=body.weight_kg,
        delivery_option_id=body.delivery_option_id,
        is_remote=body.is_remote,
    )
