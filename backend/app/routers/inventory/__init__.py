from fastapi import APIRouter

from app.routers.inventory.catalog import router as catalog_router
from app.routers.inventory.checks import router as checks_router
from app.routers.inventory.clients import router as clients_router
from app.routers.inventory.commercial_docs import router as commercial_docs_router
from app.routers.inventory.coverage import router as coverage_router
from app.routers.inventory.custody import router as custody_router
from app.routers.inventory.dashboard import router as dashboard_router
from app.routers.inventory.equipment import router as equipment_router
from app.routers.inventory.fulfilment import router as fulfilment_router
from app.routers.inventory.holdings import router as holdings_router
from app.routers.inventory.public import router as public_router
from app.routers.inventory.kits import router as kits_router
from app.routers.inventory.logistics import router as logistics_router
from app.routers.inventory.procurement import router as procurement_router
from app.routers.inventory.stock import router as stock_router
from app.routers.inventory.support_tickets import router as support_tickets_router
from app.routers.inventory.vendors import router as vendors_router

# Every sub-router already carries the "/inventory" prefix — no extra prefix
# here or at the app.include_router call. No "/api" anywhere; nginx strips it.
router = APIRouter()
router.include_router(dashboard_router)
router.include_router(catalog_router)
router.include_router(kits_router)
router.include_router(stock_router)
router.include_router(vendors_router)
router.include_router(procurement_router)
router.include_router(clients_router)
router.include_router(commercial_docs_router)
router.include_router(coverage_router)
router.include_router(support_tickets_router)
router.include_router(logistics_router)
router.include_router(checks_router)
router.include_router(custody_router)
router.include_router(equipment_router)
router.include_router(fulfilment_router)
router.include_router(holdings_router)
# Mounts at /public/kit/*, not /inventory/* — it's unauthenticated, and the
# app already groups no-auth routes under /public (see routers/sessions/public.py).
router.include_router(public_router)
