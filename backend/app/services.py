import asyncio
import queue
import threading
from dataclasses import dataclass

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.base_modsets import synchronize_derived_modsets
from app.config import get_settings
from app.database import SessionLocal
from app.discord_webhooks import notify_update_available
from app.mod_dependencies import (
    dependency_mod_id,
    synchronize_dependency_tracking_for_modset,
    synchronize_dependency_tracking_for_modset_state,
    track_and_refresh_dependencies_for_installed_mod,
)
from app.mod_persistence import upsert_scraped_mod
from app.mod_queries import (
    collect_dependency_sets,
    inherited_mapping,
    get_mod_or_none,
    get_mod_read,
    get_user_mod_or_none,
    list_mods as list_mods_query,
    list_tracked_user_mods,
    normalize_dependencies,
)
from app.models import Mod, UserMod, ModSet, ModSetExportOrder
from app.schemas_mods import ModCreate, ModRead, RefreshResult, UserModUpdate
from app.scraper import ScrapedMod, WorkshopScraper
from app.workshop_provider import HybridWorkshopMetadataProvider, get_workshop_metadata_provider


class ModDeleteBlockedError(Exception):
    pass


@dataclass(frozen=True)
class MetadataRefreshJob:
    mod_id: str
    modset_id: int
    send_update_notifications: bool = False
    dependencies_first: bool = False


_METADATA_REFRESH_WORKERS = 2
_metadata_refresh_queue: queue.Queue[MetadataRefreshJob] = queue.Queue()
_metadata_refresh_pending: dict[tuple[str, int, bool], set[str]] = {}
_metadata_refresh_lock = threading.Lock()
_metadata_refresh_workers_started = False


async def create_mod(db: Session, payload: ModCreate, modset_id: int, defer_metadata_refresh: bool = False) -> ModRead:
    if inherited_mapping(db, modset_id, payload.id):
        raise HTTPException(status_code=409, detail="This mod is inherited. Its version is managed in the parent modset.")
    existing = get_user_mod_or_none(db, payload.id, modset_id)
    if existing and existing.tracking_reason == "manual":
        raise HTTPException(status_code=409, detail="This mod is already in this modset. Change its version in the mod view.")
    if defer_metadata_refresh:
        # Ask the Workshop before tracking anything, so a wrong ID leaves nothing behind.
        await fetch_and_upsert_mods(db, WorkshopScraper(get_settings().workshop_base_url), [payload.id])
        db.flush()
    mod = db.get(Mod, payload.id)
    if not mod:
        mod = Mod(id=payload.id)
        db.add(mod)
        db.flush()

    user_mod = get_user_mod_or_none(db, payload.id, modset_id)
    if not user_mod:
        db.add(
            UserMod(
                modset_id=modset_id,
                mod_id=payload.id,
                current_version=payload.current_version,
                pinned=payload.pinned,
                tracking_reason="manual",
            )
        )
    else:
        # An automatically tracked dependency becomes a manual mod; adding never clears a version.
        user_mod.current_version = payload.current_version or user_mod.current_version
        user_mod.pinned = payload.pinned or user_mod.pinned
        user_mod.tracking_reason = "manual"

    synchronize_derived_modsets(db, modset_id)
    db.commit()
    if defer_metadata_refresh:
        synchronize_dependency_tracking_for_modset_state(db, modset_id)
    else:
        await refresh_mod(db, payload.id, modset_id, send_update_notifications=False)
    read = get_mod_read(db, payload.id, modset_id)
    assert read is not None
    return read


