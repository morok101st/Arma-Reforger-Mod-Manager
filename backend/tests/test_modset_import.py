import asyncio
import threading
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from app import main as app_main
from app.models import Mod, ModSet, UserMod
from app.modset_import import _fetch_all
from app.scraper import ScrapedMod, ScrapedModVersion, WorkshopScraper
from tests.support import ApiTestCase

DEPENDENCY = "DDDDDDDDDDDDDDDD"
CATALOG = {
    "AAAAAAAAAAAAAAAA": ScrapedMod(id="AAAAAAAAAAAAAAAA", name="Alpha", latest_version="2.0.0",
                                   dependencies=[{"name": "Framework", "url": f"https://example.invalid/workshop/{DEPENDENCY}-Framework"}]),
    "BBBBBBBBBBBBBBBB": ScrapedMod(id="BBBBBBBBBBBBBBBB", name="Bravo", latest_version="1.0.0",
                                   versions=[ScrapedModVersion(version="1.0.0"), ScrapedModVersion(version="0.9.0")]),
    "CCCCCCCCCCCCCCCC": ScrapedMod(id="CCCCCCCCCCCCCCCC", name="Charlie", latest_version="3.0.0"),
    DEPENDENCY: ScrapedMod(id=DEPENDENCY, name="Framework", latest_version="1.5.0"),
}


