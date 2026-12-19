"""Sales & Business Development Partner routers mounted under /sales."""

from fastapi import APIRouter

from app.routers.sales import admin, onboarding, partner

router = APIRouter(prefix="/sales", tags=["sales"])
router.include_router(onboarding.router)
router.include_router(partner.router)
router.include_router(admin.router)
