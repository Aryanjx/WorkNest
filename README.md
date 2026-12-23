# WorkNest

WorkNest is a multi-tenant team collaboration MVP built with FastAPI, PostgreSQL, SQLAlchemy, and React.

## Included in this version

- User registration and login with Argon2 password hashing and JWT access tokens.
- Organization workspaces with Owner, Admin, and Member roles.
- Organization membership checks on workspace resources.
- Tenant-scoped channels and messages.
- Channel creation/deletion restricted to Owner/Admin.
- Member listing, role updates, and member removal.
- Email-bound, expiring invitation tokens.
- REST message history and a basic authenticated WebSocket endpoint.
- React interface for authentication, workspaces, channels, and messaging.

Stripe billing, email delivery, production WebSocket broadcasting, password reset, and automated test coverage are not included yet.

## Requirements

- Python 3.10+
- PostgreSQL 14+
- Node.js 18+

## 1. Database

Create a PostgreSQL database:

```sql
CREATE DATABASE worknest;
```

## 2. Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `backend/.env` and set your PostgreSQL password and a long random `SECRET_KEY`.

Run the API:

```powershell
uvicorn main:app --reload
```

API docs: http://127.0.0.1:8000/docs

## 3. Frontend

Open a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

## Security notes before deployment

- Set a strong, unique `SECRET_KEY`; never deploy with the development fallback.
- Restrict CORS to your real frontend domain.
- Use HTTPS and secure secret management.
- Add database migrations (Alembic), rate limiting, audit logging, and automated tests.
- Add WebSocket broadcast/pub-sub (for example Redis) for multi-user live delivery. The included WebSocket endpoint currently persists and echoes messages to the connected client; REST messaging is the reliable shared-history path.
- Configure email delivery before treating invitation tokens as a production invitation workflow.
- Add Stripe Checkout and verified, idempotent webhook processing only after the core product is tested.

## Important architecture note

Every organization-owned query in the API scopes by `organization_id`, and the organization ID is verified against the authenticated user's membership before the resource is returned or modified. This is application-layer tenant isolation; database Row-Level Security is not configured in this starter.
