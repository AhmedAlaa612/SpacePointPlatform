"""Host-application adapter protocol for the standalone Forms module."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Protocol
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.forms.models import Form, FormSubmission


@dataclass(frozen=True)
class FormsActor:
    """Normalized authenticated actor resolved by the host application."""

    user_id: UUID
    tenant_id: UUID | None
    is_super_admin: bool
    can_manage_forms: bool
    display_name: str | None = None


class FormsHostAdapter(Protocol):
    """Thin seam connecting the reusable Forms core to any host portal."""

    def get_actor_dependency(self) -> Callable[..., Any]:
        """Return a FastAPI dependency that resolves ``FormsActor`` (or raises 401/403)."""
        ...

    def get_optional_user_id_dependency(self) -> Callable[..., Any]:
        """Return a FastAPI dependency that resolves ``UUID | None`` for public routes."""
        ...

    async def upload_file(
        self,
        *,
        bucket: str,
        path: str,
        content: bytes,
        content_type: str,
    ) -> str:
        """Persist bytes and return a resolvable URL (or durable storage path)."""
        ...

    async def sign_url(
        self,
        *,
        bucket: str,
        path: str,
        expires_in: int = 3600,
    ) -> str:
        """Return a time-limited URL for a stored file object."""
        ...

    async def delete_file(self, *, bucket: str, path: str) -> None:
        """Delete a stored file object."""
        ...

    async def list_dynamic_options(
        self,
        db: AsyncSession,
        *,
        provider_key: str,
        tenant_id: UUID | None,
    ) -> list[dict[str, Any]]:
        """Phase 2 seam: supply live host records for dynamic choice blocks."""
        ...

    async def on_submission_committed(
        self,
        db: AsyncSession,
        *,
        form: Form,
        submission: FormSubmission,
    ) -> None:
        """Phase 2 seam: run post-submit attribute mapping inside the same DB session."""
        ...

    async def send_email(
        self,
        *,
        to: str,
        subject: str,
        html_body: str,
        attachments: list[tuple[str, bytes, str]] | None = None,
    ) -> None:
        """Send a transactional HTML email with optional binary attachments."""
        ...

    def get_frontend_base_url(self) -> str:
        """Return the host portal frontend base URL (without trailing slash)."""
        ...

    async def create_checkout_session(
        self,
        *,
        currency: str,
        line_items: list[dict[str, Any]],
        success_url: str,
        cancel_url: str,
        customer_email: str | None,
        metadata: dict[str, str],
        allow_promotion_codes: bool,
        automatic_tax: bool = False,
        idempotency_key: str,
    ) -> dict[str, str]:
        """Create a hosted Stripe Checkout session and return ``{session_id, checkout_url}``."""
        ...

    async def retrieve_checkout_session(self, session_id: str) -> dict[str, Any]:
        """Retrieve a normalized Stripe Checkout session payload."""
        ...

    def construct_stripe_webhook_event(self, payload: bytes, sig_header: str) -> dict[str, Any]:
        """Verify and parse a Stripe webhook event, returning ``{type, data}``."""
        ...
