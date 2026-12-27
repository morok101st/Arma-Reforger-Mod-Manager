from fastapi.testclient import TestClient

from app import main as app_main
from tests.support import ApiTestCase


class AccentColorTestCase(ApiTestCase):
    def test_green_is_the_default_and_a_choice_is_kept(self) -> None:
        with TestClient(app_main.app) as client:
            self.login_admin(client)
            self.assertEqual(client.get("/auth/me").json()["accent_color"], "green")
            response = client.patch("/auth/accent", json={"accent_color": "blue"})
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(client.get("/auth/me").json()["accent_color"], "blue")
            self.assertEqual(response.json()["theme_preference"], "dark")

    def test_rejects_unknown_colors_and_requires_a_login(self) -> None:
        with TestClient(app_main.app) as client:
            self.assertEqual(client.patch("/auth/accent", json={"accent_color": "blue"}).status_code, 401)
            self.login_admin(client)
            self.assertEqual(client.patch("/auth/accent", json={"accent_color": "yellow"}).status_code, 422)
