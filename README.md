# University Memo System

A comprehensive digital memo management system for the University of Ibadan, featuring template-based memos, PDF annotations, sticky notes, and collaborative workflows.

![University of Ibadan](./assets/ui_logo.png)

## Features

### Core Functionality
- ✅ **Template Memos** - Official letterhead with auto-filled headers
- ✅ **PDF Upload** - Support for PDF and image documents
- ✅ **Annotations** - Drawing tools (pen, highlighter, arrows, rectangles)
- ✅ **Sticky Notes** - Collaborative notes with assignments and replies
- ✅ **Routing** - Internal unit, peer-to-peer, and global broadcasts
- ✅ **Forwarding** - Selective visibility control for annotations and notes
- ✅ **Classifications** - Standard, Executive, and Confidential marking
- ✅ **Staff Directory** - Searchable organization structure
- ✅ **Inbox and sent filters** - Count distinct memos by calendar week, month or year and by person or unit
- ✅ **Template contributions** - Explicitly grant selected recipients permission to prepare private edits for your review
- ✅ **Table Support** - Insert formatted tables in template memos
- ✅ **Multi-page** - Automatic pagination for long memos

### User Roles
- **Super Admin** - Full system access and user management
- **Admin** - Department/unit management
- **Unit Head** - Unit-level administration
- **Staff** - Create and manage memos

## Quick Start

### Demo Mode (No Backend Required)

```bash
cd web
npm install
npm run dev
```

Open `http://localhost:5173` and login with:
- **Email**: ST001@ui.edu.ng
- **Password**: ChangeMe#2026

Email addresses and staff numbers are case-insensitive at sign-in; passwords remain case-sensitive.

### With Laravel Backend

See **[BACKEND_INTEGRATION.md](./BACKEND_INTEGRATION.md)** for complete setup instructions.

Quick setup:

```bash
# Backend
cd api
composer install
cp .env.example .env
php artisan key:generate
php artisan migrate --seed
php artisan serve

# Frontend (new terminal)
cd web
npm install
cp .env.example .env
# Edit .env: set VITE_USE_MOCK=false
npm run dev
```

## Project Structure

```
ui-memo/
├── api/                    # Laravel backend
│   ├── app/
│   │   ├── Actions/       # Memo business logic
│   │   ├── Http/Controllers/
│   │   ├── Models/
│   │   └── Services/      # Chain visibility, routing guard
│   ├── database/
│   │   ├── migrations/
│   │   └── seeders/
│   └── routes/api.php
│
├── web/                    # React frontend
│   ├── public/
│   │   └── ui_logo.png
│   ├── src/
│   │   ├── app/           # Router, layouts, guards
│   │   ├── features/      # Feature modules
│   │   │   ├── admin/     # Organization & user management
│   │   │   ├── auth/      # Login & authentication
│   │   │   ├── inbox/     # Memo list
│   │   │   ├── memo-compose/   # Create memos
│   │   │   ├── memo-template/  # Template editor
│   │   │   └── memo-viewer/    # View & annotate memos
│   │   ├── mock/          # Demo data (development only)
│   │   └── shared/        # Utilities, API client, UI components
│   ├── .env.example
│   └── package.json
│
├── assets/                 # Static assets
├── docs/                   # Documentation
├── scripts/                # Setup scripts
├── BACKEND_INTEGRATION.md  # Integration guide
└── README.md              # This file
```

## Technology Stack

### Frontend
- **React 18** with TypeScript
- **React Router** for navigation
- **TanStack Query** for API state management
- **Zustand** for local state
- **Tailwind CSS** for styling
- **PDF.js** for PDF rendering
- **Vite** for build tooling
- **Vitest** for testing

### Backend
- **Laravel 10+**
- **MySQL 8.0+**
- **Laravel Sanctum** for authentication
- **Queue Jobs** for async processing

## Configuration

### Environment Variables

**Frontend (`web/.env`):**

```env
# Demo mode (no backend)
VITE_USE_MOCK=true
VITE_API_BASE=/api/v1

# Production (with Laravel backend)
VITE_USE_MOCK=false
VITE_API_BASE=https://your-domain.edu.ng/api/v1
```

**Backend (`api/.env`):**

```env
APP_URL=http://localhost:8000
DB_CONNECTION=mysql
DB_DATABASE=ui_memo
SANCTUM_STATEFUL_DOMAINS=localhost:5173
SESSION_DRIVER=database
QUEUE_CONNECTION=database
```

