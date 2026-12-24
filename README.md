# WorkNest

**A Multi-Tenant Team Collaboration Platform**

WorkNest is a lightweight team collaboration application that enables users to create workspaces, communicate through channels in real time, manage team members and control workspace access through role-based permissions.

Built with **React, FastAPI, PostgreSQL and WebSockets**, WorkNest focuses on secure workspace management and real-time team communication.

---

## Features

### Authentication & Security
- User registration and login.
- JWT-based authentication.
- Secure password hashing using Argon2.
- Protected API endpoints.
- Workspace membership verification.

### Workspace Management
- Create and switch between multiple workspaces.
- Separate workspace membership and data.
- Three access roles: Owner, Admin and Member.
- Transfer workspace ownership to an existing Admin.
- Leave a workspace voluntarily.
- Permanently delete a workspace with confirmation.

### Channel Management
- Create channels within workspaces.
- View available workspace channels.
- Delete channels with role-based restrictions.
- Automatically create a default `general` channel.

### Real-Time Messaging
- Live messaging using WebSockets.
- Persistent message storage in PostgreSQL.
- Channel-specific message broadcasting.
- REST API fallback when WebSocket connectivity is unavailable.
- Message history retrieval.

### Team & Invitation Management
- View workspace members.
- Invite users through shareable invitation links.
- Email-bound, single-use invitation tokens.
- Invitation expiry after seven days.
- Assign Member or Admin roles through invitations.
- Change member roles (Owner only).
- Remove members according to role permissions.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| Frontend | React.js, JavaScript, CSS |
| Backend | Python, FastAPI |
| Database | PostgreSQL |
| ORM | SQLAlchemy |
| Authentication | JWT, Argon2 |
| Real-Time Communication | WebSockets |
| HTTP Client | Axios |
| Icons | Lucide React |
| Server | Uvicorn |

---

## System Architecture

WorkNest follows a client-server architecture with a React frontend, FastAPI backend and PostgreSQL database.

```mermaid
flowchart TD
    U[Users / Team Members]
    F[React Frontend]
    A[FastAPI Backend]
    AUTH[JWT Authentication]
    RBAC[Role-Based Access Control]
    WS[WebSocket Connection Manager]
    DB[(PostgreSQL Database)]

    U --> F
    F -->|REST API / Axios| A
    F <-->|WebSocket| WS
    A --> AUTH
    AUTH --> RBAC
    RBAC --> DB
    A --> DB
    WS --> DB
    WS -->|Live Message Broadcast| F
```

### Request Flow

1. Users interact with the React frontend.
2. The frontend communicates with FastAPI through REST APIs.
3. JWT authentication verifies the identity of the requesting user.
4. Role and workspace membership checks authorize workspace operations.
5. SQLAlchemy manages database operations with PostgreSQL.
6. WebSockets provide real-time channel communication.
7. Messages are persisted and broadcast to connected channel members.

### Database Entities

The application uses the following core entities:

| Entity | Responsibility |
|---|---|
| User | Stores user accounts and authentication information |
| Organization | Represents a workspace |
| Membership | Connects users to workspaces and stores their roles |
| Channel | Stores workspace-specific channels |
| Message | Stores channel messages and their authors |
| Invitation | Stores invitation tokens, roles and expiry information |

**Multi-tenancy:** Workspace-owned resources are scoped by organization ID, and protected operations verify workspace membership before returning data or performing changes.

---

## Role-Based Access Control

WorkNest uses three workspace roles.

| Operation | Owner | Admin | Member |
|---|:---:|:---:|:---:|
| View workspace channels | Yes | Yes | Yes |
| Send messages | Yes | Yes | Yes |
| View members | Yes | Yes | Yes |
| Create channels | Yes | Yes | No |
| Delete channels | Yes | Yes | No |
| Invite members | Yes | Yes | No |
| Change member roles | Yes | No | No |
| Remove members | Yes | Yes* | No |
| Transfer ownership | Yes | No | No |
| Leave workspace | After transfer | Yes | Yes |
| Delete workspace | Yes | No | No |

*Admins cannot remove another Admin or the Owner. The Owner cannot be removed. The default `general` channel cannot be deleted.

---

## API Reference