async def update_user_mod(
    db: Session,
    mod_id: str,
    payload: UserModUpdate,
    modset_id: int,
    provided_fields: set[str] | None = None,
    deactivate_orphan_dependencies: bool = False,
    send_update_notifications: bool = False,
    defer_metadata_refresh: bool = False,
) -> ModRead | None:
    settings_modset = db.get(ModSet, modset_id)
    fields = provided_fields if provided_fields is not None else payload.model_fields_set
    if "load_order" in fields and settings_modset and settings_modset.base_modset_id and settings_modset.export_order_mode == "base":
        raise HTTPException(status_code=409, detail="Parent order is binding. Use the complete modset load-order endpoint to place local mods.")
    if inherited_mapping(db, modset_id, mod_id):
        fields = provided_fields if provided_fields is not None else payload.model_fields_set
        if fields - {"load_order"}:
            raise HTTPException(status_code=409, detail="Inherited mods can only change export order. Edit the version in the parent modset.")
        if payload.load_order is not None:
            from app.modset_service import set_inherited_order
            set_inherited_order(db, modset_id, mod_id, payload.load_order)
            db.commit()
        return get_mod_read(db, mod_id, modset_id)
    mod = db.get(Mod, mod_id)
    if not mod:
        return None

    user_mod = get_user_mod_or_none(db, mod_id, modset_id)
    if not user_mod:
        user_mod = UserMod(modset_id=modset_id, mod_id=mod_id, tracking_reason="manual")
        db.add(user_mod)
    previous_current_version = (user_mod.current_version or "").strip()
    provided_fields = provided_fields or set(payload.model_fields_set)

    if "current_version" in provided_fields and not payload.current_version and user_mod.current_version:
        for child_id in db.scalars(select(ModSet.id).where(ModSet.base_modset_id == modset_id)):
            required, _ = collect_dependency_sets(list_tracked_user_mods(db, child_id))
            if mod_id in required:
                raise HTTPException(status_code=409, detail="This parent mod is required by an installed mod in a child modset.")
    if "current_version" in provided_fields:
        user_mod.current_version = payload.current_version
    if "pinned" in provided_fields and payload.pinned is not None:
        user_mod.pinned = payload.pinned
    if "is_core" in provided_fields and payload.is_core is not None:
        user_mod.is_core = payload.is_core
    if "load_order" in provided_fields and payload.load_order is not None:
        user_mod.load_order = payload.load_order
    user_mod.tracking_reason = "manual"

    db.commit()
    current_version = (user_mod.current_version or "").strip()
    if deactivate_orphan_dependencies and previous_current_version and not current_version:
        orphaned_dependency_ids = find_orphaned_dependency_ids_for_mod_delete(db, mod_id, modset_id)
        deactivate_dependency_tracking(db, modset_id, orphaned_dependency_ids)
    if defer_metadata_refresh:
        refreshed = get_mod_or_none(db, mod_id, modset_id)
        if refreshed:
            synchronize_dependency_tracking_for_modset_state(db, modset_id)
        read = get_mod_read(db, mod_id, modset_id)
        if read and send_update_notifications:
            await notify_update_available(db, modset_id, read)
        return read
    metadata_provider = get_workshop_metadata_provider(get_settings())
    # If a mod transitions from "no installed version" to a defined version, try a full refresh first.
    # If that fails (network/workshop issue), fall back to the stored dependency list so dependency
    # tracking is still applied for the active modset.
    if not previous_current_version and current_version:
        try:
            return await refresh_mod(db, mod_id, modset_id, send_update_notifications=send_update_notifications)
        except Exception:
            refreshed = get_mod_or_none(db, mod_id, modset_id)
            if refreshed:
                await track_and_refresh_dependencies_for_installed_mod(db, refreshed, modset_id, metadata_provider)
            read = get_mod_read(db, mod_id, modset_id)
            if read and send_update_notifications:
                await notify_update_available(db, modset_id, read)
            return read

    refreshed = get_mod_or_none(db, mod_id, modset_id)
    if refreshed:
        await track_and_refresh_dependencies_for_installed_mod(db, refreshed, modset_id, metadata_provider)
    read = get_mod_read(db, mod_id, modset_id)
    if read and send_update_notifications:
        await notify_update_available(db, modset_id, read)
    return read


