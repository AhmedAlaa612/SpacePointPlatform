"""Nebula Studio M3 importers: PDF pages (PyMuPDF/fitz) and PPTX decks (python-pptx
editable parser + optional LibreOffice visual fallback).
"""

from __future__ import annotations

import io
import os
import re
import shutil
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path
from typing import Any

import anyio
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.nebula.deck import NebulaAsset
from app.services import storage
from app.services.nebula import NEBULA_ASSET_BUCKET

MAX_PDF_PAGES = 60
MAX_PPTX_SLIDES = 80


def _rgb_to_hex(rgb_obj: Any) -> str | None:
    if rgb_obj is None:
        return None
    try:
        return f"#{rgb_obj[0]:02X}{rgb_obj[1]:02X}{rgb_obj[2]:02X}"
    except Exception:
        try:
            text = str(rgb_obj)
            if len(text) == 6:
                return f"#{text.upper()}"
        except Exception:
            pass
    return None


def _is_dark_hex(hex_color: str | None) -> bool:
    if not hex_color:
        return True
    h = hex_color.lstrip("#")
    if len(h) != 6:
        return True
    try:
        r = int(h[0:2], 16)
        g = int(h[2:4], 16)
        b = int(h[4:6], 16)
        lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
        return lum < 0.55
    except ValueError:
        return True


def _has_arabic(text: str) -> bool:
    return any("\u0600" <= ch <= "\u06FF" for ch in text)


def _find_soffice() -> str | None:
    found = shutil.which("soffice") or shutil.which("libreoffice")
    if found:
        return found
    if sys.platform == "win32":
        for candidate in (
            r"C:\Program Files\LibreOffice\program\soffice.exe",
            r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
        ):
            if os.path.isfile(candidate):
                return candidate
    return None


async def _store_asset_bytes(
    db: AsyncSession,
    *,
    data: bytes,
    filename: str,
    content_type: str,
    org_id: uuid.UUID | None,
    deck_id: uuid.UUID | None,
    user_id: uuid.UUID | None,
    width: int | None = None,
    height: int | None = None,
) -> str:
    base, dot, ext = filename.rpartition(".")
    if not dot:
        base, ext = filename, ""
    clean_base = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._") or "file"
    clean_ext = re.sub(r"[^A-Za-z0-9]+", "", ext)[:12]
    safe_name = f"{clean_base[:160]}.{clean_ext}" if clean_ext else clean_base[:180]
    prefix = str(org_id) if org_id else "spacepoint"
    path = f"{prefix}/imports/{uuid.uuid4().hex}_{safe_name}"
    await storage.upload_to_path(NEBULA_ASSET_BUCKET, path, data, content_type)
    asset = NebulaAsset(
        organization_id=org_id,
        deck_id=deck_id,
        filename=safe_name,
        bucket=NEBULA_ASSET_BUCKET,
        file_path=path,
        mime_type=content_type,
        size_bytes=len(data),
        width=width,
        height=height,
        uploaded_by=user_id,
    )
    db.add(asset)
    await db.flush()
    return await storage.resolve_url(asset.bucket, asset.file_path)


def _render_pdf_pages_sync(file_bytes: bytes) -> tuple[bool, list[tuple[int, int, bytes]]]:
    try:
        import fitz  # PyMuPDF
    except ImportError as exc:
        raise HTTPException(
            status_code=503,
            detail="PDF rendering engine (PyMuPDF) is not installed on this server.",
        ) from exc

    try:
        doc = fitz.open(stream=file_bytes, filetype="pdf")
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid or unreadable PDF file: {exc}") from exc

    try:
        page_count = len(doc)
        if page_count == 0:
            raise HTTPException(status_code=422, detail="PDF contains no pages.")

        first_rect = doc[0].rect
        is_portrait = first_rect.height > first_rect.width * 1.15
        rendered: list[tuple[int, int, bytes]] = []
        limit = min(page_count, MAX_PDF_PAGES)
        for i in range(limit):
            page = doc[i]
            pix = page.get_pixmap(matrix=fitz.Matrix(1.8, 1.8), alpha=False)
            rendered.append((pix.width, pix.height, pix.tobytes("png")))
        return is_portrait, rendered
    finally:
        doc.close()


