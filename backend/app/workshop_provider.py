from __future__ import annotations

from typing import Protocol

from app.config import Settings, get_settings
from app.reforger_metadata import ReforgerMetadataServiceClient
from app.scraper import ScrapedMod, ScrapedModVersion, WorkshopScraper


class WorkshopMetadataProvider(Protocol):
    async def fetch_mod(self, mod_id: str) -> ScrapedMod:
        pass


class HybridWorkshopMetadataProvider:
    def __init__(self, scraper: WorkshopScraper, reforger: ReforgerMetadataServiceClient) -> None:
        self.scraper = scraper
        self.reforger = reforger

    async def fetch_mod(self, mod_id: str) -> ScrapedMod:
        mods = await self.fetch_mods([mod_id])
        return mods[mod_id.strip().upper()]

    async def fetch_mods(self, mod_ids: list[str]) -> dict[str, ScrapedMod]:
        normalized_ids = [mod_id.strip().upper() for mod_id in mod_ids if mod_id.strip()]
        scraped_mods = {mod_id: await self.scraper.fetch_mod(mod_id) for mod_id in normalized_ids}
        await self.confirm_latest_versions(scraped_mods)
        return scraped_mods

    async def confirm_latest_versions(self, scraped_mods: dict[str, ScrapedMod]) -> set[str]:
        reforger_mods = await self.reforger.fetch_mods(list(scraped_mods))
        changed = set()
        for mod_id, scraped in scraped_mods.items():
            result = reforger_mods.get(mod_id)
            if result and result.latest_version:
                if result.latest_version != scraped.latest_version:
                    changed.add(mod_id)
                _apply_reliable_latest_version(scraped, result.latest_version)
        return changed


def _apply_reliable_latest_version(scraped: ScrapedMod, latest_version: str) -> None:
    scraped.latest_version = latest_version
    if any(version.version == latest_version for version in scraped.versions):
        return
    scraped.versions.insert(0, ScrapedModVersion(version=latest_version))


def get_workshop_metadata_provider(settings: Settings | None = None) -> WorkshopMetadataProvider:
    settings = settings or get_settings()
    provider = settings.workshop_metadata_provider.casefold()
    if provider == "reforger":
        return HybridWorkshopMetadataProvider(
            WorkshopScraper(settings.workshop_base_url),
            ReforgerMetadataServiceClient(
                settings.reforger_metadata_url,
                workshop_base_url=settings.workshop_base_url,
                timeout_seconds=settings.reforger_metadata_timeout_seconds,
            ),
        )
    if provider == "scraper":
        return WorkshopScraper(settings.workshop_base_url)
    raise ValueError(f"Unsupported WORKSHOP_METADATA_PROVIDER: {settings.workshop_metadata_provider}")
