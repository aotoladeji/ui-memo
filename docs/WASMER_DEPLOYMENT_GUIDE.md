# Wasmer Deployment Guide (Novice Step-by-Step)

This guide is written for someone deploying **UI Memo** to Wasmer for the first time.

> Important honesty note: this repository contains a Wasmer *deployment starting point*. It has **not been fully verified on a real Wasmer production deployment** (MySQL TLS/CA setup, persistent volume behavior, migration job behavior, and email delivery). Do a test deployment first. Do **not** use it for confidential memos until you have verified database TLS and access controls.

---

## What you are deploying

- **Frontend**: React app (built into static files).
- **Backend**: Laravel API (PHP).
- **Database**: MySQL (managed by Wasmer, configured in `app.yaml`).
- **File storage**: Wasmer volume (`memo-files`) for uploaded memo files/logos and the DB CA certificate.

The Wasmer package serves both:
- the website (frontend), and
- the API (`/api/...`) 

from the same app URL.

---

## Before you start (things you need)

1. A **Wasmer account**.
2. A computer with these installed:
   - **Node.js + npm** (to build the frontend)
   - **PHP 8.3+** and **Composer** (to install backend PHP dependencies)
   - **Wasmer CLI** (to deploy)
3. A working **SMTP email account** (for password reset emails). You will need its host, port, username, password, and from-address.
4. The correct **MySQL CA certificate** for your Wasmer database (see “Database TLS / CA certificate” below).

> If you do not have these yet, install them first. On Windows, the easiest way is to use official installers for Node.js and PHP/Composer, then install Wasmer CLI from Wasmer docs.

---

## 1) Get the project on your computer

1. Open a terminal (PowerShell).
2. Go to the project folder:

```powershell
cd C:\xampp\htdocs\ui-memo
```

3. Confirm you see `app.yaml` and `wasmer.toml`:

```powershell
dir app.yaml, wasmer.toml
```

---

## 2) Create your Wasmer app settings

Open `app.yaml` and change these values:

- `name:` — a unique app name (example: `ui-memo-test`).
- `owner:` — your Wasmer username or organization name.

Example:

```yaml
name: ui-memo-test
owner: your-wasmer-username
```

Keep `package: .` as is.

> Do **not** rename or remove the `memo-files` volume later unless you have a verified backup. Wasmer volume data can be deleted when removed/renamed.

---

## 3) Build the Wasmer package (on your computer)

This step creates the folder that Will be deployed: `build/wasmer/app`.

From the project root:

```powershell
node scripts/build-wasmer.cjs
```

What this does:
- builds the frontend for same-origin API (`/api/v1`)
- copies the needed Laravel/backend files
- copies the Wasmer PHP router/config
- runs `composer install --no-dev --optimize-autoloader`

If it succeeds, you should see:

```text
Prepared Wasmer package at ...\build\wasmer\app
```

### If the build fails

- Read the error message.
- If it says `build/wasmer` or `build/wasmer-pending` already exists:
  - if `build/wasmer-pending` exists, it was an incomplete build — delete it after checking it, then rerun.
  - if `build/wasmer` exists, review it and delete it only when you are ready to rebuild.

Commands:

```powershell
Remove-Item -Recurse -Force .\build\wasmer-pending   # only if an old failed build is stuck
Remove-Item -Recurse -Force .\build\wasmer           # only when intentionally rebuilding
```

---

## 4) Log in to Wasmer

In the terminal:

```powershell
wasmer login
```

Follow the browser/login prompt.

Make sure you are in the right Wasmer account/org (the same one you put in `app.yaml` `owner:`).

---

## 5) Understand the secrets (do NOT put secrets in files)

You will set secrets in Wasmer (not in `app.yaml`, not in `.env`, not in git).

You will need:

- `APP_KEY` — Laravel encryption key (**required**)
- `APP_URL` — your final app URL, e.g. `https://ui-memo-test.wasmer.app`
- `FRONTEND_URL` — same as `APP_URL` for this same-origin deployment
- `MAIL_*` settings — for password reset emails
- `SUPERADMIN_INITIAL_PASSWORD` — only when creating the first admin (temporary; remove after use)

### Generate an APP_KEY

Run this locally (PHP):

```powershell
php -r "echo 'base64:'.base64_encode(random_bytes(32));"
```

Copy the whole output (it starts with `base64:`). That is your `APP_KEY`.

---

## 6) Database TLS / CA certificate (important)

This app is configured to **require MySQL TLS certificate verification** (`DB_REQUIRE_SSL=true`). It expects a CA certificate file at:

```text
/app/storage/app/database-ca.pem
```

This path is inside the app’s mounted volume (`memo-files`).

**The app will intentionally fail if the CA file is missing/unreadable.** This is a safety measure.

### What you need to do

1. Get the correct database CA certificate from Wasmer (or from your external MySQL provider if you use one).
2. Upload/place that CA certificate on the `memo-files` volume as `database-ca.pem`.
3. Make sure the final file path is exactly `/app/storage/app/database-ca.pem`.

> If you are not sure how to upload a file to a Wasmer volume in your setup, contact Wasmer support and ask: “How do I place a file on an app volume so my app can read it at `/app/storage/app/database-ca.pem`?”

Do **not** disable TLS verification.

---

## 7) Deploy to Wasmer

From the project root (where `app.yaml` is):

```powershell
wasmer deploy
```

This uploads/deploys the app package.

### First deployment note

