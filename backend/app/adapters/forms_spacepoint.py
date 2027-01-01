"""SpacePoint host adapter for the standalone Forms & Survey module."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.dependencies import get_current_active_user, get_current_user_optional
from app.models.user import User
from app.modules.forms.adapter_protocol import FormsActor
from app.modules.forms.models import Form, FormSubmission
from app.services import email as email_service
from app.services import storage
from app.services.org_access import ORG_MANAGER_ROLES

_ORG_READ_ONLY_ROLES = frozenset({"instructor", "judge", "observer"})


class SpacePointFormsAdapter:
    """Thin adapter binding the standalone Forms core to SpacePoint auth & storage."""

    def get_actor_dependency(self):
        async def _resolve_actor(
            current_user: User = Depends(get_current_active_user),
        ) -> FormsActor:
            roles = set(current_user.role_values)
            if "admin" in roles:
                return FormsActor(
                    user_id=current_user.id,
                    tenant_id=None,
                    is_super_admin=True,
                    can_manage_forms=True,
                    display_name=current_user.full_name,
                )
            if "operations" in roles:
                return FormsActor(
                    user_id=current_user.id,
                    tenant_id=None,
                    is_super_admin=False,
                    can_manage_forms=True,
                    display_name=current_user.full_name,
                )
            if current_user.organization_id is not None:
                org_roles = set(current_user.org_roles or [])
                if current_user.org_role:
                    org_roles.add(current_user.org_role)
                is_manager = bool(org_roles.intersection(ORG_MANAGER_ROLES))
                is_legacy_org_manager = (
                    "organization" in roles
                    and (not org_roles or not org_roles.issubset(_ORG_READ_ONLY_ROLES))
                )
                if is_manager or is_legacy_org_manager:
                    return FormsActor(
                        user_id=current_user.id,
                        tenant_id=current_user.organization_id,
                        is_super_admin=False,
                        can_manage_forms=True,
                        display_name=current_user.full_name,
                    )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Form management access required",
            )

        return _resolve_actor

    def get_optional_user_id_dependency(self):
        async def _resolve_optional_user_id(
            current_user: User | None = Depends(get_current_user_optional),
        ) -> UUID | None:
            return current_user.id if current_user is not None else None

        return _resolve_optional_user_id

    async def upload_file(
        self,
        *,
        bucket: str,
        path: str,
        content: bytes,
        content_type: str,
    ) -> str:
        return await storage.upload_file(bucket, path, content, content_type)

    async def sign_url(
        self,
        *,
        bucket: str,
        path: str,
        expires_in: int = 3600,
    ) -> str:
        return await storage.get_signed_url(bucket, path, expires_in)

    async def delete_file(self, *, bucket: str, path: str) -> None:
        await storage.delete_file(bucket, path)

    async def list_dynamic_options(
        self,
        db: AsyncSession,
        *,
        provider_key: str,
        tenant_id: UUID | None,
    ) -> list[dict[str, Any]]:
        """Phase 2 seam: populate live SpacePoint Cohorts/Programs options."""
        del db, provider_key, tenant_id
        return []

    async def on_submission_committed(
        self,
        db: AsyncSession,
        *,
        form: Form,
        submission: FormSubmission,
    ) -> None:
        """Phase 2 seam: upsert Contact / CohortRegistration / Lead records."""
        del db, form, submission
        return None

    async def send_email(
        self,
        *,
        to: str,
        subject: str,
        html_body: str,
        attachments: list[tuple[str, bytes, str]] | None = None,
    ) -> None:
        await email_service.send_email(
            to=to,
            subject=subject,
            body=html_body,
            html=True,
            attachments=attachments,
        )

    def get_frontend_base_url(self) -> str:
        return settings.FRONTEND_URL.rstrip("/")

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
        if not settings.STRIPE_SECRET_KEY:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Stripe payments are not configured.",
            )
        import stripe

        stripe.api_key = settings.STRIPE_SECRET_KEY
        cur = (currency or "AED").lower()
        stripe_lines = [
            {
                "price_data": {
                    "currency": cur,
                    "unit_amount": int(item["unit_amount_minor"]),
                    "product_data": {"name": str(item.get("label") or "Form Payment")[:250]},
                },
                "quantity": int(item.get("quantity") or 1),
            }
            for item in line_items
            if int(item.get("unit_amount_minor") or 0) > 0
        ]
        kwargs: dict[str, Any] = {
            "mode": "payment",
            "line_items": stripe_lines,
            "success_url": success_url,
            "cancel_url": cancel_url,
            "allow_promotion_codes": bool(allow_promotion_codes),
            "metadata": metadata,
            "idempotency_key": idempotency_key,
        }
        if automatic_tax:
            kwargs["automatic_tax"] = {"enabled": True}
        if customer_email:
            kwargs["customer_email"] = customer_email
        session = await stripe.checkout.Session.create_async(**kwargs)
        return {"session_id": str(session.id), "checkout_url": str(session.url)}

    async def retrieve_checkout_session(self, session_id: str) -> dict[str, Any]:
        if not settings.STRIPE_SECRET_KEY:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Stripe payments are not configured.",
            )
        import stripe

        stripe.api_key = settings.STRIPE_SECRET_KEY
        session = await stripe.checkout.Session.retrieve_async(session_id)
        raw_meta = getattr(session, "metadata", None) or {}
        meta = dict(raw_meta) if hasattr(raw_meta, "items") else {}
        return {
            "id": str(getattr(session, "id", "") or ""),
            "status": str(getattr(session, "status", "") or ""),
            "payment_status": str(getattr(session, "payment_status", "") or ""),
            "payment_intent": (
                str(getattr(session, "payment_intent", ""))
                if getattr(session, "payment_intent", None)
                else None
            ),
            "amount_total": getattr(session, "amount_total", None),
            "currency": (
                str(getattr(session, "currency", "")).upper()
                if getattr(session, "currency", None)
                else None
            ),
            "metadata": {str(k): str(v) for k, v in meta.items()},
        }

    def construct_stripe_webhook_event(self, payload: bytes, sig_header: str) -> dict[str, Any]:
        webhook_secret = settings.STRIPE_FORMS_WEBHOOK_SECRET or settings.STRIPE_WEBHOOK_SECRET
        if not webhook_secret:
            raise ValueError("Stripe webhook secret is not configured.")
        import stripe

        try:
            event = stripe.Webhook.construct_event(payload, sig_header, webhook_secret)
        except Exception as exc:
            raise ValueError(f"Invalid Stripe webhook signature: {exc}") from exc

        obj = event.data.object
        raw_meta = getattr(obj, "metadata", None) or {}
        meta = dict(raw_meta) if hasattr(raw_meta, "items") else {}
        data_dict: dict[str, Any] = {
            "id": str(getattr(obj, "id", "") or ""),
            "status": str(getattr(obj, "status", "") or ""),
            "payment_status": str(getattr(obj, "payment_status", "") or ""),
            "payment_intent": (
                str(getattr(obj, "payment_intent", ""))
                if getattr(obj, "payment_intent", None)
                else None
            ),
            "amount_total": getattr(obj, "amount_total", None),
            "currency": (
                str(getattr(obj, "currency", "")).upper()
                if getattr(obj, "currency", None)
                else None
            ),
            "refunded": bool(getattr(obj, "refunded", False)),
            "metadata": {str(k): str(v) for k, v in meta.items()},
        }
        return {"type": str(event.type), "data": data_dict}


spacepoint_forms_adapter = SpacePointFormsAdapter()