## Development

### Frontend Development

```bash
cd web
npm run dev          # Start dev server
npm run build        # Production build
npm run test         # Run tests
npm run lint         # Lint code
```

### Backend Development

```bash
cd api
php artisan serve              # Start server
php artisan queue:work         # Process jobs
php artisan test               # Run tests
php artisan migrate:fresh --seed  # Reset database
```

## Testing

Inbox filters use delivery date and sender; sent filters use the date of the
send or forward and its delivered recipients. Calendar periods use the backend
`APP_TIMEZONE`; weeks start on Monday. Counts
include each matching memo once, across all pages; the existing category tabs
filter only the current page. Unit filters use users' current unit.

When sending a template memo to selected final recipients, choose who may
contribute. Each editor can save a private subject and body draft and send it
back for the sender's review. The sender can fine-tune it and create a new
draft; the original sent memo is not changed. Editing permission is available
for explicitly selected recipients when sending or forwarding a template, not
broadcasts, THRU-forward steps, or uploaded files.
Run `php artisan migrate` on existing installations before using this feature.

### Demo Accounts

| Role | Email | Password |
|------|-------|----------|
| Super Admin | SA001@ui.edu.ng | Set during account creation |
| Vice-Chancellor | VC001@ui.edu.ng | ChangeMe#2026 |
| ICT Head | HD001@ui.edu.ng | ChangeMe#2026 |
| Staff (Ada) | ST001@ui.edu.ng | ChangeMe#2026 |
| Staff (Tunde) | ST002@ui.edu.ng | ChangeMe#2026 |

Password recovery requires the backend migration and a working mail transport.
Set `FRONTEND_URL` to the public frontend origin and configure the `MAIL_*`
settings in `api/.env`; reset links expire after 60 minutes. Users can also
change their password from the dashboard. For a new seeded super administrator,
set `SUPERADMIN_INITIAL_PASSWORD` in the backend environment before running
`SuperAdminSeeder`; the account must change it at first sign-in. Re-running the
seeder does not reset an existing account's password.

### Test Scenarios

1. **Create Template Memo**
   - Login as staff
   - Go to "New memo"
   - Fill in template fields
   - Preview shows official letterhead
   - Send to specific recipients

2. **Annotate Memo**
   - Open received memo
   - Use toolbar to draw highlights, add arrows
   - Place sticky notes with assignments
   - Notes auto-save

3. **Forward Memo**
   - Open memo
   - Click "Forward"
   - Select recipients
   - Control annotation/note visibility
   - Add forward message

4. **Admin Functions**
   - Login as admin
   - Create departments and units
   - Add users with roles
   - Upload department logos

## Deployment

### Wasmer Edge

The Wasmer files provide a **deployment starting point, not a verified production
deployment**. The PHP 8.3 Wasmer package, its PDO MySQL/TLS and spreadsheet
extensions, persistent-volume behavior, migration job and mail transport have
not been tested on Wasmer. Verify these on a non-production app first. Do not
deploy confidential memos until database TLS and access controls have been
independently verified.

**Novice step-by-step guide:** see **[docs/WASMER_DEPLOYMENT_GUIDE.md](./docs/WASMER_DEPLOYMENT_GUIDE.md)**.

Quick summary:

1. Install Node.js, npm, PHP with Composer's required extensions (including GD
   and ZIP), Composer and the Wasmer CLI. Edit `owner` and, if necessary, the
   unique app `name` in `app.yaml`. The configuration requests a managed MySQL
   database and a volume in Wasmer's `fr-roub1` region. Confirm this region is
   appropriate for your data and plan.
2. From the repository root, run `node scripts/build-wasmer.cjs`. This builds
   the frontend with a same-origin API URL and installs locked production PHP
   dependencies into `build/wasmer/app`. Only selected application files,
   frontend assets and Composer-installed dependencies are staged: local `.env`
   files, databases, logs and uploads are not copied. The package is marked
   private, but verify Wasmer's package visibility and review the staged files
   before publishing. The Composer lock targets PHP 8.3.4; re-resolve it for
   that platform when dependencies change.
