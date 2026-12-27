from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, JSON, String, Table, Text, UniqueConstraint, false, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


discord_webhook_modsets = Table(
    "discord_webhook_modsets",
    Base.metadata,
    Column("webhook_id", ForeignKey("discord_webhooks.id", ondelete="CASCADE"), primary_key=True),
    Column("modset_id", ForeignKey("modsets.id", ondelete="CASCADE"), primary_key=True),
)


class Mod(Base):
    __tablename__ = "mods"

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    latest_version: Mapped[str | None] = mapped_column(String(80), nullable=True)
    game_version: Mapped[str | None] = mapped_column(String(80), nullable=True)
    size: Mapped[str | None] = mapped_column(String(80), nullable=True)
    dependencies: Mapped[list[dict[str, str | None]]] = mapped_column(JSON, default=list)
    source_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    last_checked: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    versions: Mapped[list["ModVersion"]] = relationship(
        back_populates="mod",
        cascade="all, delete-orphan",
        order_by="desc(ModVersion.created_at)",
    )
    user_mods: Mapped[list["UserMod"]] = relationship(back_populates="mod", cascade="all, delete-orphan")


class ModVersion(Base):
    __tablename__ = "mod_versions"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    mod_id: Mapped[str] = mapped_column(ForeignKey("mods.id", ondelete="CASCADE"), index=True)
    version: Mapped[str] = mapped_column(String(80), index=True)
    changelog: Mapped[str | None] = mapped_column(Text, nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_modified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    mod: Mapped[Mod] = relationship(back_populates="versions")


class UserMod(Base):
    __tablename__ = "user_mods"
    __table_args__ = (UniqueConstraint("modset_id", "mod_id", name="uq_user_mods_modset_mod"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    modset_id: Mapped[int] = mapped_column(ForeignKey("modsets.id", ondelete="CASCADE"), index=True)
    mod_id: Mapped[str] = mapped_column(ForeignKey("mods.id", ondelete="CASCADE"), index=True)
    current_version: Mapped[str | None] = mapped_column(String(80), nullable=True)
    pinned: Mapped[bool] = mapped_column(Boolean, default=False)
    is_core: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    dependency_origin: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    tracking_reason: Mapped[str] = mapped_column(String(24), default="manual", server_default="manual")
    load_order: Mapped[int] = mapped_column(Integer, default=500, server_default="500")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    mod: Mapped[Mod] = relationship(back_populates="user_mods")
    modset: Mapped["ModSet"] = relationship(back_populates="user_mods")


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    oidc_issuer: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    oidc_subject: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    role: Mapped[str] = mapped_column(String(24), default="user", server_default="user", index=True)
    session_version: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    theme_preference: Mapped[str] = mapped_column(String(16), default="dark", server_default="dark")
    accent_color: Mapped[str] = mapped_column(String(16), default="green", server_default="green")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    active_modset_id: Mapped[int | None] = mapped_column(ForeignKey("modsets.id", ondelete="SET NULL"), nullable=True, index=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    active_modset: Mapped["ModSet | None"] = relationship(back_populates="active_users", foreign_keys="User.active_modset_id")
    owned_modsets: Mapped[list["ModSet"]] = relationship(back_populates="owner", foreign_keys="ModSet.owner_user_id")
    oidc_group_memberships: Mapped[list["OidcGroupMembership"]] = relationship(cascade="all, delete-orphan")
    group_memberships: Mapped[list["GroupMembership"]] = relationship(cascade="all, delete-orphan", back_populates="user")


class ModSet(Base):
    __tablename__ = "modsets"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(120), unique=True, index=True)
    export_order_mode: Mapped[str] = mapped_column(String(16), default="independent", server_default="independent")
    base_modset_id: Mapped[int | None] = mapped_column(ForeignKey("modsets.id", ondelete="RESTRICT"), nullable=True, index=True)
    owner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    # Legacy 0.2.4 column retained for non-destructive upgrades; never grants access.
    shared: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    user_mods: Mapped[list[UserMod]] = relationship(back_populates="modset", cascade="all, delete-orphan")
    active_users: Mapped[list[User]] = relationship(back_populates="active_modset", foreign_keys="User.active_modset_id")
    owner: Mapped["User | None"] = relationship(back_populates="owned_modsets", foreign_keys="ModSet.owner_user_id")
    group_permissions: Mapped[list["ModSetGroupPermission"]] = relationship(cascade="all, delete-orphan", back_populates="modset")


class Group(Base):
    __tablename__ = "groups"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    description: Mapped[str] = mapped_column(Text, default="", server_default="")
    memberships: Mapped[list["GroupMembership"]] = relationship(cascade="all, delete-orphan", back_populates="group")
    oidc_memberships: Mapped[list["OidcGroupMembership"]] = relationship(cascade="all, delete-orphan")
    modset_permissions: Mapped[list["ModSetGroupPermission"]] = relationship(cascade="all, delete-orphan", back_populates="group")


class GroupMembership(Base):
    __tablename__ = "group_memberships"

    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)
    group: Mapped[Group] = relationship(back_populates="memberships")
    user: Mapped[User] = relationship(back_populates="group_memberships")


class OidcGroupMembership(Base):
    __tablename__ = "oidc_group_memberships"

    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)


Index("uq_groups_name_lower", func.lower(Group.name), unique=True)


class ModSetGroupPermission(Base):
    __tablename__ = "modset_group_permissions"
    __table_args__ = (CheckConstraint("permission IN ('read', 'write')", name="ck_modset_group_permission"),)

    modset_id: Mapped[int] = mapped_column(ForeignKey("modsets.id", ondelete="CASCADE"), primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), primary_key=True, index=True)
    permission: Mapped[str] = mapped_column(String(8))
    group: Mapped[Group] = relationship(back_populates="modset_permissions")
    modset: Mapped[ModSet] = relationship(back_populates="group_permissions")