class ModsetImportTestCase(ApiTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.fetched: list[str] = []
        self.running = self.peak = 0

        async def fetch(_scraper, mod_id):
            self.fetched.append(mod_id)
            self.running += 1
            self.peak = max(self.peak, self.running)
            await asyncio.sleep(0.01)
            self.running -= 1
            if mod_id in CATALOG:
                return CATALOG[mod_id]
            request = httpx.Request("GET", "https://example.invalid")
            status = 503 if mod_id == "EEEEEEEEEEEEEEEE" else 404
            raise httpx.HTTPStatusError("failed", request=request, response=httpx.Response(status, request=request))

        patcher = patch.object(WorkshopScraper, "fetch_mod", fetch)
        patcher.start()
        self.addCleanup(patcher.stop)

    def validate(self, client, ids):
        response = client.post("/modsets/import/validate", json={"mod_ids": ids})
        self.assertEqual(response.status_code, 200, response.text)
        return {entry["modId"]: entry for entry in response.json()}

    def test_validation_fetches_side_by_side_reports_problems_and_reuses_the_cache(self) -> None:
        with TestClient(app_main.app) as client:
            self.login_admin(client)
            ids = ["aaaaaaaaaaaaaaaa", "BBBBBBBBBBBBBBBB", "FFFFFFFFFFFFFFFF", "EEEEEEEEEEEEEEEE"]
            result = self.validate(client, ids)
            self.assertEqual({key: value["status"] for key, value in result.items()}, {
                "AAAAAAAAAAAAAAAA": "ok", "BBBBBBBBBBBBBBBB": "ok",
                "FFFFFFFFFFFFFFFF": "not_found", "EEEEEEEEEEEEEEEE": "unavailable",
            })
            self.assertEqual(result["AAAAAAAAAAAAAAAA"]["dependencies"], [DEPENDENCY])
            self.assertEqual(result["AAAAAAAAAAAAAAAA"]["source"], "workshop")
            self.assertEqual(self.peak, 4)

            self.assertEqual(sorted(result["BBBBBBBBBBBBBBBB"]["versions"]), ["0.9.0", "1.0.0"])

            self.fetched.clear()
            cached = self.validate(client, ["AAAAAAAAAAAAAAAA", "BBBBBBBBBBBBBBBB"])
            self.assertEqual(self.fetched, [])
            # Cached is not the same as used: no modset holds these mods yet.
            self.assertEqual({entry["source"] for entry in cached.values()}, {"workshop"})

    def test_parallel_requests_share_one_workshop_limit(self) -> None:
        ids = [f"{index:016X}" for index in range(8)]
        with patch("app.modset_import._workshop_slots", threading.BoundedSemaphore(3)):
            workers = [threading.Thread(target=lambda: asyncio.run(_fetch_all(ids))) for _ in range(3)]
            for worker in workers:
                worker.start()
            for worker in workers:
                worker.join()
        self.assertEqual(len(self.fetched), 24)
        self.assertLessEqual(self.peak, 3)

    def test_rejects_ids_that_could_leave_the_workshop_path_and_large_batches(self) -> None:
        with TestClient(app_main.app) as client:
            self.login_admin(client)
            for ids in (["../admin"], ["AAAAAAAAAAAAAAAA"] * 9, []):
                self.assertEqual(client.post("/modsets/import/validate", json={"mod_ids": ids}).status_code, 422)
            self.assertEqual(self.fetched, [])

    def test_export_of_an_import_matches_the_input_without_any_request(self) -> None:
        source = [
            {"modId": "CCCCCCCCCCCCCCCC", "name": "Charlie", "version": "2.9.0"},
            {"modId": "AAAAAAAAAAAAAAAA", "name": "Alpha", "version": "2.0.0"},
            {"modId": "BBBBBBBBBBBBBBBB", "name": "Bravo", "version": "1.0.0"},
        ]
        with TestClient(app_main.app) as client:
            self.login_admin(client)
            self.validate(client, [entry["modId"] for entry in source] + [DEPENDENCY])
            self.fetched.clear()
            created = client.post("/modsets/import", json={"name": " Imported ", "mods": source})
            self.assertEqual(created.status_code, 201, created.text)
            self.assertEqual(created.json()["name"], "Imported")
            modset_id = created.json()["id"]
            self.assertEqual(client.get(f"/modsets/{modset_id}/export").json(), source)
            self.assertEqual(self.fetched, [])
            mods = {mod["id"]: mod for mod in client.get(f"/mods?modset_id={modset_id}").json()}
            # The dependency is tracked, but gets no version the file did not name.
            self.assertIsNone(mods[DEPENDENCY]["current_version"])
            self.assertTrue(mods[DEPENDENCY]["is_dependency"])

    def test_source_is_the_database_only_for_mods_a_modset_uses(self) -> None:
        with TestClient(app_main.app) as client:
            self.login_admin(client)
            ids = ["BBBBBBBBBBBBBBBB", "CCCCCCCCCCCCCCCC"]
            self.validate(client, ids)
            client.post("/modsets/import", json={"name": "First", "mods": [{"modId": ids[0]}]})
            result = self.validate(client, ids)
            self.assertEqual([result[mod_id]["source"] for mod_id in ids], ["database", "workshop"])

    def test_missing_versions_stay_uninstalled(self) -> None:
        with TestClient(app_main.app) as client:
            self.login_admin(client)
            self.validate(client, ["BBBBBBBBBBBBBBBB", "CCCCCCCCCCCCCCCC"])
            created = client.post("/modsets/import", json={"name": "Bare", "mods": [
                {"modId": "BBBBBBBBBBBBBBBB"}, {"modId": "CCCCCCCCCCCCCCCC", "version": "  "},
            ]})
            mods = client.get(f"/mods?modset_id={created.json()['id']}").json()
            self.assertEqual([mod["current_version"] for mod in mods], [None, None])
            self.assertEqual({mod["status"] for mod in mods}, {"NOT_INSTALLED"})

    def test_mods_without_a_version_bring_no_dependencies(self) -> None:
        with TestClient(app_main.app) as client:
            self.login_admin(client)
            self.validate(client, ["AAAAAAAAAAAAAAAA", DEPENDENCY])
            created = client.post("/modsets/import", json={"name": "Bare", "mods": [{"modId": "AAAAAAAAAAAAAAAA"}]})
            mods = client.get(f"/mods?modset_id={created.json()['id']}").json()
            self.assertEqual([mod["id"] for mod in mods], ["AAAAAAAAAAAAAAAA"])

    def test_a_refused_import_leaves_nothing_behind(self) -> None:
        entry = {"modId": "BBBBBBBBBBBBBBBB", "version": "1.0.0"}
        with TestClient(app_main.app) as client:
            self.login_admin(client)
            self.validate(client, [entry["modId"]])
            self.assertEqual(client.post("/modsets", json={"name": "Taken"}).status_code, 201)
            with self.SessionLocal() as db:
                before = (db.query(ModSet).count(), db.query(UserMod).count(), db.query(Mod).count())
            for payload, status in (
                ({"name": "taken", "mods": [entry]}, 409),
                ({"name": "New", "mods": [entry, {"modId": "CCCCCCCCCCCCCCCC"}]}, 409),
                ({"name": "New", "mods": [entry, {"modId": "bbbbbbbbbbbbbbbb"}]}, 422),
                ({"name": "  ", "mods": [entry]}, 422),
                ({"name": "New", "mods": [{**entry, "version": "1.0.0\n[x](y)"}]}, 422),
                ({"name": "New", "mods": [{**entry, "version": "1.0"}]}, 422),
                ({"name": "New", "mods": []}, 422),
            ):
                self.assertEqual(client.post("/modsets/import", json=payload).status_code, status, payload)
            with self.SessionLocal() as db:
                self.assertEqual((db.query(ModSet).count(), db.query(UserMod).count(), db.query(Mod).count()), before)

    def test_name_availability_ignores_case_and_spaces(self) -> None:
        with TestClient(app_main.app) as client:
            self.login_admin(client)
            self.assertEqual(client.post("/modsets", json={"name": "Taken"}).status_code, 201)
            for name, available in (("  tAKEN ", False), ("Free", True)):
                response = client.get("/modsets/import/name-available", params={"name": name})
                self.assertEqual(response.json(), {"available": available})

    def test_requires_a_login(self) -> None:
        with TestClient(app_main.app) as client:
            self.assertEqual(client.get("/modsets/import/name-available", params={"name": "x"}).status_code, 401)
            self.assertEqual(client.post("/modsets/import/validate", json={"mod_ids": ["AAAAAAAAAAAAAAAA"]}).status_code, 401)
            self.assertEqual(client.post("/modsets/import", json={"name": "x", "mods": [{"modId": "AAAAAAAAAAAAAAAA"}]}).status_code, 401)