async def import_pdf_to_slides(
    db: AsyncSession,
    *,
    file_bytes: bytes,
    filename: str,
    org_id: uuid.UUID | None,
    deck_id: uuid.UUID | None,
    user_id: uuid.UUID | None,
) -> tuple[str, list[dict[str, Any]]]:
    is_portrait, rendered = await anyio.to_thread.run_sync(_render_pdf_pages_sync, file_bytes)
    format_key = "a4" if is_portrait else "16:9"
    canvas_w, canvas_h = (1240, 1754) if is_portrait else (1600, 900)

    slides: list[dict[str, Any]] = []
    for i, (w, h, png_bytes) in enumerate(rendered):
        url = await _store_asset_bytes(
            db,
            data=png_bytes,
            filename=f"{filename}_p{i + 1}.png",
            content_type="image/png",
            org_id=org_id,
            deck_id=deck_id,
            user_id=user_id,
            width=w,
            height=h,
        )
        slides.append({
            "id": f"s_{uuid.uuid4().hex[:8]}",
            "type": "canvas",
            "title": f"Page {i + 1}",
            "notes": "",
            "hidden": False,
            "bg": "#FFFFFF",
            "els": [
                {
                    "id": f"el_{uuid.uuid4().hex[:8]}",
                    "k": "image",
                    "x": 0,
                    "y": 0,
                    "w": canvas_w,
                    "h": canvas_h,
                    "src": url,
                    "label": f"Page {i + 1}",
                    "fit": "contain",
                    "radius": 0,
                    "lock": True,
                }
            ],
        })
    return format_key, slides


def _convert_pptx_with_libreoffice_sync(soffice: str, file_bytes: bytes, ext: str) -> bytes:
    with tempfile.TemporaryDirectory() as tmpdir:
        src_path = os.path.join(tmpdir, f"input{ext}")
        profile_dir = os.path.join(tmpdir, "lo_profile")
        os.makedirs(profile_dir, exist_ok=True)
        with open(src_path, "wb") as f:
            f.write(file_bytes)
        profile_uri = Path(profile_dir).resolve().as_uri()
        try:
            proc = subprocess.run(
                [
                    soffice,
                    "--headless",
                    "--norestore",
                    "--nolockcheck",
                    f"-env:UserInstallation={profile_uri}",
                    "--convert-to",
                    "pdf:impress_pdf_Export",
                    "--outdir",
                    tmpdir,
                    src_path,
                ],
                timeout=60,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                errors="replace",
            )
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"LibreOffice conversion failed: {exc}") from exc

        combined = f"{proc.stderr or ''}\n{proc.stdout or ''}".strip()
        pdf_path = os.path.join(tmpdir, "input.pdf")
        if proc.returncode != 0 or not os.path.exists(pdf_path):
            low = combined.lower()
            if "impress" in low or "filter" in low or "source file could not be loaded" in low:
                raise HTTPException(
                    status_code=422,
                    detail="LibreOffice Impress is required to convert presentations. Use Editable import mode or install libreoffice-impress.",
                )
            snippet = combined[:300]
            msg = f"LibreOffice conversion failed: {snippet}" if snippet else "LibreOffice did not produce a PDF file."
            raise HTTPException(status_code=422, detail=msg)
        with open(pdf_path, "rb") as f:
            return f.read()


