import json

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

from app.webhook_crypto import encrypt_webhook_url, is_encrypted_webhook_url


def migrate_schema(engine: Engine) -> None:
    inspector = inspect(engine)
    dialect = engine.dialect.name
    _migrate_refresh_jobs(engine)

    if "modsets" in inspector.get_table_names():
        _ensure_default_modset(engine)

    if "user_mods" not in inspector.get_table_names():
        _migrate_mod_versions(engine, inspector)
        _migrate_users(engine, inspector)
        _migrate_groups(engine)
        _migrate_base_modsets(engine)
        _migrate_base_order(engine)
        _migrate_sync_access(engine)
        _migrate_sync_configuration(engine)
        _migrate_sync_without_user(engine)
        _migrate_oidc_group_memberships(engine)
        return

    user_mod_columns = {column["name"] for column in inspector.get_columns("user_mods")}
    if "tracking_reason" not in user_mod_columns:
        with engine.begin() as connection:
            connection.execute(
                text("ALTER TABLE user_mods ADD COLUMN tracking_reason VARCHAR(24) NOT NULL DEFAULT 'manual'")
            )
    if "is_core" not in user_mod_columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE user_mods ADD COLUMN is_core BOOLEAN NOT NULL DEFAULT false"))
    if "dependency_origin" not in user_mod_columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE user_mods ADD COLUMN dependency_origin BOOLEAN NOT NULL DEFAULT false"))
            connection.execute(text("UPDATE user_mods SET dependency_origin = true WHERE tracking_reason = 'dependency'"))
    if "load_order" not in user_mod_columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE user_mods ADD COLUMN load_order INTEGER NOT NULL DEFAULT 500"))

    if "modset_id" not in user_mod_columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE user_mods ADD COLUMN modset_id INTEGER"))

    modset_columns = {column["name"] for column in inspector.get_columns("modsets")} if "modsets" in inspector.get_table_names() else set()
    if "owner_user_id" not in modset_columns and "modsets" in inspector.get_table_names():
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE modsets ADD COLUMN owner_user_id INTEGER"))
    if "shared" not in modset_columns and "modsets" in inspector.get_table_names():
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE modsets ADD COLUMN shared BOOLEAN NOT NULL DEFAULT false"))
    if "owner_user_id" not in modset_columns and "modsets" in inspector.get_table_names():
        _backfill_modset_ownership(engine)

    if dialect == "postgresql" and "modsets" in inspector.get_table_names():
        _migrate_modsets_postgres(engine)

    _ensure_default_modset(engine)
    with engine.begin() as connection:
        default_modset_id = connection.execute(text("SELECT id FROM modsets ORDER BY id LIMIT 1")).scalar()
        if default_modset_id is not None:
            connection.execute(
                text("UPDATE user_mods SET modset_id = :modset_id WHERE modset_id IS NULL"),
                {"modset_id": int(default_modset_id)},
            )

    if dialect == "postgresql":
        _migrate_user_mods_postgres(engine)
    _migrate_user_mod_load_order(engine)

    inspector = inspect(engine)
    if "dependency_origin" not in user_mod_columns:
        _backfill_dependency_origin(engine)
    _migrate_discord_webhooks(engine, inspector)
    _migrate_discord_webhook_modsets(engine, inspector)
    _migrate_mod_versions(engine, inspector)
    _migrate_users(engine, inspector)
    _migrate_groups(engine)
    _migrate_base_modsets(engine)
    _migrate_base_order(engine)
    _migrate_sync_access(engine)
    _migrate_sync_configuration(engine)
    _migrate_sync_without_user(engine)
    _migrate_oidc_group_memberships(engine)


