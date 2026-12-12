from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.lms_navigation import StudentNavigationConfig
from app.services.settings import get_portal_setting, set_portal_setting

STUDENT_NAVIGATION_SETTING_KEY = "lms_student_navigation_config"


async def get_student_navigation_config(db: AsyncSession) -> StudentNavigationConfig:
    raw = await get_portal_setting(db, STUDENT_NAVIGATION_SETTING_KEY)
    if not raw:
        return StudentNavigationConfig()
    return StudentNavigationConfig.model_validate_json(raw)


async def save_student_navigation_config(
    db: AsyncSession, config: StudentNavigationConfig
) -> StudentNavigationConfig:
    await set_portal_setting(db, STUDENT_NAVIGATION_SETTING_KEY, config.model_dump_json())
    await db.commit()
    return config
