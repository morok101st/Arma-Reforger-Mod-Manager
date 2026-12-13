import asyncio
from queue import Queue
from unittest.mock import patch

from app.models import Mod, ModSet, UserMod
from app.scraper import ScrapedMod
from app import services
from app.services import refresh_workshop_then_reforger
from app.workshop_provider import HybridWorkshopMetadataProvider
from tests.support import ApiTestCase


class BackgroundMetadataTestCase(ApiTestCase):
    def test_saving_installed_version_enqueues_dependencies_while_initial_refresh_is_pending(self):
        jobs = Queue()
        with (
            patch.object(services, "_metadata_refresh_queue", jobs),
            patch.object(services, "_metadata_refresh_pending", {}),
            patch.object(services, "_metadata_refresh_workers_started", True),
        ):
            services.schedule_mod_metadata_refresh("ROOT", 1)
            services.schedule_mod_metadata_refresh("ROOT", 1, dependencies_first=True)
            services.schedule_mod_metadata_refresh("ROOT", 1, dependencies_first=True)
            self.assertFalse(jobs.get_nowait().dependencies_first)
            self.assertTrue(jobs.get_nowait().dependencies_first)
            self.assertTrue(jobs.empty())

    def test_dependency_crawls_are_visible_before_reforger_returns(self):
        with self.SessionLocal() as db:
            modset = ModSet(name="Test")
            root = Mod(id="ROOT")
            db.add_all([modset, root])
            db.flush()
            modset_id = modset.id
            db.add(UserMod(modset_id=modset_id, mod_id=root.id, current_version="1.0"))
            db.commit()

        fixtures = {
            "ROOT": ScrapedMod(id="ROOT", latest_version="1.0", dependencies=[{"id": "DEP", "name": "Dependency"}]),
            "DEP": ScrapedMod(id="DEP", name="Dependency", latest_version="2.0", dependencies=[{"id": "NESTED", "name": "Nested"}]),
            "NESTED": ScrapedMod(id="NESTED", name="Nested", latest_version="3.0"),
        }
        crawls = []
        test = self

        class Scraper:
            async def fetch_mod(self, mod_id):
                crawls.append(mod_id)
                return fixtures[mod_id]

        class Reforger:
            async def fetch_mods(self, mod_ids):
                test.assertCountEqual(mod_ids, ["ROOT", "DEP", "NESTED"])
                with test.SessionLocal() as reader:
                    test.assertEqual(reader.get(Mod, "DEP").latest_version, "2.0")
                    test.assertEqual(reader.get(Mod, "NESTED").latest_version, "3.0")
                return {"DEP": ScrapedMod(id="DEP", latest_version="2.1")}

        with self.SessionLocal() as db:
            asyncio.run(refresh_workshop_then_reforger(db, "ROOT", modset_id, HybridWorkshopMetadataProvider(Scraper(), Reforger())))
        with self.SessionLocal() as db:
            self.assertEqual(db.get(Mod, "DEP").latest_version, "2.1")
            self.assertEqual(db.get(Mod, "NESTED").latest_version, "3.0")
            self.assertIsNone(db.query(UserMod).filter_by(modset_id=modset_id, mod_id="DEP").one().current_version)
        self.assertCountEqual(crawls, ["ROOT", "DEP", "NESTED"])
