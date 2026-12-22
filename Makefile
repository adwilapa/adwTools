.PHONY: help dev build test check clean

help:
	@echo "ToolsKu - Perintah Pengembangan Lokal"
	@echo "  make dev    - Jalankan aplikasi desktop mode development"
	@echo "  make build  - Build aplikasi produksi (.app / .dmg)"
	@echo "  make test   - Jalankan unit test Rust & typecheck TypeScript"
	@echo "  make check  - Cek kompilasi Rust & TypeScript tanpa build penuh"
	@echo "  make clean  - Bersihkan hasil build (dist & target)"

dev:
	npm run tauri dev

build:
	npm run tauri build

test:
	npx tsc --noEmit
	cargo test --manifest-path src-tauri/Cargo.toml

check:
	npx tsc --noEmit
	cargo check --manifest-path src-tauri/Cargo.toml

clean:
	rm -rf dist
	cargo clean --manifest-path src-tauri/Cargo.toml
