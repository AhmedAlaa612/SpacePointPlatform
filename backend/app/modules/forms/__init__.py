"""Standalone Forms & Survey Module.

Designed to stay strictly decoupled from any host application: zero imports
from host domain models and zero hard foreign keys to host tables. Mount into
any FastAPI app with ``create_forms_router(adapter)``.
"""

from app.modules.forms.adapter_protocol import FormsActor, FormsHostAdapter
from app.modules.forms.router_factory import create_forms_router

__all__ = ["FormsActor", "FormsHostAdapter", "create_forms_router"]