def _migrate_oidc_group_memberships(engine: Engine) -> None:
    from app.models import OidcGroupMembership

    with engine.begin() as connection:
        if engine.dialect.name == "sqlite":
            connection.exec_driver_sql("BEGIN")
        if engine.dialect.name == "postgresql":
            connection.execute(text("SELECT pg_advisory_xact_lock(674293501)"))
        OidcGroupMembership.__table__.create(bind=connection, checkfirst=True)
        connection.execute(text(
            "INSERT INTO schema_migrations (version) VALUES ('007_oidc_group_memberships') ON CONFLICT DO NOTHING"
        ))


def _migrate_groups(engine: Engine) -> None:
    """Add group sharing atomically, without changing any existing data."""
    from app.models import Group, GroupMembership, ModSetGroupPermission

    with engine.begin() as connection:
        if engine.dialect.name == "sqlite":
            # sqlite3 otherwise autocommits DDL until the first DML statement.
            connection.exec_driver_sql("BEGIN")
        if engine.dialect.name == "postgresql":
            connection.execute(text("SELECT pg_advisory_xact_lock(674293501)"))
        connection.execute(text(
            "CREATE TABLE IF NOT EXISTS schema_migrations ("
            "version VARCHAR(120) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)"
        ))
        version = "001_group_sharing"
        if connection.execute(text("SELECT version FROM schema_migrations WHERE version = :version"), {"version": version}).first():
            return
        for table in (Group.__table__, GroupMembership.__table__, ModSetGroupPermission.__table__):
            table.create(bind=connection, checkfirst=True)
        connection.execute(text("INSERT INTO schema_migrations (version) VALUES (:version)"), {"version": version})


def _migrate_user_mods_postgres(engine: Engine) -> None:
    inspector = inspect(engine)

    fk_names = {fk["name"] for fk in inspector.get_foreign_keys("user_mods") if fk.get("name")}
    with engine.begin() as connection:
        if "user_mods_modset_id_fkey" not in fk_names:
            connection.execute(
                text(
                    "ALTER TABLE user_mods "
                    "ADD CONSTRAINT user_mods_modset_id_fkey "
                    "FOREIGN KEY (modset_id) REFERENCES modsets(id) ON DELETE CASCADE"
                )
            )
        connection.execute(text("ALTER TABLE user_mods ALTER COLUMN modset_id SET NOT NULL"))

    unique_constraints = inspector.get_unique_constraints("user_mods")
    old_unique_names = [
        constraint["name"]
        for constraint in unique_constraints
        if constraint.get("name") and constraint.get("column_names") == ["mod_id"]
    ]
    with engine.begin() as connection:
        for constraint_name in old_unique_names:
            connection.execute(text(f'ALTER TABLE user_mods DROP CONSTRAINT IF EXISTS "{constraint_name}"'))
        old_unique_index_names = [
            row.indexname
            for row in connection.execute(
                text(
                    "SELECT indexname "
                    "FROM pg_indexes "
                    "WHERE schemaname = current_schema() "
                    "AND tablename = 'user_mods' "
                    "AND indexname <> 'uq_user_mods_modset_mod' "
                    "AND indexdef ILIKE 'CREATE UNIQUE INDEX%' "
                    "AND indexdef ILIKE '%(mod_id)%' "
                    "AND indexdef NOT ILIKE '%(modset_id, mod_id)%'"
                )
            ).all()
        ]
        for index_name in old_unique_index_names:
            connection.execute(text(f'DROP INDEX IF EXISTS "{index_name}"'))
        connection.execute(
            text(
                "DO $$ BEGIN "
                "IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_user_mods_modset_mod') THEN "
                "ALTER TABLE user_mods ADD CONSTRAINT uq_user_mods_modset_mod UNIQUE (modset_id, mod_id); "
                "END IF; "
                "END $$;"
            )
        )


