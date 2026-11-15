# Worknest 🚀

**A Multi-Tenant SaaS Collaboration Platform**

Worknest is a Slack-inspired team collaboration platform designed to help multiple organizations manage their teams, communicate, and work together in isolated, secure workspaces.

The project focuses on implementing production-oriented backend concepts such as **multi-tenancy, tenant data isolation, role-based access control (RBAC), and subscription-based billing**.

## 🎯 Project Goals

- Build a secure multi-tenant SaaS architecture.
- Ensure organizations can access only their own data.
- Implement role-based permissions for organization members.
- Provide team collaboration through channels and messaging.
- Integrate subscription management using Stripe.
- Handle Stripe webhooks reliably.

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| Backend | Python, FastAPI |
| Database | PostgreSQL |
| ORM | SQLAlchemy |
| Database Driver | Psycopg |
| Frontend (Planned) | React, TypeScript |
| Styling (Planned) | Tailwind CSS |
| Authentication (Planned) | JWT |
| Payments (Planned) | Stripe |
| Version Control | Git, GitHub |

## ✨ Planned Features

### 1. Multi-Tenancy
- Multiple organizations on a shared platform.
- Separate workspaces for each organization.
- Strict tenant-level data isolation.

### 2. Authentication & Authorization
- User registration and login.
- JWT-based authentication.
- Role-Based Access Control (RBAC).
- Organization-specific roles: Owner, Admin, and Member.

### 3. Team Collaboration
- Organization workspaces.
- Channels and messaging.
- Team member management.
- Invitations to join organizations.

### 4. Subscription & Billing
- Stripe subscription integration.
- Subscription plans and billing management.
- Stripe webhook handling.
- Subscription-based feature access.

## 🏗️ Architecture Overview

```text
                 Worknest
                    |
          +---------+---------+
          |                   |
       Frontend             Backend
      (React)              (FastAPI)
                              |
                    Authentication & RBAC
                              |
                    Multi-Tenant Logic
                              |
                         PostgreSQL
                              |
                     Stripe Integration
```

## 📂 Project Structure

```text
worknest/
│
├── .venv/                 # Python virtual environment
├── .env                   # Environment variables (not committed)
├── .gitignore
├── main.py                # FastAPI application entry point
├── database.py            # Database connection configuration
└── README.md
```

## 🚀 Getting Started

### Prerequisites

- Python 3.10+
- PostgreSQL
- Git

### 1. Clone the repository

```bash
git clone https://github.com/Aryanjx/WorkNest.git
cd WorkNest
```

### 2. Create a virtual environment

```bash
python -m venv .venv
```

### 3. Activate the environment

**Windows PowerShell:**

```powershell
.\.venv\Scripts\Activate.ps1
```

### 4. Install dependencies

```bash
pip install fastapi uvicorn sqlalchemy psycopg[binary] python-dotenv pydantic-settings
```

### 5. Configure environment variables

Create a `.env` file in the project root:

```env
DATABASE_URL=postgresql+psycopg://postgres:YOUR_PASSWORD@localhost:5432/worknest
```

Replace `YOUR_PASSWORD` with your PostgreSQL password.

**Important:** Never commit your `.env` file or expose database credentials.

### 6. Run the backend

```bash
uvicorn main:app --reload
```

The API will be available at:

```text
http://127.0.0.1:8000
```

### 7. Explore the API

- API root: `http://127.0.0.1:8000/`
- Health check: `http://127.0.0.1:8000/health`
- Interactive API documentation: `http://127.0.0.1:8000/docs`

## 🔐 Core Engineering Focus

Worknest is being developed with emphasis on:

- **Tenant Isolation:** Preventing unauthorized cross-organization data access.
- **RBAC:** Enforcing permissions based on membership roles.
- **Secure Authentication:** Protecting API endpoints and user sessions.
- **Webhook Reliability:** Handling duplicate and out-of-order payment events safely.
- **Scalability:** Designing the backend for multiple organizations and growing workloads.

## 👨‍💻 Author

**Aryanjx**

GitHub: [@Aryanjx](https://github.com/Aryanjx)

---

*Building Worknest step by step while exploring real-world SaaS architecture and backend engineering.*