async def refresh_mod_background(
    mod_id: str, modset_id: int, send_update_notifications: bool = False, *, dependencies_first: bool = False,
) -> None:
    db = SessionLocal()
    try:
        provider = get_workshop_metadata_provider(get_settings())
        if not isinstance(provider, HybridWorkshopMetadataProvider):
            await refresh_mod(db, mod_id, modset_id, send_update_notifications=send_update_notifications)
            return
        await refresh_workshop_then_reforger(db, mod_id, modset_id, provider, dependencies_first=dependencies_first)
        if send_update_notifications:
            read = get_mod_read(db, mod_id, modset_id)
            if read:
                await notify_update_available(db, modset_id, read)
    except Exception as exc:
        print(f"Background metadata refresh failed for mod={mod_id} modset={modset_id}: {exc}", flush=True)
    finally:
        db.close()


async def refresh_workshop_then_reforger(
    db: Session, mod_id: str, modset_id: int, provider: HybridWorkshopMetadataProvider,
    *, dependencies_first: bool = False,
) -> None:
    crawled: dict[str, ScrapedMod] = {}

    def record_crawl(scraped: ScrapedMod) -> None:
        crawled[scraped.id] = scraped
        with _metadata_refresh_lock:
            pending = _metadata_refresh_pending.get((mod_id, modset_id, dependencies_first))
            if pending is not None:
                pending.add(scraped.id)

    if dependencies_first:
        await synchronize_dependency_tracking_for_modset(db, modset_id, provider.scraper, on_crawled=record_crawl)

    with _metadata_refresh_lock:
        initial_refresh_pending = dependencies_first and (mod_id, modset_id, False) in _metadata_refresh_pending
    if not initial_refresh_pending:
        scraped = await provider.scraper.fetch_mod(mod_id)
        upsert_scraped_mod(db, scraped)
        record_crawl(scraped)
        if get_mod_or_none(db, mod_id, modset_id):
            await synchronize_dependency_tracking_for_modset(db, modset_id, provider.scraper, on_crawled=record_crawl)

    # Release the read transaction while the external version check runs.
    db.rollback()
    confirmed = await provider.confirm_latest_versions(crawled)
    for confirmed_id in confirmed:
        result = crawled[confirmed_id]
        # A newer crawl may have finished while Reforger was working.
        current = db.scalar(select(Mod.id).where(
            Mod.id == result.id, Mod.last_checked == result.last_checked,
        ).with_for_update())
        if current:
            upsert_scraped_mod(db, result)


def schedule_mod_metadata_refresh(
    mod_id: str, modset_id: int, send_update_notifications: bool = False, *, dependencies_first: bool = False,
) -> None:
    global _metadata_refresh_workers_started

    normalized_mod_id = mod_id.strip().upper()
    job_key = (normalized_mod_id, modset_id, dependencies_first)
    with _metadata_refresh_lock:
        if not _metadata_refresh_workers_started:
            _start_metadata_refresh_workers()
            _metadata_refresh_workers_started = True
        if job_key in _metadata_refresh_pending:
            return
        _metadata_refresh_pending[job_key] = {normalized_mod_id}

    _metadata_refresh_queue.put(MetadataRefreshJob(normalized_mod_id, modset_id, send_update_notifications, dependencies_first))


def _start_metadata_refresh_workers() -> None:
    for worker_index in range(_METADATA_REFRESH_WORKERS):
        thread = threading.Thread(target=_metadata_refresh_worker, name=f"mod-refresh-worker-{worker_index + 1}", daemon=True)
        thread.start()


def _metadata_refresh_worker() -> None:
    while True:
        job = _metadata_refresh_queue.get()
        try:
            asyncio.run(
                refresh_mod_background(
                    job.mod_id,
                    job.modset_id,
                    send_update_notifications=job.send_update_notifications,
                    dependencies_first=job.dependencies_first,
                )
            )
        finally:
            with _metadata_refresh_lock:
                _metadata_refresh_pending.pop((job.mod_id, job.modset_id, job.dependencies_first), None)
            _metadata_refresh_queue.task_done()


