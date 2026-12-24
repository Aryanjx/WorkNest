
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Dict, Set, Tuple

from fastapi import (
    Depends,
    FastAPI,
    Header,
    HTTPException,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from database import Base, SessionLocal, engine, get_db
from models import Channel, Invitation, Membership, Message, Organization, User
from schemas import (
    AcceptInviteIn,
    ChannelIn,
    InviteIn,
    LoginIn,
    MessageIn,
    OrganizationIn,
    RegisterIn,
)
from security import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)

# MVP database initialization.
# Use Alembic migrations before making production schema changes.
Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="WorkNest API",
    version="1.1.0",
    description="Multi-tenant team collaboration API",
)

cors_origins = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ConnectionManager:
    """Manage active WebSocket connections by organization and channel."""

    def __init__(self):
        self.rooms: Dict[Tuple[int, int], Set[WebSocket]] = {}

    async def connect(self, websocket: WebSocket, room: Tuple[int, int]):
        await websocket.accept()
        self.rooms.setdefault(room, set()).add(websocket)

    def disconnect(self, websocket: WebSocket, room: Tuple[int, int]):
        connections = self.rooms.get(room)

        if connections:
            connections.discard(websocket)

            if not connections:
                self.rooms.pop(room, None)

    async def broadcast(self, room: Tuple[int, int], payload: dict):
        connections = list(self.rooms.get(room, set()))
        stale_connections = []

        for connection in connections:
            try:
                await connection.send_json(payload)
            except Exception:
                stale_connections.append(connection)

        for connection in stale_connections:
            self.disconnect(connection, room)


manager = ConnectionManager()


def user_from_token(token: str, db: Session):
    user_id = decode_access_token(token)
    user = db.get(User, user_id) if user_id else None

    if not user:
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired authentication token",
        )

    return user


def get_current_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=401,
            detail="Bearer token required",
        )

    token = authorization.split(" ", 1)[1]
    return user_from_token(token, db)


def get_membership(db: Session, user_id: int, org_id: int):
    membership = db.scalar(
        select(Membership).where(
            Membership.user_id == user_id,
            Membership.organization_id == org_id,
        )
    )

    if not membership:
        raise HTTPException(
            status_code=404,
            detail="Workspace not found",
        )

    return membership


def require_admin(membership: Membership):
    if membership.role not in ("OWNER", "ADMIN"):
        raise HTTPException(
            status_code=403,
            detail="Owner or Admin permission required",
        )


def slugify(value: str):
    base = re.sub(
        r"[^a-z0-9]+",
        "-",
        value.lower(),
    ).strip("-") or "workspace"

    return f"{base}-{secrets.token_hex(3)}"


def message_dict(message: Message):
    return {
        "id": message.id,
        "channel_id": message.channel_id,
        "user_id": message.user_id,
        "author": message.author.name,
        "content": message.content,
        "created_at": message.created_at.isoformat(),
    }


@app.get("/")
def home():
    return {
        "name": "WorkNest API",
        "status": "running",
        "docs": "/docs",
    }


@app.get("/health")
def health():
    try:
        with engine.connect() as conn:
            conn.exec_driver_sql("SELECT 1")

        return {
            "status": "healthy",
            "database": "connected",
        }

    except Exception:
        raise HTTPException(
            status_code=503,
            detail="Database unavailable",
        )


# ---------------- AUTHENTICATION ----------------

@app.post("/api/auth/register", status_code=201)
def register(
    payload: RegisterIn,
    db: Session = Depends(get_db),
):
    email = str(payload.email).lower()

    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(
            status_code=409,
            detail="Email already registered",
        )

    user = User(
        name=payload.name.strip(),
        email=email,
        password_hash=hash_password(payload.password),
    )

    db.add(user)

    try:
        db.commit()

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Email already registered",
        )

    db.refresh(user)

    return {
        "access_token": create_access_token(user.id),
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
        },
    }


@app.post("/api/auth/login")
def login(
    payload: LoginIn,
    db: Session = Depends(get_db),
):
    email = str(payload.email).lower()

    user = db.scalar(
        select(User).where(User.email == email)
    )

    if not user or not verify_password(
        payload.password,
        user.password_hash,
    ):
        raise HTTPException(
            status_code=401,
            detail="Incorrect email or password",
        )

    return {
        "access_token": create_access_token(user.id),
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
        },
    }


