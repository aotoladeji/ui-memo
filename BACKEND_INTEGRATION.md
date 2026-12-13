# Backend Integration Guide
## University Memo System - Laravel API Integration

This guide provides step-by-step instructions for integrating the React frontend with the Laravel backend.

---

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Backend Setup](#backend-setup)
3. [Frontend Configuration](#frontend-configuration)
4. [API Endpoints Reference](#api-endpoints-reference)
5. [Authentication Flow](#authentication-flow)
6. [File Upload Handling](#file-upload-handling)
7. [Database Schema](#database-schema)
8. [Testing the Integration](#testing-the-integration)
9. [Deployment](#deployment)
10. [Troubleshooting](#troubleshooting)

---

## Prerequisites

Before starting, ensure you have:

- **PHP 8.1+** installed
- **Composer** (PHP dependency manager)
- **Node.js 18+** and npm
- **MySQL 8.0+** or PostgreSQL
- **Laravel 10+** backend in `./api` directory
- Basic knowledge of Laravel and React

---

## Backend Setup

### Step 1: Install Laravel Dependencies

```bash
cd api
composer install
```

### Step 2: Configure Environment

Copy `.env.example` to `.env` and configure:

```bash
cp .env.example .env
```

Edit `.env` with your database credentials:

```env
APP_NAME="University Memo System"
APP_ENV=local
APP_DEBUG=true
APP_URL=http://localhost:8000

DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=ui_memo
DB_USERNAME=root
DB_PASSWORD=your_password

# The checked-in .env.example uses SQLite for local development; set DB_CONNECTION=mysql here
# for the MySQL setup below. PHPUnit uses an in-memory SQLite database.

# Session & CORS
SESSION_DRIVER=database
SESSION_DOMAIN=localhost
SANCTUM_STATEFUL_DOMAINS=localhost:5173

# File Storage
FILESYSTEM_DISK=local
```

### Step 3: Generate Application Key

```bash
php artisan key:generate
```

### Step 4: Create Database

Create the database in MySQL:

```bash
mysql -u root -p
```

```sql
CREATE DATABASE ui_memo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
EXIT;
```

Or use the provided script:

```bash
mysql -u root -p < scripts/create-databases.sql
```

### Step 5: Run Migrations

```bash
php artisan migrate
```

### Step 6: Seed Demo Data (Optional)

```bash
php artisan db:seed --class=DatabaseSeeder
```

This imports the faculty/department CSV data and creates demo users:
- **Super Admin**: SA001@ui.edu.ng / ChangeMe#2026
- **Vice-Chancellor**: VC001@ui.edu.ng / ChangeMe#2026
- **Staff**: ST001@ui.edu.ng / ChangeMe#2026

### Step 7: Start Laravel Server

```bash
php artisan serve
```

The API will run at `http://localhost:8000`

### Step 8: Start Queue Worker (for background jobs)

In a separate terminal:

```bash
php artisan queue:work
```

The send outbox is retried by `memos:retry-outbox`, scheduled every minute. Production must also run Laravel's scheduler every minute, for example:

```cron
* * * * * cd /path/to/ui-memo/api && php artisan schedule:run >> /dev/null 2>&1
```

---

## Frontend Configuration

### Step 1: Install Frontend Dependencies

```bash
cd web
npm install
```

### Step 2: Configure Environment

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

For **development with Laravel backend**:

```env
VITE_USE_MOCK=false
VITE_API_BASE=/api/v1
```

For **demo mode** (no backend):

```env
VITE_USE_MOCK=true
VITE_API_BASE=/api/v1
```

### Step 3: Update Vite Proxy (if needed)

Open `web/vite.config.ts` and verify the proxy configuration:

```typescript
export default defineConfig({
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
});
```

### Step 4: Start Development Server

```bash
npm run dev
```

The frontend will run at `http://localhost:5173`

---

## API Endpoints Reference

### Authentication

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/auth/login` | Login with email & password |
| GET | `/api/v1/auth/me` | Get current user info |
| POST | `/api/v1/auth/logout` | Logout current user |

### Memos

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/v1/memos?box=inbox&page=1&per_page=20` | Paginated inbox, sent, or drafts |
| POST | `/api/v1/memos` | Create new memo (template or upload) |
| GET | `/api/v1/memos/:id` | View single memo |
| POST | `/api/v1/memos/:id/send` | Send draft memo |
| POST | `/api/v1/memos/:id/complete` | Mark memo as done |
| GET | `/api/v1/memos/:id/file` | Download memo file |
| POST | `/api/v1/memos/:id/attachments` | Add a supporting document to a draft (`document`; PDF/Word/Excel/PowerPoint/image/text/CSV; max 20 MB) |
| GET | `/api/v1/memos/:id/attachments/:attachment_id/file` | Download an attachment available on the memo |
| PATCH | `/api/v1/memos/:id/template` | Update a template draft |
| POST | `/api/v1/memos/:id/minutes` | Create a minute on the selected route |
| POST | `/api/v1/minutes/:id/replies` | Reply to a visible minute |
| PATCH | `/api/v1/minutes/:id` | Edit an authored, visible minute |
| DELETE | `/api/v1/minutes/:id` | Delete an authored, visible minute |

### Documents

Standalone documents are separate from memo documents/attachments. The **Documents** tab has **Documents**, **Document sending**, and **Document tracking** sub-tabs. Everyone can create, upload, edit, send, receive, download, and track documents according to their assignment.

- **Word-style documents:** sanitized rich HTML; fonts, sizes, colours/highlights, bold/italic/underline/strikethrough, headings, paragraphs, quotes/code, sub/superscript, alignment, lists, links, tables, horizontal rules, clear formatting, undo/redo, print; **inserted images** (file or URL); **inserted shapes** (lines, boxes, rectangles, ellipses, circles, arrows, text boxes); **Word `.docx` and HTML downloads**. `.docx`, `.txt`, `.html`, `.htm` uploads are converted to editable content. DOCX conversion is best-effort; originals are retained.
- **Inserted object editing:** click any inserted image, line, shape, or box; **drag the SE handle to resize**, **drag the green knob to rotate**, and **drag the blue knob to move**. Numeric Width, Height, Rotation°, rotation slider, Wrapping (in-line / float-left / float-right), Vertical alignment, and **Insert text beside** are also available. Size, position, angle, and wrapping are saved; text can sit beside or wrap around lines/boxes/images/shapes.
- **Spreadsheets:** editable cells, add/remove rows and columns, `.xlsx`, `.xls`, `.csv` uploads, **Excel `.xlsx` and CSV downloads**. Per-cell bold, italic, underline, strikethrough, font family, font size, text color, fill color, and left/center/right alignment are supported; XLSX preserves formatting and CSV contains values. Advanced formulas, charting, macros, number formats, conditional formatting, merged cells, and cell-level rich text are not. `.xlsx`/`.xls` spreadsheets are converted from their active sheet; original cell formatting may need reapplying after conversion.
- **Sending:** owner (or SuperAdmin) sends to active recipients with `mode=read_only` or `mode=editable`. Read-only recipients can view/download but cannot change; editable recipients can change content. Sender address/identity is not involved.
- **Tracking:** recipients, delivery/read timestamps, current version, `send_mode`, complete `activity` log, `changes`, and `versions` snapshots. Created, uploaded, title, content, sending, viewing, downloading, and editing activity is logged. Content changes require an actual change; each content version records actor, time, previous/new excerpts, previous/new lengths, version numbers, and a full snapshot.
- **Uploads:** maximum 20 MB; original uploads are stored; converted in-app content can be edited. Current content can download as Word `.docx`, safe HTML, Excel `.xlsx`, or CSV, according to document type.

```text
GET    /api/v1/documents
POST   /api/v1/documents
POST   /api/v1/documents/upload
GET    /api/v1/documents/{document}
PATCH  /api/v1/documents/{document}
POST   /api/v1/documents/{document}/send
GET    /api/v1/documents/{document}/tracking
GET    /api/v1/documents/{document}/download?format=docx
GET    /api/v1/documents/{document}/download?format=html
GET    /api/v1/documents/{document}/download?format=xlsx
GET    /api/v1/documents/{document}/download?format=csv
```

`format` defaults to HTML for Word-style documents and CSV for spreadsheets. Word-style documents accept `docx`/`html`; spreadsheets accept `xlsx`/`csv`.

### On-behalf drafting

Available to `super_admin`, `unit_head`, and `principal_officer` accounts; SuperAdmin inherits all on-behalf drafting features. The assigned person or secretary prepares the draft but cannot alter protected identity fields. Memo FROM, staff number, signature name, signature unit, department, and rendered unit head/principal identity always come from the principal (`memo.created_by`), never `memo.drafted_by_id`. Automatically generated references use the principal’s unit. Unit heads can assign active members of their own unit; principal officers can assign any active person. Actual drafting and sending activity remains in audit logs.

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/v1/drafting-requests` | List assignments for the principal or assigned drafter |
| POST | `/api/v1/drafting-requests` | Assign `drafter_id`, with optional `title`, `instructions` |
| GET | `/api/v1/drafting-requests/:id` | View an assignment |
| POST | `/api/v1/drafting-requests/:id/submit` | Assigned drafter submits a prepared memo/document |
| POST | `/api/v1/drafting-requests/:id/approve` | Principal approves; `send_authorized` separately permits the drafter to send |
| POST | `/api/v1/drafting-requests/:id/reject` | Principal rejects a submitted/approved draft |

To create an on-behalf memo, an assigned drafter calls `POST /api/v1/memos` with `drafting_request_id`. Both template memos and document uploads are supported, and attachments can be added by the principal or assigned drafter while in draft. `memo.created_by` identifies the principal; `memo.drafted_by_id` records the actual drafter. The memo cannot be sent by the assigned drafter until the assignment is `approved` **and** `send_authorized` is true. Only the principal, or the explicitly authorized assigned drafter, can send; rendered attribution remains the principal.

### Forwarding

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/memos/:id/forward` | Forward memo to recipients |
| POST | `/api/v1/memos/:id/forward-preview` | Preview forward visibility |

#### Response contracts

### Recipients, units, FROM/THRU choices

`POST /api/v1/memos/{id}/send` accepts `recipient_ids`, `recipient_unit_ids`, `thru_user_ids`, and `editor_ids`. `recipient_unit_ids` can name **any active unit**, not only the sender’s unit; it does not require choosing individual staff. Active members of each selected unit are delivered the memo. Individual recipients and whole units can be combined. The existing `internal_unit` routing remains restricted to the sender’s own unit; use `peer` routing for any other unit. Unit heads remain assigned, but People Management requires SuperAdmin/Admin rather than Unit Head.

Template `FROM` can print either `from_type=name` (individual name) or `from_type=designation` (official `position` / `title`, falling back to individual name). `TO`, `THRU`, and `CC` accept individual names, designations, unit names, or other printed addressee text; staff autocomplete offers **Insert individual name** and **Insert designation** when available. `FROM`, `TO`, `THRU`, and `CC` are printed memo fields; `TO` does not by itself grant access—recipients are chosen when sending.

Memo lists return `{data, meta, links}`. Each `data` row retains the existing memo fields and `unread`; `meta` contains `current_page`, `last_page`, `per_page`, `total`, `from`, and `to`. The default page size is 20 and the maximum is 100; values below 1 return 422. “Sent” contains authored non-draft memos.

Opening a memo with `GET /api/v1/memos/:id?view=sent` is the Sent view: it returns what was sent, not downstream hierarchy comments, sticky notes, minutes, replies or annotations. `annotations`, `notes`, `replies`, `minutes`, `minuteReplies` are empty in Sent; attachments remain available. Items added by a recipient and forwarded back with permission are shown in the sender's Inbox view (`view=inbox` or no `view`), not in Sent. Existing memo documents and attachments are unchanged.

Forward preview returns recipient-specific visibility under `recipients`, with one entry per selected recipient: `{recipient_id, recipient, notes, annotations, replies, minutes, minute_replies}`. The top-level visibility arrays remain for backward compatibility and mirror the first selected recipient. A recipient sees only items allowed by the proposed route; branch-specific visibility may differ between recipients.

Minutes and their replies are visible only on the same route or ancestor/descendant routes, subject to the minute's parent visibility rules; sibling branches are never visible to each other, even when the author holds both routes. An author's visibility override can bypass masks only on a related route path. Notes and annotations retain their existing visibility model.

### Annotations

| Method | Endpoint | Description |
|--------|----------|-------------|
| PUT | `/api/v1/memos/:id/annotations` | Save annotations (bulk) |
| DELETE | `/api/v1/annotations/:id` | Delete single annotation |

### Sticky Notes

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/memos/:id/notes` | Create sticky note |
| PATCH | `/api/v1/notes/:id` | Update sticky note |
| DELETE | `/api/v1/notes/:id` | Delete an authored note |
| POST | `/api/v1/notes/:id/replies` | Reply to note |

### Users

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/v1/users/search` | Search staff by name/number |

### Admin

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/v1/admin/org` | Get organization structure |
| POST | `/api/v1/admin/faculties` | Create faculty |
| POST | `/api/v1/admin/departments` | Create department |
| POST | `/api/v1/admin/departments/:id/logo` | Upload a department logo |
| GET | `/api/v1/departments/:id/logo` | Read a department logo |
| POST | `/api/v1/admin/units` | Create unit |
| GET | `/api/v1/admin/users` | List all users |
| POST | `/api/v1/admin/users` | Create new user |
| PATCH | `/api/v1/admin/users/:id` | Update user |
| PATCH | `/api/v1/admin/users/:id/permissions` | Update user permissions |

---

## Authentication Flow

### 1. Login Request

**Frontend sends:**

```typescript
POST /api/v1/auth/login
Content-Type: application/json

{
  "email": "ST001@ui.edu.ng",
  "password": "your-account-password"
}
```

**Backend responds:**

```json
{
  "token": "3|laravel_sanctum_token_here",
  "user": {
    "id": 5,
    "name": "Ada Okafor",
    "email": "st001@ui.edu.ng",
    "role": "staff",
    "title": "Systems Officer",
    "unit_id": 2,
    "is_executive": false,
    "can_send_global_broadcast": false
  }
}
```

### 2. Authenticated Requests

All subsequent requests include the token:

```typescript
GET /api/v1/memos
Authorization: Bearer 3|laravel_sanctum_token_here
```

### 3. Token Storage

The frontend stores the token in localStorage:

```typescript
localStorage.setItem('auth_token', response.data.token);
```

---

## File Upload Handling

### Template Memos (JSON)

**Request:**

```typescript
POST /api/v1/memos
Content-Type: application/json

{
  "kind": "template",
  "subject": "Memo subject",
  "routing_type": "peer",
  "priority": "normal",
  "page_count": 2,
  "page_dims": [{"w": 595, "h": 842}, {"w": 595, "h": 842}],
  "template": {
    "department_id": 1,
    "department_name": "Computer Science",
    "to": "Deputy Vice-Chancellor",
    "thru": "",
    "date": "2026-11-10",
    "office_line": "Office of the Head",
    "body": "Memo content...",
    "from_name": "Ada Okafor",
    "from_staff_no": "ST001",
    "signature_name": "Ada Okafor",
    "signature_title": "Systems Officer",
    "signature_unit": "ICT Unit"
  }
}
```

### File Upload Memos (PDF/Image)

The API and UI accept PDF, PNG, and JPEG files (maximum 20 MiB). Word documents (`.doc` and `.docx`) are not supported and must be exported to PDF before upload. Uploaded files are stored privately and streamed only after a recipient check; if memo persistence fails after storage, the API removes the uploaded file.

**Request:**

```typescript
POST /api/v1/memos
Content-Type: multipart/form-data

FormData:
  - subject: "Memo subject"
  - routing_type: "peer"
  - priority: "normal"
  - file: [Binary file data]
  - page_count: 3
  - page_dims[0][w]: 612
  - page_dims[0][h]: 792
  - page_dims[1][w]: 612
  - page_dims[1][h]: 792
```

**Backend Processing:**

```php
// In MemoController.php
public function store(Request $request)
{
    if ($request->input('kind') === 'template') {
        // Handle template memo
        return $this->storeTemplateMemo($request);
    } else {
        // Handle file upload
        return $this->storeFileMemo($request);
    }
}
```

---

## Database Schema

### Key Tables

#### `faculties`
- `id` (PK)
- `name`
- `code` (unique; imported records use stable `CSV-F-<source faculty_id>` values)

#### `departments`
- `id` (PK)
- `faculty_id` (FK → `faculties.id`, one faculty has many departments)
- `name`
- `code` (unique within the faculty; imported records use stable `CSV-D-<source department_id>` values)
- `dept_category`

`DatabaseSeeder` imports the 33 faculty and 175 department rows from `api/database/seeders/data/`. The source department `faculty_id` is mapped to the matching faculty record; `FacultyDepartmentSeeder` can be run alone to import or refresh these organization records.

#### `users`
- `id` (PK)
- `staff_no` (unique)
- `name`
- `email` (unique)
- `password`
- `role` (super_admin, admin, unit_head, principal_officer, staff)
- `title`
- `unit_id` (FK → units)
- `is_executive` (boolean)
- `can_send_global_broadcast` (boolean)
- `is_active` (boolean)

#### `memos`
- `id` (PK)
- `ref_no` (unique, e.g., "UI/ICT/2026/0001")
- `subject`
- `created_by` (FK → users)
- `origin_unit_id` (FK → units)
- `routing_type` (internal_unit, peer, global)
- `priority` (normal, urgent)
- `status` (draft, sent, closed)
- `sent_at` (timestamp)

#### `memo_documents`
- `id` (PK)
- `memo_id` (FK → memos)
- `kind` (template, file)
- `mime_type`
- `file_key` (storage path)
- `page_count`
- `page_dims` (JSON array)
- `template_data` (JSON, for template memos)

#### `memo_routes`
- `id` (PK)
- `memo_id` (FK → memos)
- `parent_route_id` (FK → memo_routes, nullable)
- `depth` (integer)
- `path` (e.g., "/1/5/12/")
- `kind` (origin, forward)
- `from_user_id` (FK → users)
- `annotation_mode` (all, none)
- `note_mode` (all, none)
- `hidden_classifications` (JSON array)
- `message` (text, nullable)

#### `memo_recipients`
- `id` (PK)
- `memo_id` (FK → memos)
- `route_id` (FK → memo_routes)
- `user_id` (FK → users)
- `recipient_type` (author, to)
- `read_at` (timestamp, nullable)
- `action_state` (none, pending, done)

#### `annotations`
- `id` (PK)
- `memo_id` (FK → memos)
- `origin_route_id` (FK → memo_routes)
- `author_id` (FK → users)
- `page_number` (integer)
- `tool` (pen, highlighter, arrow, rectangle)
- `geometry` (JSON)
- `style` (JSON)
- `classification` (standard, executive, confidential)
- `visibility_scope` (chain, private)
- `z_index` (integer)

#### `sticky_notes`
- `id` (PK)
- `memo_id` (FK → memos)
- `origin_route_id` (FK → memo_routes)
- `author_id` (FK → users)
- `page_number` (integer)
- `x` (float, 0-1)
- `y` (float, 0-1)
- `body` (text)
- `color` (hex color)
- `classification` (standard, executive, confidential)
- `visibility_scope` (chain, private)
- `requires_action` (boolean)
- `assigned_to` (FK → users, nullable)
- `status` (open, resolved)

#### `sticky_note_replies`
- `id` (PK)
- `note_id` (FK → sticky_notes)
- `origin_route_id` (FK → memo_routes)
- `author_id` (FK → users)
- `body` (text)
- `created_at` (timestamp)

---

## Testing the Integration

### 1. Test Authentication

```bash
# Login
curl -X POST http://localhost:8000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"ST001@ui.edu.ng","password":"ChangeMe#2026"}'

# Get current user
curl http://localhost:8000/api/v1/auth/me \
  -H "Authorization: Bearer YOUR_TOKEN"
```

### 2. Test Memo Creation

```bash
# Create template memo
curl -X POST http://localhost:8000/api/v1/memos \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "kind": "template",
    "subject": "Test Memo",
    "routing_type": "peer",
    "priority": "normal",
    "page_count": 1,
    "template": {
      "to": "Test Recipient",
      "date": "2026-11-10",
      "body": "Test content"
    }
  }'
```

### 3. Test Frontend Connection

1. Start both servers:
   ```bash
   # Terminal 1 - Backend
   cd api && php artisan serve

   # Terminal 2 - Frontend
   cd web && npm run dev
   ```

2. Open browser: `http://localhost:5173`
3. Login with demo credentials
4. Create a memo and verify it saves to database

---

## Deployment

### Production Build

#### Frontend

```bash
cd web
npm run build
```

This creates a `dist/` folder with optimized static files.

#### Backend

```bash
cd api
composer install --no-dev --optimize-autoloader
php artisan config:cache
php artisan route:cache
php artisan view:cache
```

### Nginx Configuration

```nginx
server {
    listen 80;
    server_name memo.youruniversity.edu.ng;
    root /var/www/ui-memo/web/dist;
    index index.html;

    # Frontend routes
    location / {
        try_files $uri $uri/ /index.html;
    }

    # API proxy
    location /api {
        proxy_pass http://localhost:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    # File uploads
    client_max_body_size 20M;
}
```

### Environment Variables (Production)

**Backend (`.env`):**

```env
APP_ENV=production
APP_DEBUG=false
APP_URL=https://memo.youruniversity.edu.ng

DB_CONNECTION=mysql
DB_HOST=your-db-host
DB_DATABASE=ui_memo_prod
DB_USERNAME=prod_user
DB_PASSWORD=secure_password

QUEUE_CONNECTION=database
```

**Frontend (`.env.production`):**

```env
VITE_USE_MOCK=false
VITE_API_BASE=https://memo.youruniversity.edu.ng/api/v1
```

---

## Troubleshooting

### CORS Errors

**Problem:** Frontend can't connect to API

**Solution:** Update `config/cors.php`:

```php
'allowed_origins' => ['http://localhost:5173', 'https://your-domain.edu.ng'],
'supports_credentials' => true,
```

### 401 Unauthorized Errors

**Problem:** Token not being sent

**Solution:** Check Sanctum configuration in `config/sanctum.php`:

```php
'stateful' => explode(',', env('SANCTUM_STATEFUL_DOMAINS', 'localhost,localhost:5173')),
```

### File Upload Fails

**Problem:** Large files rejected

**Solution:** Update `php.ini`:

```ini
upload_max_filesize = 20M
post_max_size = 25M
```

### Queue Jobs Not Running

**Problem:** Memo recipients not notified

**Solution:** Ensure queue worker is running:

```bash
php artisan queue:work --daemon
```

For production, use Supervisor to keep it running.

---

## Support

For issues or questions:

1. Check Laravel logs: `api/storage/logs/laravel.log`
2. Check browser console for frontend errors
3. Enable debug mode: `APP_DEBUG=true` in `.env`
4. Review API responses in Network tab

---

**University Memo System** - Built for University of Ibadan
