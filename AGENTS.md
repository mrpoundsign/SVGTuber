# SVGTuber Agent Guidelines

## 1. Core Architecture Principles

1. **Browser Renders the SVG**:
   - The Go backend does **not** rasterize SVGs on the CPU. The client overlay running in OBS CEF renders the vector DOM directly with GPU acceleration.
   - Go is the communication and computation coordinator (hot reload, tracking filtering, calibration, rig parsing).
2. **Pure Go / Zero-CGO**:
   - The Go server must compile cleanly with `CGO_ENABLED=0` across Windows, Linux, and macOS.
   - Do not introduce native C/C++ computer vision or image libraries into the Go backend.
3. **Tracking in Browser / MediaPipe**:
   - Real-time webcam tracking runs in the Studio web page via WebAssembly / WebGL, streaming normalized landmark frames to Go over WebSockets.
4. **IAMS Rig Directive Convention**:
   - Rigging syntax on Inkscape elements follows the `Directive {k: v; ...}` syntax in `inkscape:label`.

---

## 2. Planning Workflow (`planning/`)

- `planning/` is a separate, local-only Git repository (git-ignored by the main SVGTuber repo).
- Never push `planning/` or configure an external remote for it unless explicitly requested by the user.
- Commit to `planning/` after meaningful PRD, architectural, or task updates.

---

## 3. Verification, Testing & Building (WSL Only)

- **Always build and run checks from WSL, never natively on Windows**: Native Windows builds/commands open a terminal window (or lack the MinGW `-H windowsgui` cross-compile environment in `build.sh`). Always invoke builds, tests, and linters inside WSL (e.g., `wsl bash -lc "./build.sh windows"` or `wsl bash -lc "..."`).
- Always run `go fix ./...` (or verify with `go fix -diff ./...`), `golangci-lint-v2 run ./...`, `go vet ./...`, and `go test ./...` inside WSL before finalizing changes or creating commits.
- **Pre-commit hook**: Ensure pre-commit checks pass (`.githooks/pre-commit` and `.git/hooks/pre-commit`).
- **Keep PR/Push CI Fast (`ci.yml` vs. `release.yml`)**: Never add MinGW cross-compilation or full Windows/Linux installer packaging to PR/push CI (`.github/workflows/ci.yml`). Keep PR CI focused on fast lint, typecheck, vet, unit tests, and lightweight compile checks (`go build ./...`), and reserve cross-platform CGo binary and installer packaging strictly for `.github/workflows/release.yml` (on `v*` tags / `workflow_dispatch`).
- **Never modify user config files**: Never modify or overwrite the user's configuration files (`config.json`, `svgtuber.json`, etc.).

---

## 4. Unified Installer & Self-Updater (`@skill:goreleaser-installer-updater`)

- Uses `github.com/mrpoundsign/appinstaller` (`../appinstaller`), GoReleaser v2 OSS (`.goreleaser.yaml`), and the global Antigravity skill `@skill:goreleaser-installer-updater`.
- Keep `cmd/svgtuber` 100% `CGO_ENABLED=0` by importing only `appinstaller/pkg/updater` (`GET /api/update/check` and `POST /api/update/apply` for the Studio Web UI).
- `cmd/installer` builds a standalone Fyne GUI setup wizard (`SVGTuber-Setup.exe`) with `CGO_ENABLED=1` and registers `svgtuber` in the user `PATH` (`RegisterInPath: true`).