@app.get("/api/auth/me")
def me(user: User = Depends(get_current_user)):
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
    }


# ---------------- WORKSPACES ----------------

@app.get("/api/organizations")
def list_organizations(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        select(Organization, Membership.role)
        .join(Membership)
        .where(Membership.user_id == user.id)
        .order_by(Organization.name)
    ).all()

    return [
        {
            "id": org.id,
            "name": org.name,
            "slug": org.slug,
            "role": role,
        }
        for org, role in rows
    ]


@app.post("/api/organizations", status_code=201)
def create_organization(
    payload: OrganizationIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    org = Organization(
        name=payload.name.strip(),
        slug=slugify(payload.name),
    )

    db.add(org)
    db.flush()

    db.add(
        Membership(
            user_id=user.id,
            organization_id=org.id,
            role="OWNER",
        )
    )

    db.add(
        Channel(
            organization_id=org.id,
            name="general",
            description="General team discussion",
        )
    )

    db.commit()
    db.refresh(org)

    return {
        "id": org.id,
        "name": org.name,
        "slug": org.slug,
        "role": "OWNER",
    }


# ---------------- MEMBER MANAGEMENT ----------------


@app.post("/api/organizations/{org_id}/transfer-ownership")
def transfer_ownership(
    org_id: int,
    member_user_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    actor = get_membership(db, user.id, org_id)

    if actor.role != "OWNER":
        raise HTTPException(
            status_code=403,
            detail="Only the Owner can transfer ownership",
        )

    target = get_membership(db, member_user_id, org_id)

    if target.user_id == user.id:
        raise HTTPException(
            status_code=400,
            detail="You are already the Owner",
        )

    if target.role != "ADMIN":
        raise HTTPException(
            status_code=400,
            detail="Ownership can only be transferred to an Admin",
        )

    # Transfer ownership in one database transaction.
    actor.role = "ADMIN"
    target.role = "OWNER"
    db.commit()

    return {
        "message": "Ownership transferred successfully",
        "new_owner_id": target.user_id,
    }


@app.delete("/api/organizations/{org_id}/leave")
def leave_workspace(
    org_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = get_membership(db, user.id, org_id)

    if membership.role == "OWNER":
        raise HTTPException(
            status_code=400,
            detail="Transfer ownership before leaving this workspace",
        )

    db.delete(membership)
    db.commit()

    return {"message": "You left the workspace successfully"}


@app.delete("/api/organizations/{org_id}")
def delete_workspace(
    org_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = get_membership(db, user.id, org_id)

    if membership.role != "OWNER":
        raise HTTPException(
            status_code=403,
            detail="Only the Owner can delete a workspace",
        )

    # Delete dependent records first to respect foreign keys.
    db.execute(
        delete(Message).where(Message.organization_id == org_id)
    )
    db.execute(
        delete(Channel).where(Channel.organization_id == org_id)
    )
    db.execute(
        delete(Invitation).where(Invitation.organization_id == org_id)
    )
    db.execute(
        delete(Membership).where(Membership.organization_id == org_id)
    )

    organization = db.get(Organization, org_id)
    db.delete(organization)
    db.commit()

    return {"message": "Workspace permanently deleted"}

@app.get("/api/organizations/{org_id}/members")
def list_members(
    org_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    get_membership(db, user.id, org_id)

    rows = db.execute(
        select(
            User.id,
            User.name,
            User.email,
            Membership.role,
        )
        .join(
            Membership,
            Membership.user_id == User.id,
        )
        .where(Membership.organization_id == org_id)
        .order_by(Membership.role, User.name)
    ).all()

    return [
        {
            "id": row.id,
            "name": row.name,
            "email": row.email,
            "role": row.role,
        }
        for row in rows
    ]


@app.patch("/api/organizations/{org_id}/members/{member_user_id}")
def update_member_role(
    org_id: int,
    member_user_id: int,
    role: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    actor = get_membership(db, user.id, org_id)

    if actor.role != "OWNER":
        raise HTTPException(
            status_code=403,
            detail="Only the Owner can change member roles",
        )

    normalized_role = role.strip().upper()

    if normalized_role not in ("ADMIN", "MEMBER"):
        raise HTTPException(
            status_code=400,
            detail="Role must be ADMIN or MEMBER",
        )

    target = get_membership(
        db,
        member_user_id,
        org_id,
    )

    if target.role == "OWNER":
        raise HTTPException(
            status_code=400,
            detail="Owner role cannot be changed",
        )

    target.role = normalized_role
    db.commit()

    return {
        "message": "Role updated",
        "role": target.role,
    }


@app.delete("/api/organizations/{org_id}/members/{member_user_id}")
def remove_member(
    org_id: int,
    member_user_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    actor = get_membership(db, user.id, org_id)
    require_admin(actor)

    target = get_membership(
        db,
        member_user_id,
        org_id,
    )

    if target.role == "OWNER":
        raise HTTPException(
            status_code=400,
            detail="Owner cannot be removed",
        )

    if actor.role == "ADMIN" and target.role == "ADMIN":
        raise HTTPException(
            status_code=403,
            detail="Admins cannot remove another Admin",
        )

    if target.user_id == user.id:
        raise HTTPException(
            status_code=400,
            detail="Use a different account to remove this member",
        )

    db.delete(target)
    db.commit()

    return {"message": "Member removed"}


# ---------------- CHANNELS ----------------

@app.get("/api/organizations/{org_id}/channels")
def list_channels(
    org_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    get_membership(db, user.id, org_id)

    channels = db.scalars(
        select(Channel)
        .where(Channel.organization_id == org_id)
        .order_by(Channel.name)
    ).all()

    return [
        {
            "id": channel.id,
            "name": channel.name,
            "description": channel.description,
        }
        for channel in channels
    ]


@app.post("/api/organizations/{org_id}/channels", status_code=201)
def create_channel(
    org_id: int,
    payload: ChannelIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = get_membership(
        db,
        user.id,
        org_id,
    )

    require_admin(membership)

    channel_name = re.sub(
        r"\s+",
        "-",
        payload.name.strip().lower(),
    )

    channel = Channel(
        organization_id=org_id,
        name=channel_name,
        description=payload.description,
    )

    db.add(channel)

    try:
        db.commit()

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Channel already exists",
        )

    db.refresh(channel)

    return {
        "id": channel.id,
        "name": channel.name,
        "description": channel.description,
    }


@app.delete("/api/organizations/{org_id}/channels/{channel_id}")
def delete_channel(
    org_id: int,
    channel_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = get_membership(
        db,
        user.id,
        org_id,
    )

    require_admin(membership)

    channel = db.scalar(
        select(Channel).where(
            Channel.id == channel_id,
            Channel.organization_id == org_id,
        )
    )

    if not channel:
        raise HTTPException(
            status_code=404,
            detail="Channel not found",
        )

    if channel.name == "general":
        raise HTTPException(
            status_code=400,
            detail="The general channel cannot be deleted",
        )

    db.delete(channel)
    db.commit()

    return {"message": "Channel deleted"}


# ---------------- MESSAGES ----------------

@app.get(
    "/api/organizations/{org_id}/channels/{channel_id}/messages"
)
def list_messages(
    org_id: int,
    channel_id: int,
    limit: int = 100,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    get_membership(db, user.id, org_id)

    channel = db.scalar(
        select(Channel).where(
            Channel.id == channel_id,
            Channel.organization_id == org_id,
        )
    )

    if not channel:
        raise HTTPException(
            status_code=404,
            detail="Channel not found",
        )

    safe_limit = max(1, min(limit, 200))

    messages = db.scalars(
        select(Message)
        .where(
            Message.organization_id == org_id,
            Message.channel_id == channel_id,
        )
        .order_by(Message.created_at.desc())
        .limit(safe_limit)
    ).all()

    return [
        message_dict(message)
        for message in reversed(messages)
    ]


@app.post(
    "/api/organizations/{org_id}/channels/{channel_id}/messages",
    status_code=201,
)
async def send_message(
    org_id: int,
    channel_id: int,
    payload: MessageIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    get_membership(db, user.id, org_id)

    channel = db.scalar(
        select(Channel).where(
            Channel.id == channel_id,
            Channel.organization_id == org_id,
        )
    )

    if not channel:
        raise HTTPException(
            status_code=404,
            detail="Channel not found",
        )

    content = payload.content.strip()

    if not content:
        raise HTTPException(
            status_code=422,
            detail="Message cannot be empty",
        )

    message = Message(
        organization_id=org_id,
        channel_id=channel_id,
        user_id=user.id,
        content=content,
    )

    db.add(message)
    db.commit()
    db.refresh(message)

    result = message_dict(message)

    await manager.broadcast(
        (org_id, channel_id),
        result,
    )

    return result


# ---------------- INVITATIONS ----------------

@app.post(
    "/api/organizations/{org_id}/invitations",
    status_code=201,
)
def create_invitation(
    org_id: int,
    payload: InviteIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = get_membership(
        db,
        user.id,
        org_id,
    )

    require_admin(membership)

    role = payload.role.strip().upper()

    if role not in ("ADMIN", "MEMBER"):
        raise HTTPException(
            status_code=400,
            detail="Invitation role must be ADMIN or MEMBER",
        )

    email = str(payload.email).lower()

    existing_user = db.scalar(
        select(User).where(User.email == email)
    )

    if existing_user and db.scalar(
        select(Membership).where(
            Membership.user_id == existing_user.id,
            Membership.organization_id == org_id,
        )
    ):
        raise HTTPException(
            status_code=409,
            detail="This user is already a workspace member",
        )

    token = secrets.token_urlsafe(32)

    expires_at = (
        datetime.now(timezone.utc)
        + timedelta(days=7)
    )

    invite = Invitation(
        organization_id=org_id,
        email=email,
        token=token,
        role=role,
        created_by=user.id,
        expires_at=expires_at,
    )

    db.add(invite)
    db.commit()

    return {
        "message": "Invitation created",
        "token": token,
        "email": email,
        "role": role,
        "expires_at": expires_at.isoformat(),
    }


@app.post("/api/invitations/accept")
def accept_invitation(
    payload: AcceptInviteIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    invite = db.scalar(
        select(Invitation).where(
            Invitation.token == payload.token
        )
    )

    now = datetime.now(timezone.utc)

    if not invite or invite.accepted_at:
        raise HTTPException(
            status_code=400,
            detail="Invitation is invalid or already used",
        )

    expires_at = invite.expires_at

    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(
            tzinfo=timezone.utc
        )

    if expires_at < now:
        raise HTTPException(
            status_code=400,
            detail="Invitation has expired",
        )

    if invite.email.lower() != user.email.lower():
        raise HTTPException(
            status_code=403,
            detail="Sign in with the email address invited",
        )

    existing = db.scalar(
        select(Membership).where(
            Membership.user_id == user.id,
            Membership.organization_id == invite.organization_id,
        )
    )

    if existing:
        raise HTTPException(
            status_code=409,
            detail="Already a workspace member",
        )

    db.add(
        Membership(
            user_id=user.id,
            organization_id=invite.organization_id,
            role=invite.role,
        )
    )

    invite.accepted_at = now
    db.commit()

    organization = db.get(
        Organization,
        invite.organization_id,
    )

    return {
        "message": "Joined workspace",
        "organization_id": invite.organization_id,
        "organization_name": (
            organization.name
            if organization
            else "Workspace"
        ),
    }


# ---------------- REAL-TIME WEBSOCKETS ----------------

@app.websocket(
    "/ws/organizations/{org_id}/channels/{channel_id}"
)
async def channel_socket(
    websocket: WebSocket,
    org_id: int,
    channel_id: int,
    token: str,
):
    db = SessionLocal()
    room = (org_id, channel_id)

    try:
        user_id = decode_access_token(token)

        user = (
            db.get(User, user_id)
            if user_id
            else None
        )

        membership = (
            db.scalar(
                select(Membership).where(
                    Membership.user_id == user_id,
                    Membership.organization_id == org_id,
                )
            )
            if user
            else None
        )

        channel = (
            db.scalar(
                select(Channel).where(
                    Channel.id == channel_id,
                    Channel.organization_id == org_id,
                )
            )
            if membership
            else None
        )

        if not user or not membership or not channel:
            await websocket.close(code=1008)
            return

        await manager.connect(websocket, room)

        while True:
            content = (
                await websocket.receive_text()
            ).strip()

            if not content or len(content) > 5000:
                continue

            message = Message(
                organization_id=org_id,
                channel_id=channel_id,
                user_id=user.id,
                content=content,
            )

            db.add(message)
            db.commit()
            db.refresh(message)

            await manager.broadcast(
                room,
                message_dict(message),
            )

    except WebSocketDisconnect:
        pass

    finally:
        manager.disconnect(websocket, room)
        db.close()