def _migrate_user_mod_load_order(engine: Engine) -> None:
    inspector = inspect(engine)
    if "user_mods" not in inspector.get_table_names():
        return
    user_mod_columns = {column["name"] for column in inspector.get_columns("user_mods")}
    if "load_order" not in user_mod_columns:
        return
    with engine.begin() as connection:
        connection.execute(text("UPDATE user_mods SET load_order = 500 WHERE load_order IS NULL"))
        if engine.dialect.name == "postgresql":
            connection.execute(text("ALTER TABLE user_mods ALTER COLUMN load_order SET DEFAULT 500"))
            connection.execute(text("ALTER TABLE user_mods ALTER COLUMN load_order SET NOT NULL"))
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_user_mods_modset_load_order ON user_mods (modset_id, load_order)"))
        else:
            connection.execute(text("CREATE INDEX IF NOT EXISTS ix_user_mods_modset_load_order ON user_mods (modset_id, load_order)"))


def _migrate_mod_versions(engine: Engine, inspector) -> None:
    if "mod_versions" not in inspector.get_table_names():
        return

    mod_version_columns = {column["name"] for column in inspector.get_columns("mod_versions")}
    if "last_modified_at" not in mod_version_columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE mod_versions ADD COLUMN last_modified_at TIMESTAMP WITH TIME ZONE"))


def _migrate_discord_webhooks(engine: Engine, inspector) -> None:
    if "discord_webhooks" not in inspector.get_table_names():
        return
    with engine.begin() as connection:
        rows = connection.execute(text("SELECT id, webhook_url FROM discord_webhooks")).all()
        for row in rows:
            webhook_url = str(row.webhook_url or "")
            if not webhook_url or is_encrypted_webhook_url(webhook_url):
                continue
            connection.execute(
                text("UPDATE discord_webhooks SET webhook_url = :webhook_url WHERE id = :id"),
                {"id": int(row.id), "webhook_url": encrypt_webhook_url(webhook_url)},
            )


def _migrate_discord_webhook_modsets(engine: Engine, inspector) -> None:
    table_names = set(inspector.get_table_names())
    if "discord_webhooks" not in table_names or "modsets" not in table_names:
        return
    # Existing scopes are authoritative, even when no modsets are selected.
    # Only installations predating the scope table need the all-modsets backfill.
    if "discord_webhook_modsets" in table_names:
        return
    if "discord_webhook_modsets" not in table_names:
        with engine.begin() as connection:
            if engine.dialect.name == "postgresql":
                connection.execute(
                    text(
                        "CREATE TABLE IF NOT EXISTS discord_webhook_modsets ("
                        "webhook_id INTEGER NOT NULL REFERENCES discord_webhooks(id) ON DELETE CASCADE, "
                        "modset_id INTEGER NOT NULL REFERENCES modsets(id) ON DELETE CASCADE, "
                        "PRIMARY KEY (webhook_id, modset_id))"
                    )
                )
            else:
                connection.execute(
                    text(
                        "CREATE TABLE IF NOT EXISTS discord_webhook_modsets ("
                        "webhook_id INTEGER NOT NULL, "
                        "modset_id INTEGER NOT NULL, "
                        "PRIMARY KEY (webhook_id, modset_id), "
                        "FOREIGN KEY(webhook_id) REFERENCES discord_webhooks(id) ON DELETE CASCADE, "
                        "FOREIGN KEY(modset_id) REFERENCES modsets(id) ON DELETE CASCADE)"
                    )
                )
    with engine.begin() as connection:
        webhook_ids = [int(row.id) for row in connection.execute(text("SELECT id FROM discord_webhooks")).all()]
        modset_ids = [int(row.id) for row in connection.execute(text("SELECT id FROM modsets")).all()]
        if not webhook_ids or not modset_ids:
            return
        if engine.dialect.name == "postgresql":
            for webhook_id in webhook_ids:
                for modset_id in modset_ids:
                    connection.execute(
                        text(
                            "INSERT INTO discord_webhook_modsets (webhook_id, modset_id) "
                            "VALUES (:webhook_id, :modset_id) ON CONFLICT DO NOTHING"
                        ),
                        {"webhook_id": webhook_id, "modset_id": modset_id},
                    )
        else:
            for webhook_id in webhook_ids:
                for modset_id in modset_ids:
                    connection.execute(
                        text(
                            "INSERT OR IGNORE INTO discord_webhook_modsets (webhook_id, modset_id) "
                            "VALUES (:webhook_id, :modset_id)"
                        ),
                        {"webhook_id": webhook_id, "modset_id": modset_id},
                    )