3. Configure a stable `APP_KEY` as a Wasmer secret. Generate one locally, for
   example with `php -r "echo 'base64:'.base64_encode(random_bytes(32));"`.
   Set `APP_URL` and `FRONTEND_URL` to the final HTTPS origin, `APP_TIMEZONE`
   as needed, and the `MAIL_*` settings for a working SMTP service. Do not put
   secrets in the YAML or staged files. Password recovery requires working mail;
   SMTP connectivity has not been verified on Wasmer.
4. **Database TLS is a deployment prerequisite.** `DB_REQUIRE_SSL` requires
   PDO MySQL certificate verification and a readable CA certificate at
   `/app/storage/app/database-ca.pem`. Wasmer documents a private database CA
   but does not document how to obtain it. Obtain the correct CA from Wasmer
   support and put it on the `memo-files` volume, or use a properly verified
   external MySQL service and its CA. Do not disable certificate verification.
   The app intentionally fails without the CA. Wasmer injects `DB_NAME`, which
   the Laravel MySQL configuration accepts when `DB_DATABASE` is unset.
5. After resolving the prerequisites, run `wasmer deploy` and inspect the
   `migrate` post-deployment job. On the first deployment, the volume and
   database may not yet be populated; configure secrets and the CA, redeploy,
   and confirm the migration job succeeds before allowing users in. If the
   initial deployment cannot complete to provision the volume, ask Wasmer
   support how to provision it first. The job and first-deployment ordering
   have not been verified.
6. Create the first super administrator only after migrations succeed. Set a
   strong `SUPERADMIN_INITIAL_PASSWORD` as a secret and run
   `php artisan db:seed --class=SuperAdminSeeder --force` in the app's Wasmer
   environment, using a suitable Wasmer job or supported remote command. Remove
   that secret afterwards. The account must change its password at first login.
   This is a new database; existing local users and memos are not migrated.

The volume stores memo files and department logos. **Never rename or remove
`memo-files` from `app.yaml` without a verified backup**: Wasmer says doing so
deletes its data. Back up the database and volume and test restores. The
database-backed cache shares rate limits between instances; queues run
synchronously. Do not use a volume-backed SQLite database.

Each build refuses to overwrite an existing `build/wasmer` or
`build/wasmer-pending`. If a build fails, inspect and remove the incomplete
`build/wasmer-pending` before retrying. Before rebuilding a successful release,
remove `build/wasmer` after reviewing it. Do not deploy a failed build.

`.wasmerignore` is included to keep the deploy upload focused on the Wasmer package files (`wasmer.toml`, `app.yaml`, and the staged `build/wasmer/app` payload).

### Build for Production

```bash
cd web
npm run build
# Output: web/dist/
```

### Deploy Static Files

Copy `web/dist/` contents to your web server or CDN.

### Deploy Laravel Backend

```bash
cd api
composer install --no-dev --optimize-autoloader
php artisan config:cache
php artisan route:cache
php artisan view:cache
```

See **[BACKEND_INTEGRATION.md](./BACKEND_INTEGRATION.md)** for Nginx configuration and production setup.

## Documentation

- **[BACKEND_INTEGRATION.md](./BACKEND_INTEGRATION.md)** - Complete API integration guide
- **[docs/WASMER_DEPLOYMENT_GUIDE.md](./docs/WASMER_DEPLOYMENT_GUIDE.md)** - Novice step-by-step Wasmer hosting guide
- **[docs/LAUNCH.md](./docs/LAUNCH.md)** - Deployment checklist
- **[api/routes/api.php](./api/routes/api.php)** - API endpoints reference

## Key Concepts

### Routing System

Memos flow through a hierarchical routing tree:

- **Origin route** - Created when memo is sent
- **Forward routes** - Created when users forward to others
- Each route has visibility rules controlling what recipients see

### Visibility Control

When forwarding, users can:

- Show/hide specific annotations
- Show/hide sticky notes
- Hide executive or confidential content
- Add custom visibility rules per item

### Template System

Template memos store structured data:

- Department letterhead (auto-filled)
- Editable FROM fields
- Editable signature block
- Rich text body with table support
- Rendered as paginated A4 sheets

### Annotation Layers

Three independent layers on each page:

1. **Document layer** - PDF content or template rendering
2. **Draw layer** - Vector annotations (SVG)
3. **Note layer** - Positioned sticky notes (absolute positioning)

## Browser Support

- Chrome/Edge 100+
- Firefox 100+
- Safari 15+

## License

Proprietary - University of Ibadan

---

**Built for University of Ibadan** | **2026**
