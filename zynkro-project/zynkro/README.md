# ZYNKRO DIGITAL — BUILD • AUTOMATE • GROW

NFC + QR business identity platform: public website, business directory, mobile business profiles
(with Wi-Fi QR and Sudoku), customer accounts, admin dashboard, card design studio and analytics.

## 1. Install Node.js
Install **Node.js 22.13 or newer** (LTS) from https://nodejs.org. Check with `node -v`.

## 2–4. Quick start on Windows
Unzip, open the folder in VS Code, then double-click `start-windows.bat` (or run it in Command Prompt).
It installs dependencies, creates `.env`, migrates the database, asks you to create the Chief Admin on first run, and starts the server.

Manual steps (any OS):
```
npm install
copy .env.example .env        (macOS/Linux: cp .env.example .env)
npm run migrate
npm run create-admin
npm start
```
Website: http://localhost:3000 · Admin: http://localhost:3000/admin/login (not linked publicly) · Health: /health

The database starts empty. Nothing is seeded: add your own businesses, cards and CEO details in the admin panel.

## 5. Database
* **SQLite** (default): file at `SQLITE_PATH` (`./data/zynkro.db`), using Node's built-in driver.
* **PostgreSQL**: set `DATABASE_URL=postgres://user:password@host:5432/dbname`, and `PGSSL=require` for managed services that need TLS.
Switching does not copy data between the two.

## 6. Migrations
`npm run migrate` (also run automatically at startup). Add new files as `src/db/migrations/002_*.sql`; never edit an applied one.
Keep the SQL portable between SQLite and PostgreSQL.

## 7. Initial Chief Admin
`npm run create-admin` prompts for email, name and password (10+ characters, letters and numbers).
Non-interactive: set `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` for that one command. Only one Chief Admin can exist.

## 8. Resetting admin credentials
* On the server: `npm run reset-admin` (also reactivates the account and signs it out everywhere).
* By email: `/admin/forgot` (needs SMTP).
* By the Chief Admin: Admin Management → Reset password (email or one-time link).

## 9. Email
Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` (`true` for 465, `false` for 587/STARTTLS), `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.
Test with Settings → "Send test email to me". Without SMTP the app says no email was sent; admins can generate one-time links instead.
"Sent" means your mail server accepted the message, not that it reached the inbox.

## 10. OAuth providers (optional)
Callback URL: `BASE_URL/auth/oauth/<google|microsoft|apple>/callback`. A button appears only when its variables are set.

| Provider | Where to register | Variables |
|---|---|---|
| Google | Google Cloud Console → Credentials → OAuth client (Web) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| Microsoft | Entra admin centre → App registrations | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT` |
| Apple | Apple Developer → Services ID + Sign in with Apple key (HTTPS domain required) | `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` |

Microsoft sign-in creates new accounts but never auto-links to an existing password account, because its email claim is not guaranteed to be verified.

## 11. Production storage
* `STORAGE_DRIVER=disk`: point `STORAGE_DIR` at a **persistent** disk or volume.
* `STORAGE_DRIVER=database`: files are kept in the database (useful on hosts with temporary filesystems; the database grows with your media).
Cloud object storage (S3 and similar) is not implemented; `src/lib/storage.js` is the place to add it.

## 12. Deployment
1. A server or platform with Node 22.13+, PostgreSQL (recommended) and persistent storage.
2. Set `NODE_ENV=production`, a long random `APP_SECRET`, `BASE_URL=https://zynkrodigital.in`, `DATABASE_URL`, and `TRUST_PROXY=1` if behind one reverse proxy.
3. `npm install --omit=dev`, `npm run migrate`, `npm run create-admin`, then run `npm start` under a service manager (systemd, PM2, NSSM on Windows).
4. Terminate HTTPS at a reverse proxy (Nginx, Caddy, IIS) or your platform; allow request bodies up to your video limit.
5. Run **one instance**: rate limits and the IP block cache are held in memory.

**Before printing or writing any card**, set `BASE_URL` to the final domain. QR codes and NFC tags must carry it.
**Set `APP_SECRET` before entering Wi-Fi passwords.** In development one is generated in `data/.dev-secret`; if the secret changes, saved Wi-Fi passwords must be re-entered.

## 13. Backups
`npm run backup` writes to `backups/<time>/`: the database (SQLite copy, or `pg_dump`, which must be installed) and disk uploads.
Store `APP_SECRET` separately and securely. Restore by replacing the SQLite file (server stopped) or with `pg_restore`, then copy `uploads` back.

## Using the platform
1. Admin → Businesses → New business → add a logo and components → **Publish**. Profile: `/b/<name>`.
2. Admin → NFC Cards → Create cards → Assign.
3. Write the card's **NFC URL** (`/n/ZYN-0001`, shown on the card's detail panel) to the tag with any NFC-writing phone app. Locking the tag is optional and permanent.
4. Design Studio → choose the preview card → Export or Print. Print at 100% scale and test-scan a proof.

## Tests
`npm test` uses in-memory SQLite. To run against PostgreSQL set `TEST_DATABASE_URL` — **its public schema is erased**, so use a throwaway database.
Results from the build are in `TEST_RESULTS.md`.

## Layout
`src/routes` HTTP · `src/services` business logic · `src/db` access and migrations · `src/lib` security, storage, mail ·
`src/views` page templates · `public/css`, `public/js` front end (`js/shared` is used by server and browser) · `tests`.

## Known limitations
* A web page cannot join a phone to Wi-Fi or prove a physical NFC tap. Analytics count successful page requests after basic bot and duplicate filtering.
* The same person counts again as a "unique visitor" in a new month or after changing network or browser.
* Anyone who can open a profile with Wi-Fi enabled can reveal that password. Use a guest network.
* Uploaded media is served by an unguessable link and is not access-checked, even for unpublished businesses.
* No two-factor authentication. No CSV export. No deletion of businesses or cards (deactivate or suspend instead).
* Images are not resized on upload, so upload reasonably sized files.
* Card export uses fonts installed on the computer doing the export. No bleed or crop marks, and no CMYK.
* Social icons come from the `react-icons` library; see `public/brand-icons.README.txt` to use official brand files.