async def refresh_mod(db: Session, mod_id: str, modset_id: int, send_update_notifications: bool = False) -> ModRead:
    metadata_provider = get_workshop_metadata_provider(get_settings())
    await fetch_and_upsert_mods(db, metadata_provider, [mod_id])
    refreshed = get_mod_or_none(db, mod_id, modset_id)
    assert refreshed is not None
    await track_and_refresh_dependencies_for_installed_mod(db, refreshed, modset_id, metadata_provider)
    read = get_mod_read(db, mod_id, modset_id)
    assert read is not None
    if send_update_notifications:
        await notify_update_available(db, modset_id, read)
    return read


async def refresh_all_mods(db: Session, send_update_notifications: bool = False, use_reliable_latest: bool = True, modset_id: int | None = None) -> RefreshResult:
    query = select(UserMod.mod_id).distinct().order_by(UserMod.mod_id)
    if modset_id is not None:
        query = query.where(UserMod.modset_id == modset_id)
    mod_ids = [row.mod_id for row in list_tracked_user_mods(db, modset_id)] if modset_id is not None else list(db.scalars(query).all())
    failed: dict[str, str] = {}
    refreshed = 0
    for mod_id in mod_ids:
        try:
            if modset_id is not None:
                await refresh_mod(db, mod_id, modset_id, send_update_notifications=send_update_notifications)
            else:
                await refresh_mod_for_all_modsets(
                    db,
                    mod_id,
                    send_update_notifications=send_update_notifications,
                    use_reliable_latest=use_reliable_latest,
                )
            refreshed += 1
        except Exception as exc:
            failed[mod_id] = str(exc)
    return RefreshResult(refreshed=refreshed, failed=failed)


async def refresh_mod_for_all_modsets(
    db: Session,
    mod_id: str,
    send_update_notifications: bool = False,
    use_reliable_latest: bool = True,
) -> None:
    # Refreshes global workshop data once, then updates dependency tracking in each modset that tracks the mod.
    settings = get_settings()
    metadata_provider = (
        get_workshop_metadata_provider(settings)
        if use_reliable_latest
        else WorkshopScraper(settings.workshop_base_url)
    )
    await fetch_and_upsert_mods(db, metadata_provider, [mod_id])

    modset_ids = list(db.scalars(select(UserMod.modset_id).where(UserMod.mod_id == mod_id).distinct()).all())
    derived_ids = list(db.scalars(select(ModSet.id).where(ModSet.base_modset_id.in_(modset_ids))).all())
    for modset_id in dict.fromkeys(modset_ids + derived_ids):
        refreshed = get_mod_or_none(db, mod_id, modset_id)
        if not refreshed:
            continue
        await track_and_refresh_dependencies_for_installed_mod(db, refreshed, modset_id, metadata_provider)
        read = get_mod_read(db, mod_id, modset_id)
        if read and send_update_notifications:
            await notify_update_available(db, modset_id, read)


async def fetch_and_upsert_mods(db: Session, metadata_provider, mod_ids: list[str]) -> None:
    if hasattr(metadata_provider, "fetch_mods"):
        scraped_mods = (await metadata_provider.fetch_mods(mod_ids)).values()
    else:
        scraped_mods = [await metadata_provider.fetch_mod(mod_id) for mod_id in mod_ids]
    for scraped in scraped_mods:
        upsert_scraped_mod(db, scraped)