async def import_pptx_to_slides(
    db: AsyncSession,
    *,
    file_bytes: bytes,
    filename: str,
    org_id: uuid.UUID | None,
    deck_id: uuid.UUID | None,
    user_id: uuid.UUID | None,
    mode: str = "editable",
    source_ext: str = ".pptx",
) -> tuple[str, list[dict[str, Any]]]:
    ext = (source_ext or ".pptx").lower()
    if ext not in (".ppt", ".pptx", ".odp"):
        ext = ".pptx"

    if mode == "visual":
        soffice = _find_soffice()
        if not soffice:
            raise HTTPException(
                status_code=422,
                detail="LibreOffice (soffice) is not installed on this server. Use Editable import mode instead.",
            )
        pdf_bytes = await anyio.to_thread.run_sync(
            _convert_pptx_with_libreoffice_sync, soffice, file_bytes, ext,
        )
        return await import_pdf_to_slides(
            db,
            file_bytes=pdf_bytes,
            filename=filename,
            org_id=org_id,
            deck_id=deck_id,
            user_id=user_id,
        )

    if ext == ".ppt":
        raise HTTPException(
            status_code=422,
            detail="Legacy .ppt files require Exact Visual (LibreOffice) mode, or re-save as .pptx.",
        )

    from pptx import Presentation
    from pptx.enum.dml import MSO_FILL
    from pptx.enum.shapes import MSO_AUTO_SHAPE_TYPE, MSO_SHAPE_TYPE
    from pptx.enum.text import PP_ALIGN

    try:
        prs = Presentation(io.BytesIO(file_bytes))
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid or unreadable PPTX file: {exc}") from exc

    src_w = float(prs.slide_width or 12192000)
    src_h = float(prs.slide_height or 6858000)
    is_portrait = src_h > src_w * 1.15
    format_key = "a4" if is_portrait else "16:9"
    dst_w, dst_h = (1240, 1754) if is_portrait else (1600, 900)
    sx = dst_w / src_w
    sy = dst_h / src_h

    slides: list[dict[str, Any]] = []
    for idx, slide in enumerate(list(prs.slides)[:MAX_PPTX_SLIDES]):
        # Slide background color
        bg_hex: str | None = None
        try:
            if slide.background.fill.type == MSO_FILL.SOLID:
                bg_hex = _rgb_to_hex(slide.background.fill.fore_color.rgb)
        except Exception:
            bg_hex = None
        if not bg_hex:
            bg_hex = "#FFFFFF"
        dark_bg = _is_dark_hex(bg_hex)

        # Speaker notes
        notes = ""
        try:
            if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
                notes = slide.notes_slide.notes_text_frame.text.strip()
        except Exception:
            notes = ""

        els: list[dict[str, Any]] = []
        slide_title: str | None = None

        for shape in slide.shapes:
            x = int(round(float(shape.left or 0) * sx))
            y = int(round(float(shape.top or 0) * sy))
            w = max(16, int(round(float(shape.width or 0) * sx)))
            h = max(16, int(round(float(shape.height or 0) * sy)))

            # 1) Picture
            if shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
                try:
                    img = shape.image
                    ext = (img.ext or "png").lower()
                    ctype = img.content_type or f"image/{ext}"
                    url = await _store_asset_bytes(
                        db,
                        data=img.blob,
                        filename=f"{filename}_s{idx + 1}_{uuid.uuid4().hex[:6]}.{ext}",
                        content_type=ctype,
                        org_id=org_id,
                        deck_id=deck_id,
                        user_id=user_id,
                    )
                    els.append({
                        "id": f"el_{uuid.uuid4().hex[:8]}",
                        "k": "image",
                        "x": x,
                        "y": y,
                        "w": w,
                        "h": h,
                        "src": url,
                        "label": shape.name or "Image",
                        "fit": "cover",
                        "radius": 8,
                    })
                except Exception:
                    continue
                continue

            # 2) Table
            if getattr(shape, "has_table", False):
                try:
                    rows = [
                        [cell.text.strip() for cell in row.cells]
                        for row in shape.table.rows
                    ]
                    if rows:
                        els.append({
                            "id": f"el_{uuid.uuid4().hex[:8]}",
                            "k": "table",
                            "x": x,
                            "y": y,
                            "w": w,
                            "h": h,
                            "rows": rows,
                            "size": 20,
                            "headerBg": "#653F84",
                            "fill": "#1A0F26" if dark_bg else "#F8F6FB",
                            "color": "#FFFFFF" if dark_bg else "#140D21",
                            "stroke": "#653F84" if dark_bg else "#D6C7E1",
                        })
                except Exception:
                    pass
                continue

            # Optional shape fill / stroke for background rect behind text or standalone shape
            fill_hex: str | None = None
            stroke_hex: str | None = None
            try:
                if shape.fill.type == MSO_FILL.SOLID:
                    fill_hex = _rgb_to_hex(shape.fill.fore_color.rgb)
            except Exception:
                fill_hex = None
            try:
                if shape.line and shape.line.fill and shape.line.fill.type == MSO_FILL.SOLID:
                    stroke_hex = _rgb_to_hex(shape.line.color.rgb)
            except Exception:
                stroke_hex = None

            # Determine shape variant
            variant = "rect"
            try:
                if shape.shape_type == MSO_SHAPE_TYPE.LINE:
                    variant = "line"
                elif shape.shape_type == MSO_SHAPE_TYPE.AUTO_SHAPE:
                    at = shape.auto_shape_type
                    if at == MSO_AUTO_SHAPE_TYPE.OVAL:
                        variant = "circle"
                    elif at == MSO_AUTO_SHAPE_TYPE.ROUNDED_RECTANGLE:
                        variant = "round"
                    elif "ARROW" in str(at):
                        variant = "arrow"
            except Exception:
                variant = "rect"

            text_val = ""
            if getattr(shape, "has_text_frame", False):
                text_val = shape.text_frame.text.strip()

            if fill_hex or (not text_val and (stroke_hex or variant in ("line", "arrow"))):
                els.append({
                    "id": f"el_{uuid.uuid4().hex[:8]}",
                    "k": "shape",
                    "shape": variant,
                    "x": x,
                    "y": y,
                    "w": w,
                    "h": max(6, h) if variant == "line" else h,
                    "fill": fill_hex or ("#2D203C" if dark_bg else "#F1EEF7"),
                    "stroke": stroke_hex or fill_hex or ("#653F84" if dark_bg else "#D6C7E1"),
                    "sw": 4 if variant in ("line", "arrow") else (2 if stroke_hex else 0),
                    "radius": 16 if variant == "round" else 0,
                })

            # 3) Text frame
            if text_val:
                if slide_title is None:
                    first_line = text_val.splitlines()[0].strip()
                    if first_line:
                        slide_title = first_line[:80]

                font_size_pt = 24.0
                bold = False
                italic = False
                color_hex: str | None = None
                align = "l"
                try:
                    for p in shape.text_frame.paragraphs:
                        if p.alignment == PP_ALIGN.CENTER:
                            align = "c"
                        elif p.alignment == PP_ALIGN.RIGHT:
                            align = "r"
                        found_run = False
                        for r in p.runs:
                            if not r.text.strip():
                                continue
                            if r.font.size:
                                font_size_pt = float(r.font.size.pt)
                            bold = bool(r.font.bold)
                            italic = bool(r.font.italic)
                            try:
                                if r.font.color and r.font.color.rgb:
                                    color_hex = _rgb_to_hex(r.font.color.rgb)
                            except Exception:
                                pass
                            found_run = True
                            break
                        if found_run:
                            break
                except Exception:
                    pass

                # Scale pt roughly to 1600px logical slide (standard 10" wide = 720pt => ~2.2x px/pt)
                px_size = max(14, min(140, int(round(font_size_pt * 1.9))))
                default_ink = (
                    ("#FFFFFF" if _is_dark_hex(fill_hex) else "#140D21")
                    if fill_hex
                    else ("#FFFFFF" if dark_bg else "#140D21")
                )

                els.append({
                    "id": f"el_{uuid.uuid4().hex[:8]}",
                    "k": "text",
                    "text": text_val,
                    "x": x,
                    "y": y,
                    "w": max(40, w),
                    "h": max(30, h),
                    "size": px_size,
                    "b": bold,
                    "italic": italic,
                    "color": color_hex or default_ink,
                    "al": align,
                    "dir": "rtl" if _has_arabic(text_val) else "ltr",
                })

        slides.append({
            "id": f"s_{uuid.uuid4().hex[:8]}",
            "type": "canvas",
            "title": slide_title or f"Slide {idx + 1}",
            "notes": notes,
            "hidden": False,
            "bg": bg_hex,
            "els": els,
        })

    if not slides:
        raise HTTPException(status_code=422, detail="PPTX contains no slides.")

    return format_key, slides
