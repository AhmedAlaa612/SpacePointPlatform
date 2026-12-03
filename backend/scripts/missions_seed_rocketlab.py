"""Seed the RocketLab Aerospace & Propulsion mission (`kind = "rocketlab"`, single Standard variant).

Usage:
  python -m scripts.missions_seed_rocketlab
"""

from __future__ import annotations

import asyncio
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import AsyncSessionLocal
from app.models.missions.mission import Mission, MissionVariant
from app.models.user import User

ROCKETLAB_MISSION_SLUG = "rocketlab-propulsion-flight"


async def ensure_seeded(db: AsyncSession) -> Mission:
    existing = (
        await db.execute(select(Mission).where(Mission.slug == ROCKETLAB_MISSION_SLUG))
    ).scalars().first()
    if existing is not None:
        return existing

    author = (
        await db.execute(select(User).where(User.roles.any("operations")).limit(1))
    ).scalars().first() or (await db.execute(select(User).limit(1))).scalars().first()
    if author is None:
        raise RuntimeError("No users found in database; create an admin/operations user first.")

    mission = Mission(
        id=uuid.uuid4(),
        title="RocketLab: Propulsion, Vehicles & Flight",
        slug=ROCKETLAB_MISSION_SLUG,
        summary="Design water, model, and high-power rockets, simulate propulsion cycles, and run Race 2 Space hot-fire tests.",
        description=(
            "Complete seven progressive aerospace engineering modules: Rocketry Basics, Aircraft vs Rocket Dynamics, "
            "Propulsion Lab, Engines & Launch Vehicles, Vehicle Design & Simulation, Flight Campaign & Analysis, "
            "and Race 2 Space Hybrid Static-Fire Test Bench."
        ),
        kind="rocketlab",
        team_policy="either",
        status="published",
        access_mode="open",
        track="aerospace",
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
        config={"classes": ["water", "model", "hpr"]},
    )
    db.add(variant)
    await db.flush()
    return mission


async def main() -> None:
    async with AsyncSessionLocal() as db:
        m = await ensure_seeded(db)
        await db.commit()
        count = await db.scalar(select(func.count(MissionVariant.id)).where(MissionVariant.mission_id == m.id))
        print(f"Seeded RocketLab mission '{m.title}' ({m.id}) with {count} variant(s).")


if __name__ == "__main__":
    asyncio.run(main())
