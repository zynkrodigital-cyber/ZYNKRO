# Test results (24 December 2026, Linux, Node 22.24)

## Automated suite (`npm test`)
| Database | Result |
|---|---|
| SQLite (node:sqlite) | 33 passed, 0 failed |
| PostgreSQL 16 | 33 passed, 0 failed |

The PostgreSQL run used a small stand-in for the `pg` driver (package installs were unavailable), so the SQL and adapter logic ran on a real server but the real `pg` library did not. Run once with `TEST_DATABASE_URL` after `npm install`.

Covers: registration/login/logout, password reset, OIDC and SMTP against local stand-in servers, permissions, Chief Admin protection,
businesses, component visibility, Wi-Fi, cards, NFC/QR routing and analytics, sales and revenue, customers, impersonation, enquiries,
page visibility, uploads, templates, logs, IP blocks, rate limiting, Sudoku generation/grading/game/timer, Code 128 and QR basics.

## One-off browser and scan checks (headless Chromium)
* Public pages and a profile at 360, 768 and 1366 px: no horizontal overflow. Admin screens at 390 px: no overflow on those checked.
* Every admin module opened without script errors.
* Sudoku: counter, undo, notes, fixed cells, hint, pause, countdown expiry.
* Design Studio: add, undo/redo, duplicate, delete, drag, resize, save, PNG and SVG export.
* All 8 QR decorations decoded from 600 dpi exports with OpenCV. Dense QR versions decoded too.
* Print PDFs: 2 cards × 2 sides = 4 pages at card size; 12 cards on A4 = 4 pages; no blank pages.
* Code 128 bar widths match ReportLab's encoder for the site URL.

## Not tested
Windows itself (including `start-windows.bat`), real iPhone/Android devices, Safari and Firefox, physical NFC tags, physical printing,
barcode reading with a scanner, real Google/Microsoft/Apple and SMTP accounts, a real reverse proxy, load testing and an independent security audit.
