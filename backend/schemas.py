from pydantic import BaseModel, EmailStr, Field, ConfigDict

class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)

class LoginIn(BaseModel):
    email: EmailStr
    password: str

class OrganizationIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)

class ChannelIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: str = Field(default="", max_length=255)

class MessageIn(BaseModel):
    content: str = Field(min_length=1, max_length=5000)

class InviteIn(BaseModel):
    email: EmailStr
    role: str = "MEMBER"

class AcceptInviteIn(BaseModel):
    token: str

class UserOut(BaseModel):
    id: int
    name: str
    email: EmailStr
    model_config = ConfigDict(from_attributes=True)
