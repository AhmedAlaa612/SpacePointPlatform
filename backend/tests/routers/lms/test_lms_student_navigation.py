import uuid

import pytest
from fastapi import status as http_status

from app.core.security import create_access_token
from app.models.user import User

STUDENT_NAVIGATION_URL = "/lms/student-navigation"
ADMIN_STUDENT_NAVIGATION_URL = "/lms/admin/student-navigation"


async def _user(db, *, roles: list[str]) -> User:
    user = User(
        id=uuid.uuid4(),
        full_name="Student Navigation User",
        email=f"student-navigation-{uuid.uuid4().hex[:8]}@example.com",
        password_hash="not-a-real-hash",
        roles=roles,
        status="active",
    )
    db.add(user)
    await db.flush()
    return user


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role_values)}"}


@pytest.mark.asyncio
async def test_student_navigation_defaults_and_ops_updates_are_shared(db, client):
    ops = await _user(db, roles=["operations"])
    student = await _user(db, roles=["student"])

    unauthenticated = await client.get(STUDENT_NAVIGATION_URL)
    assert unauthenticated.status_code == http_status.HTTP_401_UNAUTHORIZED

    default_response = await client.get(STUDENT_NAVIGATION_URL, headers=_headers(student))
    assert default_response.status_code == http_status.HTTP_200_OK
    assert default_response.json() == {
        "visible_items": [
            "home",
            "my-courses",
            "orbit",
            "books",
            "checklists",
            "games",
            "drone-soccer",
            "leaderboard",
            "internship-apply",
        ],
        "show_active_program_shortcut": True,
    }

    updated_config = {
        "visible_items": ["home", "missions", "profile", "internship-apply"],
        "show_active_program_shortcut": False,
    }
    update_response = await client.put(
        ADMIN_STUDENT_NAVIGATION_URL,
        headers=_headers(ops),
        json=updated_config,
    )
    assert update_response.status_code == http_status.HTTP_200_OK
    assert update_response.json() == updated_config

    student_response = await client.get(STUDENT_NAVIGATION_URL, headers=_headers(student))
    assert student_response.status_code == http_status.HTTP_200_OK
    assert student_response.json() == updated_config

    admin_response = await client.get(
        ADMIN_STUDENT_NAVIGATION_URL,
        headers=_headers(ops),
    )
    assert admin_response.status_code == http_status.HTTP_200_OK
    assert admin_response.json() == updated_config


@pytest.mark.asyncio
async def test_student_navigation_update_requires_operations(db, client):
    student = await _user(db, roles=["student"])
    facilitator = await _user(db, roles=["facilitator"])

    config = {"visible_items": ["home"], "show_active_program_shortcut": True}
    for user in (student, facilitator):
        response = await client.put(
            ADMIN_STUDENT_NAVIGATION_URL,
            headers=_headers(user),
            json=config,
        )
        assert response.status_code == http_status.HTTP_403_FORBIDDEN


@pytest.mark.asyncio
async def test_student_navigation_rejects_missing_home_and_unknown_items(db, client):
    ops = await _user(db, roles=["operations"])

    missing_home = await client.put(
        ADMIN_STUDENT_NAVIGATION_URL,
        headers=_headers(ops),
        json={"visible_items": ["books"], "show_active_program_shortcut": True},
    )
    assert missing_home.status_code == http_status.HTTP_422_UNPROCESSABLE_ENTITY

    unknown_item = await client.put(
        ADMIN_STUDENT_NAVIGATION_URL,
        headers=_headers(ops),
        json={"visible_items": ["home", "not-a-student-route"], "show_active_program_shortcut": True},
    )
    assert unknown_item.status_code == http_status.HTTP_422_UNPROCESSABLE_ENTITY