All protected REST endpoints require a JWT bearer token in the Authorization header.

### Authentication

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/register` | Register a new user |
| POST | `/api/auth/login` | Authenticate a user |
| GET | `/api/auth/me` | Retrieve current user details |

### Workspaces

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/organizations` | List user's workspaces |
| POST | `/api/organizations` | Create a workspace |
| DELETE | `/api/organizations/{org_id}` | Permanently delete a workspace |
| DELETE | `/api/organizations/{org_id}/leave` | Leave a workspace |
| POST | `/api/organizations/{org_id}/transfer-ownership?member_user_id={user_id}` | Transfer ownership |

### Members & Invitations

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/organizations/{org_id}/members` | List workspace members |
| PATCH | `/api/organizations/{org_id}/members/{member_user_id}` | Update member role |
| DELETE | `/api/organizations/{org_id}/members/{member_user_id}` | Remove a member |
| POST | `/api/organizations/{org_id}/invitations` | Generate an invitation |
| POST | `/api/invitations/accept` | Accept an invitation |

### Channels & Messages

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/organizations/{org_id}/channels` | List channels |
| POST | `/api/organizations/{org_id}/channels` | Create a channel |
| DELETE | `/api/organizations/{org_id}/channels/{channel_id}` | Delete a channel |
| GET | `/api/organizations/{org_id}/channels/{channel_id}/messages` | Retrieve message history |
| POST | `/api/organizations/{org_id}/channels/{channel_id}/messages` | Send a message |

### WebSocket

```text
/ws/organizations/{org_id}/channels/{channel_id}?token={JWT}
```

Provides authenticated, channel-specific real-time messaging.

### Utility Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/` | API status |
| GET | `/health` | API and database health check |
| GET | `/docs` | Interactive Swagger API documentation |

---

## Screenshots

Screenshots and the deployed application preview will be added after deployment.

<!-- Add screenshots here after deployment. -->

Suggested screenshots:
- Workspace dashboard
- Real-time channel messaging
- Members and invitation management
- Workspace settings and ownership transfer

---

## Local Setup & Installation

### Prerequisites

- Python 3.10+
- Node.js 18+
- PostgreSQL 14+

### 1. Clone the repository

```bash
git clone https://github.com/Aryanjx/WorkNest.git
cd WorkNest
```

### 2. Configure PostgreSQL

Create a database named `worknest` using pgAdmin 4 or PostgreSQL.

### 3. Backend Setup

```powershell
cd backend

python -m venv .venv

.\.venv\Scripts\Activate.ps1

pip install -r requirements.txt

Copy-Item .env.example .env
```

Configure `backend/.env`:

```env
DATABASE_URL=postgresql+psycopg://postgres:YOUR_PASSWORD@localhost:5432/worknest
SECRET_KEY=YOUR_LONG_RANDOM_SECRET_KEY
ACCESS_TOKEN_MINUTES=1440
ENVIRONMENT=development
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

Start the backend:

```powershell
uvicorn main:app --reload
```

Backend: `http://127.0.0.1:8000`

API documentation: `http://127.0.0.1:8000/docs`

### 4. Frontend Setup

Open a second terminal:

```powershell
cd frontend

npm install

npm run dev
```

Frontend: `http://localhost:5173`

For a different backend URL, create `frontend/.env`:

```env
VITE_API_URL=http://127.0.0.1:8000
```

---

## Security & Engineering Notes

- Passwords are hashed using Argon2 rather than stored as plaintext.
- Protected REST endpoints use JWT authentication.
- Workspace operations verify user membership and permissions.
- Invitation tokens are email-bound, single-use and expire after seven days.
- Workspace deletion explicitly removes associated messages, channels, invitations and memberships.
- Ownership transfer updates the previous and new owner's roles.
- The WebSocket connection manager currently operates in a single backend process.
- Tenant isolation is enforced at the application layer; PostgreSQL Row-Level Security is not configured.
- The MVP uses SQLAlchemy `create_all()` for table creation. Alembic migrations are not yet configured.

For production deployment, configure HTTPS/WSS, trusted CORS origins, secure environment variables, automated tests, monitoring and appropriate database backups.

---

## Project

**GitHub:** https://github.com/Aryanjx/WorkNest



