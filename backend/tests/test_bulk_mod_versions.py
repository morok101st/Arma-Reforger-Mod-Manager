from fastapi.testclient import TestClient

from app import main as app_main
from app.models import AuditLog, Mod, UserMod
from tests.support import ApiTestCase


class BulkModVersionsTest(ApiTestCase):
    def test_selection_is_atomic_and_respects_modset_access_and_inheritance(self):
        self._create_user("reader", "reader-test-password")
        with TestClient(app_main.app) as client:
            self.login_admin(client)
            parent_id = client.post("/modsets", json={"name": "Parent"}).json()["id"]
            child_id = client.post("/modsets", json={"name": "Child", "parent_modset_id": parent_id}).json()["id"]
            selection = [
                {"id": mod_id, "current_version": "1.0", "latest_version": "2.0"}
                for mod_id in ("LOCAL1", "LOCAL2")
            ]
            with self.SessionLocal() as db:
                for mod_id, modset_id, current in (
                    ("LOCAL1", child_id, "1.0"), ("LOCAL2", child_id, "1.0"),
                    ("PARENT1", parent_id, "1.0"), ("UNINSTALLED", child_id, None),
                ):
                    db.add(Mod(id=mod_id, latest_version="2.0"))
                    db.add(UserMod(modset_id=modset_id, mod_id=mod_id, current_version=current))
                db.commit()
            endpoint = f"/modsets/{child_id}/version-updates"
            for invalid in (
                {**selection[1], "latest_version": "1.5"},
                {**selection[1], "current_version": "0.5"},
                {**selection[1], "id": "PARENT1"},
                {**selection[1], "id": "UNINSTALLED"},
            ):
                response = client.post(endpoint, json=[selection[0], invalid])
                self.assertEqual(response.status_code, 409, response.text)

            with TestClient(app_main.app) as reader:
                response = reader.post("/auth/login", json={"username": "reader", "password": "reader-test-password"})
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(reader.post(endpoint, json=selection).status_code, 404)

            with self.SessionLocal() as db:
                self.assertEqual(db.query(UserMod).filter_by(mod_id="LOCAL1").one().current_version, "1.0")
                self.assertEqual(db.query(AuditLog).filter_by(action="mod_updated").count(), 0)
            response = client.post(endpoint, json=selection[:1])
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json(), {"updated": 1})
            with self.SessionLocal() as db:
                versions = {row.mod_id: row.current_version for row in db.query(UserMod)}
                self.assertEqual(versions, {"LOCAL1": "2.0", "LOCAL2": "1.0", "PARENT1": "1.0", "UNINSTALLED": None})
                self.assertEqual(db.query(AuditLog).filter_by(action="mod_updated").one().entity_id, "LOCAL1")