def _migrate_users(engine: Engine, inspector) -> None:
    if "users" not in inspector.get_table_names():
        return
    user_columns = {column["name"] for column in inspector.get_columns("users")}
    if "active_modset_id" not in user_columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE users ADD COLUMN active_modset_id INTEGER"))
    if "theme_preference" not in user_columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE users ADD COLUMN theme_preference VARCHAR(16) NOT NULL DEFAULT 'dark'"))
    elif engine.dialect.name == "postgresql":
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE users ALTER COLUMN theme_preference SET DEFAULT 'dark'"))
    if "accent_color" not in user_columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE users ADD COLUMN accent_color VARCHAR(16) NOT NULL DEFAULT 'green'"))
    if "session_version" not in user_columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0"))
    elif engine.dialect.name == "postgresql":
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE users ALTER COLUMN session_version SET DEFAULT 0"))
    if "oidc_issuer" not in user_columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE users ADD COLUMN oidc_issuer VARCHAR(255)"))
    if "oidc_subject" not in user_columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE users ADD COLUMN oidc_subject VARCHAR(255)"))
    if "email" not in user_columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE users ADD COLUMN email VARCHAR(255)"))
    if engine.dialect.name == "postgresql":
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL"))
            connection.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS ix_users_oidc_identity "
                    "ON users (oidc_issuer, oidc_subject) "
                    "WHERE oidc_issuer IS NOT NULL AND oidc_subject IS NOT NULL"
                )
            )
    else:
        with engine.begin() as connection:
            connection.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS ix_users_oidc_identity "
                    "ON users (oidc_issuer, oidc_subject) "
                    "WHERE oidc_issuer IS NOT NULL AND oidc_subject IS NOT NULL"
                )
            )

    if "active_modset_id" not in user_columns:
        with engine.begin() as connection:
            default_modset_id = connection.execute(text("SELECT id FROM modsets ORDER BY id LIMIT 1")).scalar()
            if default_modset_id is not None:
                connection.execute(
                    text("UPDATE users SET active_modset_id = :modset_id WHERE active_modset_id IS NULL"),
                    {"modset_id": int(default_modset_id)},
                )

    if engine.dialect.name == "postgresql":
        inspector = inspect(engine)
        fk_names = {fk["name"] for fk in inspector.get_foreign_keys("users") if fk.get("name")}
        if "users_active_modset_id_fkey" not in fk_names:
            with engine.begin() as connection:
                connection.execute(
                    text(
                        "ALTER TABLE users "
                        "ADD CONSTRAINT users_active_modset_id_fkey "
                        "FOREIGN KEY (active_modset_id) REFERENCES modsets(id) ON DELETE SET NULL"
                    )
                )


def _migrate_modsets_postgres(engine: Engine) -> None:
    inspector = inspect(engine)
    fk_names = {fk["name"] for fk in inspector.get_foreign_keys("modsets") if fk.get("name")}
    with engine.begin() as connection:
        if "modsets_owner_user_id_fkey" not in fk_names:
            connection.execute(
                text(
                    "ALTER TABLE modsets "
                    "ADD CONSTRAINT modsets_owner_user_id_fkey "
                    "FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL"
                )
            )


def _ensure_default_modset(engine: Engine) -> None:
    with engine.begin() as connection:
        count = connection.execute(text("SELECT COUNT(*) FROM modsets")).scalar() or 0
        if int(count) > 0:
            return
        connection.execute(text("INSERT INTO modsets (name, shared) VALUES ('Default', false)"))


