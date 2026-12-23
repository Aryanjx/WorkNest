import re, secrets
from datetime import datetime, timedelta, timezone
from fastapi import FastAPI, Depends, HTTPException, status, Header, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from database import Base, engine, get_db, SessionLocal
from models import User, Organization, Membership, Channel, Message, Invitation
from schemas import RegisterIn, LoginIn, OrganizationIn, ChannelIn, MessageIn, InviteIn, AcceptInviteIn
from security import hash_password, verify_password, create_access_token, decode_access_token

Base.metadata.create_all(bind=engine)
app = FastAPI(title="WorkNest API", version="1.0.0", description="Multi-tenant team collaboration API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True, allow_methods=["*"], allow_headers=["*"],
)

def user_from_token(token: str, db: Session):
    user_id = decode_access_token(token)
    user = db.get(User, user_id) if user_id else None
    if not user:
        raise HTTPException(status_code=401, detail="Invalid or expired authentication token")
    return user

def get_current_user(authorization: str | None = Header(default=None), db: Session = Depends(get_db)):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Bearer token required")
    return user_from_token(authorization.split(" ", 1)[1], db)

def get_membership(db: Session, user_id: int, org_id: int):
    membership = db.scalar(select(Membership).where(
        Membership.user_id == user_id, Membership.organization_id == org_id
    ))
    if not membership:
        raise HTTPException(status_code=404, detail="Workspace not found")
    return membership

def require_admin(membership: Membership):
    if membership.role not in ("OWNER", "ADMIN"):
        raise HTTPException(status_code=403, detail="Owner or Admin permission required")

def slugify(value: str):
    base = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-") or "workspace"
    return f"{base}-{secrets.token_hex(3)}"

@app.get("/")
def home():
    return {"name": "WorkNest API", "status": "running", "docs": "/docs"}

@app.get("/health")
def health():
    try:
        with engine.connect() as conn:
            conn.exec_driver_sql("SELECT 1")
        return {"status": "healthy", "database": "connected"}
    except Exception:
        raise HTTPException(status_code=503, detail="Database unavailable")

@app.post("/api/auth/register", status_code=201)
def register(payload: RegisterIn, db: Session = Depends(get_db)):
    email = payload.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status_code=409, detail="Email already registered")
    user = User(name=payload.name.strip(), email=email, password_hash=hash_password(payload.password))
    db.add(user)
    db.commit()
    db.refresh(user)
    return {"access_token": create_access_token(user.id), "token_type": "bearer",
            "user": {"id": user.id, "name": user.name, "email": user.email}}

@app.post("/api/auth/login")
def login(payload: LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == payload.email.lower()))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    return {"access_token": create_access_token(user.id), "token_type": "bearer",
            "user": {"id": user.id, "name": user.name, "email": user.email}}

@app.get("/api/auth/me")
def me(user: User = Depends(get_current_user)):
    return {"id": user.id, "name": user.name, "email": user.email}

@app.get("/api/organizations")
def list_organizations(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(Organization, Membership.role).join(Membership).where(
        Membership.user_id == user.id
    )).all()
    return [{"id": org.id, "name": org.name, "slug": org.slug, "role": role} for org, role in rows]

