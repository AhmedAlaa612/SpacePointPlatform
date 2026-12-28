"""LMS routers — student surface (LM1-3) + authoring surface (LM1-5).

Aggregate so main.py mounts one set of `/lms` routes.
"""

from fastapi import APIRouter

from app.routers.lms.admin import router as admin_router
from app.routers.lms.admin_hints import router as admin_hints_router
from app.routers.lms.arcade import router as arcade_router
from app.routers.lms.books import router as books_router
from app.routers.lms.checkout import router as checkout_router
from app.routers.lms.cohort_quiz_admin import router as cohort_quiz_admin_router
from app.routers.lms.hints import router as hints_router
from app.routers.lms.instructor import router as instructor_router
from app.routers.lms.kit_handover import router as kit_handover_router
from app.routers.lms.orbit import router as orbit_router
from app.routers.lms.orbit_admin import admin_orbit_router, instructor_orbit_router
from app.routers.lms.public import router as public_router
from app.routers.lms.student import router as student_router
from app.routers.lms.support import router as support_router
from app.routers.lms.video import router as video_router

router = APIRouter()
router.include_router(public_router)
router.include_router(student_router)
router.include_router(hints_router)
router.include_router(kit_handover_router)
router.include_router(admin_router)
router.include_router(admin_hints_router)
router.include_router(cohort_quiz_admin_router)
router.include_router(instructor_router)
router.include_router(arcade_router)
router.include_router(orbit_router)
router.include_router(admin_orbit_router)
router.include_router(instructor_orbit_router)
router.include_router(books_router)
router.include_router(video_router)
router.include_router(checkout_router)
router.include_router(support_router)
