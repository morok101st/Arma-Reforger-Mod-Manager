from sqlalchemy import func, select
from sqlalchemy.orm import Session

from datetime import datetime, timedelta, timezone

from app.auth import SESSION_TTL_SECONDS, hash_password
from app.models import Group, GroupMembership, User
from app.schemas_auth import AuthUserRead
from app.schemas_users import UserCreate, UserRead, UserUpdate


def user_to_read(user: User) -> UserRead:
    return UserRead(
        id=user.id,
        username=user.username,
        role=user.role,
        is_active=user.is_active,
        created_at=user.created_at,
        last_login_at=user.last_login_at,
        auth_provider=user_auth_provider(user),
        has_local_password=bool(user.password_hash),
        email=user.email,
    )


def auth_user_to_read(user: User, session_expires_at=None):
    expires_at = session_expires_at
    if expires_at is None:
        expires_at = datetime.now(timezone.utc) + timedelta(seconds=SESSION_TTL_SECONDS)
    return AuthUserRead(
        id=user.id,
        username=user.username,
        role=user.role,
        theme_preference=user.theme_preference or "dark",
        accent_color=user.accent_color or "green",
        active_modset_id=user.active_modset_id,
        active_modset_name=user.active_modset.name if user.active_modset else None,
        session_expires_at=expires_at,
        auth_provider=user_auth_provider(user),
        has_local_password=bool(user.password_hash),
    )


def user_auth_provider(user: User) -> str:
    has_local = bool(user.password_hash)
    has_oidc = bool(user.oidc_issuer and user.oidc_subject)
    if has_local and has_oidc:
        return "local+oidc"
    if has_oidc:
        return "oidc"
    return "local"


def list_users(db: Session) -> list[UserRead]:
    users = db.scalars(select(User).order_by(func.lower(User.username))).all()
    return [user_to_read(user) for user in users]


def create_user(db: Session, payload: UserCreate) -> UserRead:
    username = payload.username.strip()
    existing = db.scalar(select(User).where(func.lower(User.username) == username.casefold()))
    if existing:
        raise ValueError("Username already exists")

    user = User(
        username=username,
        password_hash=hash_password(payload.password),
        role=payload.role.value,
        is_active=payload.is_active,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user_to_read(user)


def update_user(db: Session, user_id: int, payload: UserUpdate, *, commit: bool = True) -> UserRead | None:
    user = db.get(User, user_id)
    if not user:
        return None

    # Validate all membership references before changing the account or password.
    group_ids = set(payload.group_ids) if payload.group_ids is not None else None
    if group_ids is not None:
        found = set(db.scalars(select(Group.id).where(Group.id.in_(group_ids))).all())
        if found != group_ids:
            raise ValueError("One or more selected groups do not exist")

    revoke_sessions = False
    if payload.password is not None:
        user.password_hash = hash_password(payload.password)
        revoke_sessions = True
    if payload.role is not None:
        user.role = payload.role.value
        revoke_sessions = True
    if payload.is_active is not None:
        user.is_active = payload.is_active
        revoke_sessions = True
    if revoke_sessions:
        user.session_version = int(getattr(user, "session_version", 0) or 0) + 1

    if group_ids is not None:
        existing = {membership.group_id: membership for membership in user.group_memberships}
        user.group_memberships = [existing[group_id] if group_id in existing else GroupMembership(group_id=group_id)
                                  for group_id in sorted(group_ids)]

    if commit:
        db.commit()
        db.refresh(user)
    return user_to_read(user)



def delete_user(db: Session, user_id: int) -> UserRead | None:
    user = db.get(User, user_id)
    if not user:
        return None

    deleted = user_to_read(user)
    db.delete(user)
    db.commit()
    return deleted
