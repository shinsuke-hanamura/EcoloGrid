"""Web 版 GUI の配信(/app/。issue 10)。ビルドがあれば配り、なければ API だけのサーバ。"""
from fastapi.testclient import TestClient

from ecologrid.api.main import create_app
from ecologrid.api.settings import Settings


def _app(**kw):
    return TestClient(create_app(Settings(regions_x=2, regions_y=2, autotick=False, **kw)))


def test_web_build_is_served_under_app(tmp_path):
    (tmp_path / "index.html").write_text("<!doctype html><title>EcoloGrid</title>", encoding="utf-8")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "main.js").write_text("console.log(1)", encoding="utf-8")
    with _app(web_dir=str(tmp_path)) as c:
        r = c.get("/app/")
        assert r.status_code == 200 and "EcoloGrid" in r.text and r.headers["content-type"].startswith("text/html")
        assert c.get("/app/assets/main.js").status_code == 200
        r = c.get("/app", follow_redirects=False)
        assert r.status_code in (307, 308) and r.headers["location"].endswith("/app/")
        assert c.get("/app/nope.js").status_code == 404
        assert c.get("/api/v1/healthz").status_code == 200              # API はそのまま


def test_no_web_build_means_api_only(tmp_path):
    with _app() as c:
        assert c.get("/app/").status_code == 404
    with _app(web_dir=str(tmp_path / "missing")) as c:
        assert c.get("/app/").status_code == 404 and c.get("/api/v1/healthz").status_code == 200