@app.post("/api/organizations", status_code=201)
def create_organization(payload: OrganizationIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    org = Organization(name=payload.name.strip(), slug=slugify(payload.name))
    db.add(org)
    db.flush()
    db.add(Membership(user_id=user.id, organization_id=org.id, role="OWNER"))
    db.add(Channel(organization_id=org.id, name="general", description="General team discussion"))
    db.commit()
    db.refresh(org)
    return {"id": org.id, "name": org.name, "slug": org.slug, "role": "OWNER"}

@app.get("/api/organizations/{org_id}/members")
def list_members(org_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    get_membership(db, user.id, org_id)
    rows = db.execute(select(User.id, User.name, User.email, Membership.role)
        .join(Membership, Membership.user_id == User.id)
        .where(Membership.organization_id == org_id)).all()
    return [{"id": r.id, "name": r.name, "email": r.email, "role": r.role} for r in rows]

@app.patch("/api/organizations/{org_id}/members/{member_user_id}")
def update_member_role(org_id: int, member_user_id: int, role: str,
                       user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    actor = get_membership(db, user.id, org_id)
    require_admin(actor)
    if actor.role != "OWNER":
        raise HTTPException(status_code=403, detail="Only the Owner can change roles")
    if role not in ("ADMIN", "MEMBER"):
        raise HTTPException(status_code=400, detail="Role must be ADMIN or MEMBER")
    target = get_membership(db, member_user_id, org_id)
    if target.role == "OWNER":
        raise HTTPException(status_code=400, detail="Owner role cannot be changed")
    target.role = role
    db.commit()
    return {"message": "Role updated", "role": target.role}

@app.delete("/api/organizations/{org_id}/members/{member_user_id}")
def remove_member(org_id: int, member_user_id: int,
                  user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    actor = get_membership(db, user.id, org_id)
    require_admin(actor)
    target = get_membership(db, member_user_id, org_id)
    if target.role == "OWNER":
        raise HTTPException(status_code=400, detail="Owner cannot be removed")
    if actor.role == "ADMIN" and target.role == "ADMIN":
        raise HTTPException(status_code=403, detail="Admins cannot remove another Admin")
    db.delete(target)
    db.commit()
    return {"message": "Member removed"}

@app.get("/api/organizations/{org_id}/channels")
def list_channels(org_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    get_membership(db, user.id, org_id)
    channels = db.scalars(select(Channel).where(Channel.organization_id == org_id).order_by(Channel.name)).all()
    return [{"id": c.id, "name": c.name, "description": c.description} for c in channels]

@app.post("/api/organizations/{org_id}/channels", status_code=201)
def create_channel(org_id: int, payload: ChannelIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    membership = get_membership(db, user.id, org_id)
    require_admin(membership)
    channel = Channel(organization_id=org_id, name=payload.name.strip().lower().replace(" ", "-"),
                      description=payload.description)
    db.add(channel)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Channel already exists")
    db.refresh(channel)
    return {"id": channel.id, "name": channel.name, "description": channel.description}

@app.delete("/api/organizations/{org_id}/channels/{channel_id}")
def delete_channel(org_id: int, channel_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    membership = get_membership(db, user.id, org_id)
    require_admin(membership)
    channel = db.scalar(select(Channel).where(Channel.id == channel_id, Channel.organization_id == org_id))
    if not channel:
        raise HTTPException(status_code=404, detail="Channel not found")
    if channel.name == "general":
        raise HTTPException(status_code=400, detail="The general channel cannot be deleted")
    db.delete(channel)
    db.commit()
    return {"message": "Channel deleted"}

def message_dict(message: Message):
    return {"id": message.id, "channel_id": message.channel_id, "user_id": message.user_id,
            "author": message.author.name, "content": message.content,
            "created_at": message.created_at.isoformat()}

@app.get("/api/organizations/{org_id}/channels/{channel_id}/messages")
def list_messages(org_id: int, channel_id: int, limit: int = 100,
                  user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    get_membership(db, user.id, org_id)
    channel = db.scalar(select(Channel).where(Channel.id == channel_id, Channel.organization_id == org_id))
    if not channel:
        raise HTTPException(status_code=404, detail="Channel not found")
    limit = max(1, min(limit, 200))
    messages = db.scalars(select(Message).where(
        Message.organization_id == org_id, Message.channel_id == channel_id
    ).order_by(Message.created_at.desc()).limit(limit)).all()
    return [message_dict(m) for m in reversed(messages)]

@app.post("/api/organizations/{org_id}/channels/{channel_id}/messages", status_code=201)
def send_message(org_id: int, channel_id: int, payload: MessageIn,
                 user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    get_membership(db, user.id, org_id)
    channel = db.scalar(select(Channel).where(Channel.id == channel_id, Channel.organization_id == org_id))
    if not channel:
        raise HTTPException(status_code=404, detail="Channel not found")
    message = Message(organization_id=org_id, channel_id=channel_id, user_id=user.id,
                      content=payload.content.strip())
    db.add(message)
    db.commit()
    db.refresh(message)
    return message_dict(message)

@app.post("/api/organizations/{org_id}/invitations", status_code=201)
def create_invitation(org_id: int, payload: InviteIn,
                      user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    membership = get_membership(db, user.id, org_id)
    require_admin(membership)
    if payload.role not in ("ADMIN", "MEMBER"):
        raise HTTPException(status_code=400, detail="Invitation role must be ADMIN or MEMBER")
    token = secrets.token_urlsafe(32)
    invite = Invitation(organization_id=org_id, email=payload.email.lower(), token=token,
                        role=payload.role, created_by=user.id,
                        expires_at=datetime.now(timezone.utc) + timedelta(days=7))
    db.add(invite)
    db.commit()
    return {"message": "Invitation created", "token": token, "expires_at": invite.expires_at.isoformat()}

@app.post("/api/invitations/accept")
def accept_invitation(payload: AcceptInviteIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    invite = db.scalar(select(Invitation).where(Invitation.token == payload.token))
    now = datetime.now(timezone.utc)
    if not invite or invite.accepted_at or invite.expires_at < now:
        raise HTTPException(status_code=400, detail="Invitation is invalid, expired, or already used")
    if invite.email.lower() != user.email.lower():
        raise HTTPException(status_code=403, detail="Sign in with the email address invited")
    existing = db.scalar(select(Membership).where(
        Membership.user_id == user.id, Membership.organization_id == invite.organization_id))
    if existing:
        raise HTTPException(status_code=409, detail="Already a workspace member")
    db.add(Membership(user_id=user.id, organization_id=invite.organization_id, role=invite.role))
    invite.accepted_at = now
    db.commit()
    return {"message": "Joined workspace", "organization_id": invite.organization_id}

@app.websocket("/ws/organizations/{org_id}/channels/{channel_id}")
async def channel_socket(websocket: WebSocket, org_id: int, channel_id: int, token: str):
    db = SessionLocal()
    user_id = decode_access_token(token)
    user = db.get(User, user_id) if user_id else None
    membership = db.scalar(select(Membership).where(
        Membership.user_id == user_id, Membership.organization_id == org_id
    )) if user else None
    channel = db.scalar(select(Channel).where(
        Channel.id == channel_id, Channel.organization_id == org_id
    )) if membership else None
    if not user or not membership or not channel:
        await websocket.close(code=1008)
        db.close()
        return
    await websocket.accept()
    try:
        while True:
            content = (await websocket.receive_text()).strip()
            if not content or len(content) > 5000:
                continue
            message = Message(organization_id=org_id, channel_id=channel_id,
                              user_id=user.id, content=content)
            db.add(message)
            db.commit()
            db.refresh(message)
            await websocket.send_json(message_dict(message))
    except WebSocketDisconnect:
        pass
    finally:
        db.close()
