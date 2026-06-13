.PHONY: test test-rust test-frontend lint fmt build build-frontend \
        bindings dev clean check

# ── test ─────────────────────────────────────────────────────────────────────

test: test-rust test-frontend

test-rust:
	cargo test -p chronos-core -p chronos-index -p chronos-app --lib

test-frontend:
	npm run test

# ── lint + format ─────────────────────────────────────────────────────────────

lint:
	cargo clippy -p chronos-core -p chronos-index -p chronos-app --all-targets -- -D warnings

fmt:
	cargo fmt -p chronos-core -p chronos-index -p chronos-app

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

# ── clean ─────────────────────────────────────────────────────────────────────

clean:
	cargo clean
	rm -rf dist node_modules
