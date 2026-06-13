.PHONY: test test-rust test-frontend lint fmt build build-frontend \
        bindings dev clean check gen-vault

# ── test ─────────────────────────────────────────────────────────────────────

test: test-rust test-frontend

test-rust:
	cargo test -p chronos-core -p chronos-index -p chronos-app -p chronos-devtools --lib
	cargo test -p chronos-devtools --test index_smoke

test-frontend:
	npm run test

# ── lint + format ─────────────────────────────────────────────────────────────

lint:
	cargo clippy -p chronos-core -p chronos-index -p chronos-app -p chronos-devtools --all-targets -- -D warnings

fmt:
	cargo fmt -p chronos-core -p chronos-index -p chronos-app -p chronos-devtools

# ── type-check (frontend) ─────────────────────────────────────────────────────

check:
	npx tsc --noEmit

# ── build ─────────────────────────────────────────────────────────────────────

build: bindings build-frontend
	cargo build -p chronos-app

build-frontend:
	npm run build

# ── bindings: regenerate src/bindings.ts from Rust types ─────────────────────

bindings:
	cargo test -p chronos-app --bin chronos-app export_bindings

# ── dev: run the Tauri app (requires CHRONOS_VAULT or uses XDG default) ───────

dev:
	CHRONOS_VAULT=$${CHRONOS_VAULT:-$$HOME/.local/share/chronos-vault} \
	  cargo tauri dev

# ── gen-vault: generate 5k synthetic vault for the M1 spike ──────────────────

gen-vault:
	cargo run -p chronos-devtools -- gen --events 5000 --bce --seed 1 --out $${CHRONOS_VAULT:-/tmp/chronos-5k}

# ── clean ─────────────────────────────────────────────────────────────────────

clean:
	cargo clean
	rm -rf dist node_modules
