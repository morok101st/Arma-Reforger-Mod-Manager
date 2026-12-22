from unittest.mock import AsyncMock, patch

import httpx
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import main as app_main
from app.models import Group, GroupMembership, ModSet, ModSetGroupPermission, User
from tests.support import ApiTestCase, test_settings


class OidcGroupTestCase(ApiTestCase):
    def test_callback_syncs_only_mapped_groups_and_preserves_manual_access(self):
        issuer = "https://issuer.example"
        settings = test_settings(
            oidc_enabled=True, oidc_issuer_url=issuer, oidc_client_id="armm",
            oidc_client_secret="test-credential", effective_oidc_redirect_uri="http://testserver/auth/oidc/callback",
            oidc_group_mapping={"external-read": "Readers", "external-write": "Writers"},
        )
        with self.SessionLocal() as db:
            admin = db.scalar(select(User).where(User.username == "admin"))
            readers, writers = Group(name="Readers"), Group(name="Writers")
            modset = ModSet(name="Protected", owner_user_id=admin.id)
            db.add_all([readers, writers, modset])
            db.flush()
            reader_id, writer_id, modset_id = readers.id, writers.id, modset.id
            db.add_all([
                ModSetGroupPermission(group_id=reader_id, modset_id=modset_id, permission="read"),
                ModSetGroupPermission(group_id=writer_id, modset_id=modset_id, permission="write"),
            ])
            db.commit()

        claims = {"iss": issuer, "sub": "subject-1", "preferred_username": "oidc-member"}
        token_client = AsyncMock()
        token_client.__aenter__.return_value = token_client
        token_client.post.return_value = httpx.Response(200, json={"id_token": "fixture"})
        state = {"state": "state", "nonce": "nonce", "code_verifier": "verifier"}
        callback = "/auth/oidc/callback?code=abc&state=state"
        with (
            patch("app.oidc.get_settings", return_value=settings),
            patch("app.modset_permissions.get_settings", return_value=settings),
            patch("app.oidc._discover_provider", new=AsyncMock(return_value={"token_endpoint": issuer + "/token"})),
            patch("app.oidc._read_state_cookie", return_value=state),
            patch("app.oidc.httpx.AsyncClient", return_value=token_client),
            patch("app.oidc._validate_id_token", new=AsyncMock(return_value=claims)),
            TestClient(app_main.app) as client,
        ):
            rejected = client.get(callback, follow_redirects=False)
            self.assertEqual(rejected.status_code, 303)
            self.assertTrue(rejected.headers["location"].endswith("/?login_error=oidc"))
            with self.SessionLocal() as db:
                self.assertIsNone(db.scalar(select(User).where(User.username == "oidc-member")))

            claims["groups"] = ["external-read", "Writers"]
            self.assertEqual(client.get(callback, follow_redirects=False).status_code, 303)
            protected = next(row for row in client.get("/modsets").json() if row["id"] == modset_id)
            self.assertFalse(protected["can_edit"])

            claims["groups"] = ["external-write"]
            self.assertEqual(client.get(callback, follow_redirects=False).status_code, 303)
            protected = next(row for row in client.get("/modsets").json() if row["id"] == modset_id)
            self.assertTrue(protected["can_edit"])

            claims["groups"] = []
            self.assertEqual(client.get(callback, follow_redirects=False).status_code, 303)
            self.assertFalse(any(row["id"] == modset_id for row in client.get("/modsets").json()))

            claims["groups"] = ["external-write"]
            self.assertEqual(client.get(callback, follow_redirects=False).status_code, 303)
            user_id = client.get("/auth/me").json()["id"]
            with self.SessionLocal() as db:
                db.add(GroupMembership(group_id=writer_id, user_id=user_id))
                db.commit()

            claims["groups"] = []
            self.assertEqual(client.get(callback, follow_redirects=False).status_code, 303)
            protected = next(row for row in client.get("/modsets").json() if row["id"] == modset_id)
            self.assertTrue(protected["can_edit"])
            client.post("/auth/login", json={"username": "admin", "password": "very-secure-admin-pass"})
            group = next(row for row in client.get("/admin/groups").json() if row["id"] == writer_id)
            self.assertEqual(group["user_ids"], [user_id])
            self.assertEqual(group["oidc_user_ids"], [])
