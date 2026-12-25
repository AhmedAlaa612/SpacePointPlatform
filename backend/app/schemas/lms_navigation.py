from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

StudentNavigationItem = Literal[
    "home",
    "catalog",
    "books",
    "missions",
    "paths",
    "checklists",
    "my-courses",
    "orbit",
    "games",
    "arcade",
    "rocket-lab",
    "drone-soccer",
    "leaderboard",
    "profile",
    "internship-apply",
]

DEFAULT_VISIBLE_STUDENT_NAVIGATION: tuple[StudentNavigationItem, ...] = (
    "home",
    "my-courses",
    "orbit",
    "books",
    "checklists",
    "games",
    "drone-soccer",
    "leaderboard",
    "internship-apply",
)


class StudentNavigationConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    visible_items: list[StudentNavigationItem] = Field(
        default_factory=lambda: list(DEFAULT_VISIBLE_STUDENT_NAVIGATION)
    )
    show_active_program_shortcut: bool = True

    @field_validator("visible_items")
    @classmethod
    def require_home_and_unique_items(
        cls, items: list[StudentNavigationItem]
    ) -> list[StudentNavigationItem]:
        if "home" not in items:
            raise ValueError("Home must remain visible.")
        if len(items) != len(set(items)):
            raise ValueError("Navigation items must be unique.")
        return items
