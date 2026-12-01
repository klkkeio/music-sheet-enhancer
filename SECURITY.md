# Security Policy

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 1.0.x   | :white_check_mark: |

## Security Model & Protections

`music-sheet-enhancer` follows secure coding and input validation best practices:

1. **Defensive Input Sanitization & XSS Prevention**:
   - All user-supplied fields (titles, exercise categories, note letters, fingerings, margin labels, tutorial text, and student names) are sanitized with HTML entity escaping before injection into SVG/HTML templates.
   - Embedded JSON payloads inside `<script>` tags escape `<` as `\u003c` to prevent premature `</script>` breakout.
   - Note keys are validated against strict scientific pitch notation grammar (`^[a-gA-G][b#]?\/[0-8]$`).
   - Clefs are restricted to a whitelist (`treble`, `bass`).

2. **Safe File System & Process Execution**:
   - CLI file path inputs (`--data`, `--out`, `--scan`, `--layout`, `--ledger`, `--locale-file`) are resolved using Node's standard `path.resolve` without shell interpolation.
   - Subprocesses (`pdftoppm`, `wsl.exe --exec`, headless Edge/Chrome for PDF export and DOM/SVG layout linting) use `spawnSync` with explicit argument arrays (`argv`), isolated temporary browser profiles, and bounded timeouts — zero shell command concatenation or `eval`.

3. **Zero Leaked Secrets & Minimal Dependencies**:
   - Production runtime relies exclusively on `vexflow` (plus `sharp` as a dev/verification dependency) with automated secret-pattern tests (`tests/security.test.js`).
   - Continuous linting, multi-OS testing, and security vulnerability monitoring via `npm run audit` (`npm audit --audit-level=high`) in CI.

## Reporting a Vulnerability

If you discover a potential security vulnerability in this repository, please report it responsibly:

- Please open a private GitHub Security Advisory at: https://github.com/klkkeio/music-sheet-enhancer/security/advisories/new
- Alternatively, contact the maintainer via GitHub issues for security contact details.
- Please do not report security vulnerabilities through public GitHub issues.

Reports are reviewed promptly and addressed in the next patch release.