The first deployment may not fully succeed end-to-end because the volume/database may need initial setup (especially the CA certificate). That is okay — the goal is to provision the app/resources, then configure secrets/CA, then redeploy.

---

## 8) Configure app secrets / environment values in Wasmer

In the Wasmer dashboard (or CLI, if you use it), set these environment values/secrets for the app:

```text
APP_NAME=University Memo System
APP_ENV=production
APP_DEBUG=false
APP_KEY=base64:...your-generated-key...
APP_URL=https://your-app-url
FRONTEND_URL=https://your-app-url
APP_TIMEZONE=Africa/Lagos

DB_CONNECTION=mysql
DB_REQUIRE_SSL=true
MYSQL_ATTR_SSL_CA=/app/storage/app/database-ca.pem

CACHE_STORE=database
SESSION_DRIVER=array
QUEUE_CONNECTION=sync
LOG_CHANNEL=stderr

MAIL_MAILER=smtp
MAIL_HOST=your-smtp-host
MAIL_PORT=587
MAIL_USERNAME=your-smtp-username
MAIL_PASSWORD=your-smtp-password
MAIL_ENCRYPTION=tls
MAIL_FROM_ADDRESS=noreply@your-domain.example
MAIL_FROM_NAME="University Memo System"
```

Notes:
- Use the **real** final URL for `APP_URL` and `FRONTEND_URL`.
- `SESSION_DRIVER=array` is acceptable because this app uses API token auth (Bearer tokens), not cookie sessions.
- Password reset emails will not work until mail settings are correct.

After setting secrets/CA, deploy again:

```powershell
wasmer deploy
```

---

## 9) Check the migration job (database setup)

`app.yaml` includes a post-deployment job named `migrate` that runs:

```text
php artisan migrate --force
```

After deployment:
1. Open the Wasmer dashboard for your app.
2. Find the **migrate** job / deployment job logs.
3. Confirm it finished successfully.

If it failed:
- check the logs
- common causes: missing/incorrect DB CA cert, DB not ready, wrong DB settings, missing APP_KEY
- fix the issue and redeploy

Do not let real users use the app until migrations succeed.

---

## 10) Create the first Super Admin (after migrations succeed)

The app needs an initial Super Admin account.

1. Set a strong temporary secret in Wasmer:

```text
SUPERADMIN_INITIAL_PASSWORD=UseAVeryStrongPasswordHere
```

2. Run the seeder in the app environment (use a Wasmer job/remote command supported by your Wasmer setup):

```powershell
php artisan db:seed --class=SuperAdminSeeder --force
```

3. Log in with the seeded Super Admin account (see `README.md` for the default super admin email used by the seeder, or check your seeded data).
4. Change the password immediately on first login.
5. Remove the `SUPERADMIN_INITIAL_PASSWORD` secret from Wasmer.

> This creates data in the new Wasmer database. It does **not** copy users/memos from your local XAMPP database.

---

## 11) Test the live app (basic checklist)

Open your app URL and test:

- [ ] Login page loads
- [ ] Super admin can log in
- [ ] Password change works
- [ ] Dashboard loads
- [ ] Create/send a test memo
- [ ] Upload/attachment works (volume)
- [ ] Password reset email is received (mail)
- [ ] `/up` health endpoint responds

If something fails, check Wasmer app logs and the migrate job logs.

---

## 12) Safety / production checklist

- [ ] Use a real domain/HTTPS URL in `APP_URL` and `FRONTEND_URL`
- [ ] `APP_DEBUG=false`
- [ ] Strong `APP_KEY` set as secret
- [ ] DB TLS CA verified and in place
- [ ] Mail settings tested
- [ ] Backups for database and `memo-files` volume tested
- [ ] Do not rename/remove `memo-files` volume without verified backup
- [ ] Confirm Wasmer package/app visibility is private as intended

---

## Common problems

### “A Wasmer build directory already exists”
You already have `build/wasmer` or `build/wasmer-pending`.
- Delete `build/wasmer-pending` if it was a failed/incomplete build.
- Delete `build/wasmer` only when you intentionally want to rebuild.

### “DB_REQUIRE_SSL requires ... readable MYSQL_ATTR_SSL_CA certificate”
The CA file is missing or not readable at `/app/storage/app/database-ca.pem`.
- Put the correct CA certificate on the `memo-files` volume at that exact path.

### Migrate job failed
- Check job logs in Wasmer.
- Verify DB CA cert, DB connection, APP_KEY, and that the DB is available.
- Redeploy after fixing.

### Login works strangely / users get logged out
This app uses token auth, so normal API auth should work with `SESSION_DRIVER=array`. If you changed auth behavior, recheck frontend API base and token handling.

### Password reset email not arriving
- Check `MAIL_*` settings.
- Confirm SMTP provider allows the connection from Wasmer.
- Check app logs.

---

## Files involved in Wasmer deployment

- `app.yaml` — Wasmer app config (name/owner/env/DB/volume/job)
- `wasmer.toml` — Wasmer package/runtime config
- `deploy/wasmer/router.php` — routes `/api` to Laravel and serves SPA frontend
- `deploy/wasmer/php.ini` — PHP upload limits
- `scripts/build-wasmer.cjs` — builds the deployable `build/wasmer/app` folder
- `.wasmerignore` — limits what gets uploaded

If you need to redeploy after code changes, rebuild and deploy again:

```powershell
node scripts/build-wasmer.cjs
wasmer deploy
```
