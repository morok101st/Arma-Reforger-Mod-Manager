from fastapi import Request
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models import AuditLog, User, ModSet
from app.schemas_audit import AuditLogRead, ModsetActivityRead


def record_audit(
    db: Session,
    *,
    action: str,
    entity_type: str,
    entity_id: str | None = None,
    actor: User | None = None,
    request: Request | None = None,
    detail: dict[str, object] | None = None,
    commit: bool = True,
) -> None:
    db.add(
        AuditLog(
            actor_user_id=actor.id if actor else None,
            actor_username=actor.username if actor else None,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            detail=detail or {},
            ip_address=_client_ip(request),
            user_agent=_user_agent(request),
        )
    )
    if commit:
        db.commit()


def _category_filter(category: str):
    # Older group events were stored as "user" and sync events as "modset".
    sync = AuditLog.action.startswith("sync_access_")
    group = AuditLog.action.startswith("group_")
    return {
        "auth": AuditLog.entity_type == "auth",
        "user": or_(AuditLog.entity_type.in_(("user", "group")), group),
        "modset": (AuditLog.entity_type == "modset") & ~sync,
        "mod": AuditLog.entity_type == "mod",
        "integration": or_(AuditLog.entity_type == "integration", sync),
        "failures": or_(AuditLog.action.contains("failed"), AuditLog.action.contains("rate_limited")),
    }[category]


def list_audit_logs(db: Session, limit: int = 100, offset: int = 0, category: str | None = None) -> list[AuditLogRead]:
    limit = max(1, min(limit, 500))
    offset = max(0, offset)
    query = select(AuditLog)
    if category:
        query = query.where(_category_filter(category))
    logs = db.scalars(query.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).offset(offset).limit(limit)).all()
    return [AuditLogRead.model_validate(log) for log in logs]


def list_modset_activity(db: Session, modset_id: int, limit: int = 20, offset: int = 0) -> list[ModsetActivityRead]:
    limit = max(1, min(limit, 100))
    offset = max(0, offset)
    modset = db.get(ModSet, modset_id)
    source_ids = [modset_id] + ([modset.base_modset_id] if modset and modset.base_modset_id else [])
    logs = db.scalars(
        select(AuditLog)
        .where(
            AuditLog.entity_type == "mod",
            AuditLog.action.in_(("mod_created", "mod_updated", "mod_deleted")),
            AuditLog.detail["modset_id"].as_integer().in_(source_ids),
        )
        .order_by(AuditLog.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return [ModsetActivityRead.model_validate(log) for log in logs]


def _client_ip(request: Request | None) -> str | None:
    if not request:
        return None
    forwarded_for = request.headers.get("x-forwarded-for")
    if forwarded_for:
        return forwarded_for.split(",", 1)[0].strip()
    return request.client.host if request.client else None


def _user_agent(request: Request | None) -> str | None:
    if not request:
        return None
    value = request.headers.get("user-agent")
    return value[:255] if value else None