class DiscordWebhook(Base):
    __tablename__ = "discord_webhooks"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(120), index=True)
    webhook_url: Mapped[str] = mapped_column(String(1024))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    deliveries: Mapped[list["DiscordWebhookDelivery"]] = relationship(back_populates="webhook", cascade="all, delete-orphan")
    modsets: Mapped[list["ModSet"]] = relationship(secondary=discord_webhook_modsets)


class DiscordWebhookDelivery(Base):
    __tablename__ = "discord_webhook_deliveries"
    __table_args__ = (UniqueConstraint("webhook_id", "modset_id", "mod_id", "latest_version", name="uq_discord_webhook_delivery"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    webhook_id: Mapped[int] = mapped_column(ForeignKey("discord_webhooks.id", ondelete="CASCADE"), index=True)
    modset_id: Mapped[int] = mapped_column(ForeignKey("modsets.id", ondelete="CASCADE"), index=True)
    mod_id: Mapped[str] = mapped_column(ForeignKey("mods.id", ondelete="CASCADE"), index=True)
    latest_version: Mapped[str] = mapped_column(String(80), index=True)
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    webhook: Mapped["DiscordWebhook"] = relationship(back_populates="deliveries")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    actor_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    actor_username: Mapped[str | None] = mapped_column(String(80), nullable=True)
    action: Mapped[str] = mapped_column(String(80), index=True)
    entity_type: Mapped[str] = mapped_column(String(80), index=True)
    entity_id: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)
    detail: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)
    ip_address: Mapped[str | None] = mapped_column(String(80), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SchedulerRun(Base):
    __tablename__ = "scheduler_runs"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    refreshed: Mapped[int | None] = mapped_column(Integer, nullable=True)
    failed: Mapped[dict[str, str]] = mapped_column(JSON, default=dict)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)


class ModRefreshJob(Base):
    """Latest manual refresh attempt per tracked mod; terminal rows are reused."""
    __tablename__ = "mod_refresh_jobs"
    __table_args__ = (CheckConstraint("state IN ('queued', 'running', 'succeeded', 'failed')", name="ck_refresh_job_state"),)

    modset_id: Mapped[int] = mapped_column(ForeignKey("modsets.id", ondelete="CASCADE"), primary_key=True)
    mod_id: Mapped[str] = mapped_column(ForeignKey("mods.id", ondelete="CASCADE"), primary_key=True)
    attempt: Mapped[str] = mapped_column(String(36))
    state: Mapped[str] = mapped_column(String(16), index=True)
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    actor_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)


class ModSetExportOrder(Base):
    """Local export positions for inherited mods, independent of their versions."""
    __tablename__ = "modset_export_orders"

    before_mod_ids: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)

    modset_id: Mapped[int] = mapped_column(ForeignKey("modsets.id", ondelete="CASCADE"), primary_key=True)
    mod_id: Mapped[str] = mapped_column(ForeignKey("mods.id", ondelete="CASCADE"), primary_key=True)
    load_order: Mapped[int] = mapped_column(Integer, default=500)


class ModsetSyncAccess(Base):
    """One revocable export credential per modset; recoverable keys are encrypted."""
    __tablename__ = "modset_sync_access"

    modset_id: Mapped[int] = mapped_column(ForeignKey("modsets.id", ondelete="CASCADE"), primary_key=True)
    creator_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    key_hash: Mapped[str] = mapped_column(String(64))
    encrypted_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    configuration: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    parent_id_at_creation: Mapped[int | None] = mapped_column(Integer, nullable=True)
    requires_renewal: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
