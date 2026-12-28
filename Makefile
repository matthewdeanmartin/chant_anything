.DEFAULT_GOAL := help
MAKEFLAGS += --no-print-directory
export PYTHONUTF8 := 1

UV_RUN := uv run
KACLM := $(UV_RUN) kaclm
ACTIONLINT := github.com/rhysd/actionlint/cmd/actionlint@v1.7.12
ZIZMOR := zizmor==1.33.1

.PHONY: help
help:
	@echo "make install              Install both toolchains from their lockfiles"
	@echo "make check                Everything CI runs: check-python, check-js, parity"
	@echo "make check-python         Format check, lint, types, security, tests, changelog"
	@echo "make check-js             Format check, types, tests, site build, browser tests (needs Chrome)"
	@echo "make format               Format both languages and refresh __about__.py"
	@echo "make conformance          Rewrite the results both test suites expect"
	@echo "make parity               Compare both languages on every dictionary word"
	@echo "make dictionary           Rebuild the syllable counts from the pinned CMU data"
	@echo "make share-cards          Redraw the link previews after changing a preset"
	@echo "make site                 Build the website into _site"
	@echo "make serve                Build it and serve it on http://localhost:8000"
	@echo "make build                Build the Python and npm packages"
	@echo "make audit                Check dependencies for known flaws"
	@echo "make lint-actions         actionlint and zizmor (needs go)"
	@echo "make actions-lock         Pin new or changed actions (needs gh actions-lock)"
	@echo "make actions-lock-verify  Check the pins"

.PHONY: install
install:
	uv sync --locked --all-extras
	cd js && npm ci

.PHONY: check check-python check-js
check: check-python check-js parity

check-python:
	$(UV_RUN) ruff format --check .
	$(UV_RUN) ruff check .
	$(UV_RUN) mypy
	$(UV_RUN) bandit -q -r chant_anything -s B311
	$(UV_RUN) pytest --cov=chant_anything --cov-fail-under=90
	$(KACLM) validate

check-js:
	cd js && npm run fmt:check
	cd js && npm run typecheck
	cd js && npm test
	cd js && npm run test:site

.PHONY: format
format:
	$(UV_RUN) metametameta pep621
	$(UV_RUN) ruff check --fix .
	$(UV_RUN) ruff format .
	cd js && npm run fmt

.PHONY: conformance parity dictionary
conformance:
	$(UV_RUN) python -m tools.conformance write

parity:
	cd js && npm run data
	$(UV_RUN) python -m tools.conformance parity

dictionary:
	$(UV_RUN) python tools/build_dictionary.py

.PHONY: share-cards
share-cards:
	$(UV_RUN) python -m tools.share_cards

.PHONY: site serve
site:
	cd js && npm run site

serve: site
	$(UV_RUN) python -m http.server 8000 --bind 127.0.0.1 --directory _site

.PHONY: build
build:
	uv build --no-sources --clear
	$(UV_RUN) twine check --strict dist/*
	# .npmrc turns off lifecycle scripts, prepack included, so build first.
	cd js && npm run build && npm pack --dry-run

.PHONY: audit
audit:
	# No fixed Pillow yet. The flaw is in ImageMath; fpdf2 brings Pillow in for images, which we never draw.
	$(UV_RUN) pip-audit --skip-editable --ignore-vuln CVE-2026-137940
	cd js && npm audit

.PHONY: lint-actions actions-lock actions-lock-verify
lint-actions:
	go run $(ACTIONLINT) $(wildcard .github/workflows/*.yml)
	uvx $(ZIZMOR) --offline --min-confidence medium .github/workflows

actions-lock:
	gh actions-lock --no-interactive

actions-lock-verify:
	gh actions-lock --verify
