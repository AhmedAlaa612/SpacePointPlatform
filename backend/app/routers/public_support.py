"""Public no-login Hardware Warranty Lookup & Support Ticket routes (/public/support/*)."""

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.models.inventory.support_ticket import SupportTicket
from app.schemas.inventory.support_tickets import (
    PublicSupportLookupIn,
    PublicSupportLookupOut,
    PublicTicketCreateIn,
    PublicTicketDetailOut,
    PublicTicketReplyIn,
)
from app.services.inventory import support_tickets as svc

router = APIRouter(prefix="/public/support", tags=["public-support"])


async def _get_owned_ticket(
    db: AsyncSession, ticket_number: str, email: str
) -> SupportTicket:
    tkt = (
        await db.execute(
            select(SupportTicket).where(
                func.lower(SupportTicket.ticket_number) == ticket_number.strip().lower(),
                func.lower(SupportTicket.customer_email) == email.strip().lower(),
            )
        )
    ).scalars().first()
    if tkt is None:
        raise HTTPException(
            status_code=404,
            detail="Ticket not found for that email address and reference",
        )
    return tkt


@router.post("/lookup", response_model=PublicSupportLookupOut)
async def public_support_lookup_route(
    body: PublicSupportLookupIn, db: AsyncSession = Depends(get_db)
):
    return await svc.public_lookup(db, email=body.email, reference=body.reference)


@router.post("/tickets", response_model=PublicTicketDetailOut, status_code=status.HTTP_201_CREATED)
async def create_public_ticket_route(
    body: PublicTicketCreateIn, db: AsyncSession = Depends(get_db)
):
    tkt = await svc.create_ticket(db, data=body.model_dump(), author_type="client")
    return await svc.serialize_ticket_detail(db, tkt, public_only=True)


@router.get("/tickets/{ticket_number}", response_model=PublicTicketDetailOut)
async def get_public_ticket_route(
    ticket_number: str,
    email: str = Query(...),
    db: AsyncSession = Depends(get_db),
):
    tkt = await _get_owned_ticket(db, ticket_number, email)
    return await svc.serialize_ticket_detail(db, tkt, public_only=True)


@router.post("/tickets/{ticket_number}/messages", response_model=PublicTicketDetailOut)
async def reply_public_ticket_route(
    ticket_number: str,
    body: PublicTicketReplyIn,
    db: AsyncSession = Depends(get_db),
):
    tkt = await _get_owned_ticket(db, ticket_number, body.email)
    updated = await svc.add_ticket_message(
        db,
        ticket=tkt,
        body=body.body,
        author_type="client",
        author_name=tkt.customer_name,
        is_internal_note=False,
    )
    return await svc.serialize_ticket_detail(db, updated, public_only=True)


@router.post("/tickets/{ticket_number}/attachments", response_model=PublicTicketDetailOut)
async def upload_public_ticket_attachment_route(
    ticket_number: str,
    email: str = Query(...),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    tkt = await _get_owned_ticket(db, ticket_number, email)
    updated = await svc.upload_ticket_attachment(
        db,
        ticket=tkt,
        filename=file.filename or "attachment",
        data=await file.read(),
        content_type=file.content_type,
        uploaded_by_type="client",
    )
    return await svc.serialize_ticket_detail(db, updated, public_only=True)
