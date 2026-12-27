"""Import of an exported modset.

Validation does all Workshop work, in small batches the client can show progress for,
and caches the result. The import itself then needs no network and is one transaction.
"""
from __future__ import annotations

import asyncio
import threading
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.base_modsets import lock_inheritance_graph
from app.config import get_settings
from app.mod_dependencies import dependency_mod_id, synchronize_dependency_tracking_for_modset_state
from app.mod_persistence import upsert_scraped_mod
from app.mod_queries import normalize_dependencies
from app.models import Mod, ModSet, ModVersion, User, UserMod
from app.modset_service import ModSetConflictError, modset_read
from app.schemas_modsets import ModSetImport, ModSetImportCheck, ModSetRead
from app.scraper import ScrapedMod, WorkshopScraper

# Older cached metadata is fetched again, so an import does not start out stale.
CACHE_MAX_AGE = timedelta(hours=24)

# Shared by all requests: however many validations run, the Workshop sees at most this many at once.
_workshop_slots = threading.BoundedSemaphore(8)


def check_mods(db: Session, mod_ids: list[str]) -> list[ModSetImportCheck]:
    ids = list(dict.fromkeys(mod_ids))
    cached = {mod.id: mod for mod in db.scalars(select(Mod).where(Mod.id.in_(ids)))}
    stale_before = datetime.now(timezone.utc) - CACHE_MAX_AGE
    to_fetch = [mod_id for mod_id in ids if not _is_fresh(cached.get(mod_id), stale_before)]
    # Do not keep a transaction open while waiting for the Workshop.
    db.rollback()
    fetched = asyncio.run(_fetch_all(to_fetch)) if to_fetch else {}

    for result in fetched.values():
        if isinstance(result, ScrapedMod):
            try:
                upsert_scraped_mod(db, result)
            except IntegrityError:
                # Another request stored the same mod at the same time.
                db.rollback()

    # "database" means a modset already uses the mod; cached metadata alone does not count.
    used = set(db.scalars(select(UserMod.mod_id).where(UserMod.mod_id.in_(ids))))
    checks = []
    for mod_id in ids:
        mod = db.get(Mod, mod_id)
        if mod and mod.last_checked and mod.name:
            dependencies = [dependency_mod_id(entry, db) for entry in normalize_dependencies(mod.dependencies or [])]
            checks.append(ModSetImportCheck(
                modId=mod_id, status="ok", name=mod.name,
                source="database" if mod_id in used else "workshop", latest_version=mod.latest_version,
                versions=list(db.scalars(select(ModVersion.version).where(ModVersion.mod_id == mod_id))),
                dependencies=[dependency for dependency in dependencies if dependency and dependency != mod_id],
            ))
        else:
            checks.append(ModSetImportCheck(modId=mod_id, status=fetched.get(mod_id) or "not_found"))
    return checks


def name_is_taken(db: Session, name: str) -> bool:
    return db.scalar(select(ModSet.id).where(func.lower(ModSet.name) == name.strip().casefold())) is not None


def import_modset(db: Session, user: User, payload: ModSetImport) -> ModSetRead:
    lock_inheritance_graph(db)
    name = payload.name.strip()
    if name_is_taken(db, name):
        raise ModSetConflictError("Modset name already exists")

    ids = [entry.modId for entry in payload.mods]
    known = set(db.scalars(select(Mod.id).where(Mod.id.in_(ids), Mod.last_checked.is_not(None))))
    unchecked = [mod_id for mod_id in ids if mod_id not in known]
    if unchecked:
        raise ModSetConflictError(f"Validate the list again. Unchecked mods: {', '.join(unchecked[:5])}")

    modset = ModSet(name=name, owner_user_id=user.id)
    db.add(modset)
    db.flush()
    for index, entry in enumerate(payload.mods):
        db.add(UserMod(
            modset_id=modset.id,
            mod_id=entry.modId,
            current_version=entry.version,
            tracking_reason="manual",
            load_order=500 + index * 10,
        ))
    db.commit()
    # Uses the cached dependency lists only; missing dependencies appear without a version.
    synchronize_dependency_tracking_for_modset_state(db, modset.id)
    db.refresh(modset)
    return modset_read(db, modset, user)


def _is_fresh(mod: Mod | None, stale_before: datetime) -> bool:
    if not mod or not mod.name or not mod.last_checked:
        return False
    checked = mod.last_checked if mod.last_checked.tzinfo else mod.last_checked.replace(tzinfo=timezone.utc)
    return checked >= stale_before


async def _fetch_all(mod_ids: list[str]) -> dict[str, ScrapedMod | str]:
    """Fetch the given mods side by side, within the server-wide limit."""
    scraper = WorkshopScraper(get_settings().workshop_base_url)

    async def fetch(mod_id: str) -> ScrapedMod | str:
        # Polled, because each request runs its own event loop in its own thread.
        while not _workshop_slots.acquire(blocking=False):
            await asyncio.sleep(0.05)
        try:
            scraped = await scraper.fetch_mod(mod_id)
        except httpx.HTTPStatusError as exc:
            return "not_found" if exc.response.status_code == 404 else "unavailable"
        except httpx.HTTPError:
            return "unavailable"
        finally:
            _workshop_slots.release()
        return scraped if scraped.name else "not_found"

    return dict(zip(mod_ids, await asyncio.gather(*(fetch(mod_id) for mod_id in mod_ids))))