def _backfill_modset_ownership(engine: Engine) -> None:
    with engine.begin() as connection:
        owner_id = connection.execute(
            text("SELECT id FROM users ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, id LIMIT 1")
        ).scalar()
        if owner_id is None:
            return
        connection.execute(
            text("UPDATE modsets SET owner_user_id = :owner_id WHERE owner_user_id IS NULL"),
            {"owner_id": int(owner_id)},
        )


def _backfill_dependency_origin(engine: Engine) -> None:
    with engine.begin() as connection:
        modsets = connection.execute(text("SELECT DISTINCT modset_id FROM user_mods WHERE modset_id IS NOT NULL")).all()
        for row in modsets:
            modset_id = int(row.modset_id)
            mappings = connection.execute(
                text(
                    "SELECT um.mod_id, um.current_version, m.dependencies "
                    "FROM user_mods um "
                    "JOIN mods m ON m.id = um.mod_id "
                    "WHERE um.modset_id = :modset_id"
                ),
                {"modset_id": modset_id},
            ).all()
            tracked_ids = {mapping.mod_id for mapping in mappings}
            dependency_ids: set[str] = set()
            for mapping in mappings:
                dependencies = mapping.dependencies or []
                if isinstance(dependencies, str):
                    try:
                        dependencies = json.loads(dependencies)
                    except json.JSONDecodeError:
                        dependencies = []
                if not isinstance(dependencies, list):
                    continue
                for dependency in dependencies:
                    if not isinstance(dependency, dict):
                        continue
                    dependency_url = str(dependency.get("url") or "")
                    dependency_name = str(dependency.get("name") or "").strip()
                    dependency_id = ""
                    if "/workshop/" in dependency_url:
                        dependency_id = dependency_url.split("/workshop/", 1)[1].split("/", 1)[0].split("?", 1)[0].split("#", 1)[0].split("-", 1)[0].strip()
                    elif dependency_name in tracked_ids:
                        dependency_id = dependency_name
                    if dependency_id and dependency_id in tracked_ids:
                        dependency_ids.add(dependency_id)
            for dependency_id in dependency_ids:
                connection.execute(
                    text(
                        "UPDATE user_mods SET dependency_origin = true "
                        "WHERE modset_id = :modset_id AND mod_id = :mod_id"
                    ),
                    {"modset_id": modset_id, "mod_id": dependency_id},
                )


def _migrate_refresh_jobs(engine: Engine) -> None:
    from app.models import ModRefreshJob

    with engine.begin() as connection:
        if engine.dialect.name == "sqlite":
            connection.exec_driver_sql("BEGIN")
        if engine.dialect.name == "postgresql":
            connection.execute(text("SELECT pg_advisory_xact_lock(674293501)"))
        connection.execute(text(
            "CREATE TABLE IF NOT EXISTS schema_migrations ("
            "version VARCHAR(120) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)"
        ))
        version = "002_mod_refresh_jobs"
        if connection.execute(text("SELECT version FROM schema_migrations WHERE version = :version"), {"version": version}).first():
            return
        ModRefreshJob.__table__.create(bind=connection, checkfirst=True)
        connection.execute(text("INSERT INTO schema_migrations (version) VALUES (:version)"), {"version": version})


def _migrate_base_modsets(engine: Engine) -> None:
    from app.models import ModSetExportOrder

    with engine.begin() as connection:
        if engine.dialect.name == "sqlite":
            connection.exec_driver_sql("BEGIN")
        if engine.dialect.name == "postgresql":
            connection.execute(text("SELECT pg_advisory_xact_lock(674293501)"))
        columns = {column["name"] for column in inspect(connection).get_columns("modsets")}
        if "base_modset_id" not in columns:
            connection.execute(text("ALTER TABLE modsets ADD COLUMN base_modset_id INTEGER REFERENCES modsets(id) ON DELETE RESTRICT"))
        connection.execute(text("CREATE INDEX IF NOT EXISTS ix_modsets_base_modset_id ON modsets (base_modset_id)"))
        ModSetExportOrder.__table__.create(bind=connection, checkfirst=True)
        connection.execute(text("INSERT INTO schema_migrations (version) VALUES ('003_base_modsets') ON CONFLICT DO NOTHING"))


