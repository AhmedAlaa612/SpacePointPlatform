"""Seed the Drone Engineering & Flight Lab mission (`kind = "drone"`, single Standard variant).

Usage:
  python -m scripts.missions_seed_drone
"""

from __future__ import annotations

import asyncio
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import AsyncSessionLocal
from app.models.missions.mission import Mission, MissionVariant
from app.models.user import User

DRONE_MISSION_SLUG = "drone-bench-engineering"


async def ensure_seeded(db: AsyncSession) -> Mission:
    existing = (
        await db.execute(select(Mission).where(Mission.slug == DRONE_MISSION_SLUG))
    ).scalars().first()
    if existing is not None:
        return existing

    author = (
        await db.execute(
            select(User).where(User.roles.any("operations")).limit(1)
        )
    ).scalars().first() or (await db.execute(select(User).limit(1))).scalars().first()
    if author is None:
        raise RuntimeError("No users found in database; create an admin/operations user first.")

    mission = Mission(
        id=uuid.uuid4(),
        title="Drone Engineering & Flight Lab",
        slug=DRONE_MISSION_SLUG,
        summary="Design, wire, program, and fly a quadcopter from bench power checks to live Drone Soccer.",
        description=(
            "Progress through six structured engineering phases across CrazyF411 AIO and custom ESP32 builds: "
            "Drone Foundations, Electrical Bench & Smoke Stopper Checks, Two-Layer PCB Design, "
            "Mechanical Assembly & CG Balance, Flight Firmware & Betaflight Setup, and Flight Lab + Drone Soccer."
        ),
        kind="drone",
        team_policy="either",
        status="published",
        access_mode="open",
        track="aerial-robotics",
        authored_by=author.id,
    )
    db.add(mission)
    await db.flush()

    variant = MissionVariant(
        id=uuid.uuid4(),
        mission_id=mission.id,
        label="Standard",
        position=1,
        points=300,
        config={"kits": ["aio", "bl", "br"], "soccer_mass_limit_g": 110},
    )
    db.add(variant)
    await db.flush()
    return mission


async def main() -> None:
    async with AsyncSessionLocal() as db:
        m = await ensure_seeded(db)
        await db.commit()
        count = await db.scalar(select(func.count(MissionVariant.id)).where(MissionVariant.mission_id == m.id))
        print(f"Seeded Drone Bench mission '{m.title}' ({m.id}) with {count} variant(s).")


if __name__ == "__main__":
    asyncio.run(main())