def delete_mod(db: Session, mod_id: str, modset_id: int, deactivate_orphan_dependencies: bool = False) -> bool:
    if inherited_mapping(db, modset_id, mod_id):
        raise HTTPException(status_code=409, detail="Inherited mods cannot be removed. Edit the parent modset or detach it first.")
    user_mod = get_user_mod_or_none(db, mod_id, modset_id)
    if not user_mod:
        return False
    if is_delete_blocked(db, mod_id, modset_id):
        raise ModDeleteBlockedError("Cannot delete a mod that is an active dependency of another tracked mod.")
    orphaned_dependency_ids = find_orphaned_dependency_ids_for_mod_delete(db, mod_id, modset_id)
    db.delete(user_mod)
    db.execute(delete(ModSetExportOrder).where(ModSetExportOrder.modset_id == modset_id, ModSetExportOrder.mod_id == mod_id))
    child_ids = select(ModSet.id).where(ModSet.base_modset_id == modset_id)
    db.execute(delete(ModSetExportOrder).where(ModSetExportOrder.modset_id.in_(child_ids), ModSetExportOrder.mod_id == mod_id))
    db.commit()
    if deactivate_orphan_dependencies:
        deactivate_dependency_tracking(db, modset_id, orphaned_dependency_ids)
    synchronize_dependency_tracking_for_modset_state(db, modset_id)
    return True


def list_mods(db: Session, modset_id: int) -> list[ModRead]:
    with _metadata_refresh_lock:
        pending = {
            mod_id for (_, scope, _), mod_ids in _metadata_refresh_pending.items()
            if scope == modset_id for mod_id in mod_ids
        }
    mods = list_mods_query(db, modset_id)
    for mod in mods:
        mod.metadata_refresh_pending = mod.id in pending
    return mods


def is_delete_blocked(db: Session, mod_id: str, modset_id: int) -> bool:
    mappings = list_tracked_user_mods(db, modset_id)
    dependency_ids, _ = collect_dependency_sets(mappings)
    if mod_id in dependency_ids:
        return True
    for child_id in db.scalars(select(ModSet.id).where(ModSet.base_modset_id == modset_id)):
        child_dependencies, _ = collect_dependency_sets(list_tracked_user_mods(db, child_id))
        if mod_id in child_dependencies:
            return True
    return False


def find_orphaned_dependency_ids_for_mod_delete(db: Session, mod_id: str, modset_id: int) -> list[str]:
    mappings = list_tracked_user_mods(db, modset_id)
    selected_mapping = next((mapping for mapping in mappings if mapping.mod_id == mod_id), None)
    if not selected_mapping:
        return []

    candidate_ids: set[str] = set()
    for dependency in normalize_dependencies(selected_mapping.mod.dependencies or []):
        dependency_id = dependency_mod_id(dependency, db)
        if not dependency_id or dependency_id == mod_id:
            continue
        tracked_dependency = next((mapping for mapping in mappings if mapping.mod_id == dependency_id), None)
        if tracked_dependency and tracked_dependency.dependency_origin:
            candidate_ids.add(dependency_id)

    if not candidate_ids:
        return []

    remaining_mappings = [mapping for mapping in mappings if mapping.mod_id != mod_id and (mapping.current_version or "").strip()]
    orphaned_ids: list[str] = []
    for candidate_id in sorted(candidate_ids):
        still_required = False
        candidate_mod = next((mapping.mod for mapping in mappings if mapping.mod_id == candidate_id), None)
        if not candidate_mod:
            continue
        for mapping in remaining_mappings:
            if any(dependency_matches_candidate(dependency, candidate_mod, db) for dependency in normalize_dependencies(mapping.mod.dependencies or [])):
                still_required = True
                break
        if not still_required:
            orphaned_ids.append(candidate_id)
    return orphaned_ids


def dependency_matches_candidate(dependency, candidate_mod: Mod, db: Session) -> bool:
    dependency_id = dependency_mod_id(dependency, db)
    return dependency_id == candidate_mod.id if dependency_id else False


def deactivate_dependency_tracking(db: Session, modset_id: int, mod_ids: list[str]) -> None:
    if not mod_ids:
        return
    mappings = list(
        db.scalars(select(UserMod).where(UserMod.modset_id == modset_id, UserMod.mod_id.in_(mod_ids))).all()
    )
    for mapping in mappings:
        if not inherited_mapping(db, modset_id, mapping.mod_id) and not is_delete_blocked(db, mapping.mod_id, modset_id):
            mapping.current_version = None
    db.commit()