def _migrate_base_order(engine: Engine) -> None:
    with engine.begin() as connection:
        if engine.dialect.name == "sqlite":
            connection.exec_driver_sql("BEGIN")
        if engine.dialect.name == "postgresql":
            connection.execute(text("SELECT pg_advisory_xact_lock(674293501)"))
        if "export_order_mode" not in {c["name"] for c in inspect(connection).get_columns("modsets")}:
            connection.execute(text("ALTER TABLE modsets ADD COLUMN export_order_mode VARCHAR(16) NOT NULL DEFAULT 'independent'"))
        if "before_mod_ids" not in {c["name"] for c in inspect(connection).get_columns("modset_export_orders")}:
            connection.execute(text("ALTER TABLE modset_export_orders ADD COLUMN before_mod_ids JSON"))
        connection.execute(text("INSERT INTO schema_migrations (version) VALUES ('004_base_export_order') ON CONFLICT DO NOTHING"))


def _migrate_sync_access(engine: Engine) -> None:
    from app.models import ModsetSyncAccess

    with engine.begin() as connection:
        if engine.dialect.name == "sqlite":
            connection.exec_driver_sql("BEGIN")
        if engine.dialect.name == "postgresql":
            connection.execute(text("SELECT pg_advisory_xact_lock(674293501)"))
        ModsetSyncAccess.__table__.create(bind=connection, checkfirst=True)
        connection.execute(text("INSERT INTO schema_migrations (version) VALUES ('005_modset_sync_access') ON CONFLICT DO NOTHING"))


def _migrate_sync_configuration(engine: Engine) -> None:
    with engine.begin() as connection:
        if engine.dialect.name == "sqlite":
            connection.exec_driver_sql("BEGIN")
        if engine.dialect.name == "postgresql":
            connection.execute(text("SELECT pg_advisory_xact_lock(674293501)"))
        columns = {column["name"] for column in inspect(connection).get_columns("modset_sync_access")}
        if "encrypted_key" not in columns:
            connection.execute(text("ALTER TABLE modset_sync_access ADD COLUMN encrypted_key TEXT"))
        if "configuration" not in columns:
            connection.execute(text("ALTER TABLE modset_sync_access ADD COLUMN configuration JSON"))
        connection.execute(text("INSERT INTO schema_migrations (version) VALUES ('006_sync_configuration') ON CONFLICT DO NOTHING"))


def _migrate_sync_without_user(engine: Engine) -> None:
    """Sync keys stop depending on their creator. Keys that are blocked today must not come back to life."""
    with engine.begin() as connection:
        if engine.dialect.name == "sqlite":
            connection.exec_driver_sql("BEGIN")
        if engine.dialect.name == "postgresql":
            connection.execute(text("SELECT pg_advisory_xact_lock(674293501)"))
        if connection.execute(text("SELECT 1 FROM schema_migrations WHERE version='008_sync_access_without_user'")).first():
            return
        if "requires_renewal" not in {column["name"] for column in inspect(connection).get_columns("modset_sync_access")}:
            connection.execute(text("ALTER TABLE modset_sync_access ADD COLUMN requires_renewal BOOLEAN NOT NULL DEFAULT false"))
        connection.execute(text(
            "UPDATE modset_sync_access SET requires_renewal = true WHERE creator_user_id IS NULL "
            "OR creator_user_id NOT IN (SELECT id FROM users WHERE is_active AND role = 'admin')"
        ))
        connection.execute(text("INSERT INTO schema_migrations (version) VALUES ('008_sync_access_without_user') ON CONFLICT DO NOTHING"))
