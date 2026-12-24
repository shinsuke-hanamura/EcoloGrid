DC = docker-compose

.PHONY: build up down test cli cli-check bot shell logs venv play web-dev web-test web-build
build:  ; $(DC) build
up:     ; $(DC) up -d server
down:   ; $(DC) down
logs:   ; $(DC) logs -f server
test:   ; $(DC) run --rm --no-deps dev pytest -q
cli:    ; $(DC) run --rm dev python -m ecologrid_cli play --name $${NAME:-player}
cli-check: ; $(DC) run --rm dev python -m ecologrid_cli --server http://server:8000 check
bot:    ; $(DC) run --rm dev python -m ecologrid_cli bot --name $${NAME:-bot} --seconds $${SECONDS_:-30}
shell:  ; $(DC) run --rm dev bash

# --- Web 版 GUI(web/。Node はコンテナの中だけ) ---
# web-dev: 開発サーバ http://localhost:5173/app/(/api はサーバへ中継)。web-build: 型の検査とビルド(web/dist)。
# 配信用は make build(サーバのイメージに入り、http://localhost:8000/app/ で配る)
web-dev:   ; $(DC) up web
web-test:  ; $(DC) run --rm --no-deps web npm test
web-build: ; $(DC) run --rm --no-deps web npm run build

# --- Docker なしの CLI(T640 上の .venv。サーバは Docker のまま localhost:8000) ---
venv:   ; python3 -m venv --without-pip .venv && mkdir -p /tmp/getpip-dl && curl -fsSL -o /tmp/getpip-dl/get-pip.py https://bootstrap.pypa.io/pip/3.8/get-pip.py && .venv/bin/python -I /tmp/getpip-dl/get-pip.py -q && .venv/bin/pip install -q -r cli/requirements.txt
play:   ; PYTHONPATH=cli .venv/bin/python -m ecologrid_cli play --name $${NAME:-player}
