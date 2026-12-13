import re
from hashlib import scrypt
from hmac import compare_digest
from secrets import token_bytes
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import BaseModel

from backend.config import DEMO_MODE
from backend.db import connect

router = APIRouter()


class Login(BaseModel):
    name: str = ""
    login: str = ""
    password: str | None = None


class Avatar(BaseModel):
    color: Literal["lilac", "mint", "peach", "sky"] = "lilac"
    face: Literal["smile", "wink", "wow"] = "smile"
    accessory: Literal["none", "cap", "crown", "flower", "headphones"] = "none"


class Registration(BaseModel):
    name: str
    login: str
    password: str
    avatar: Avatar | None = None


def login_demo(conn, name):
    if not DEMO_MODE:
        raise HTTPException(403, "Гостевой вход отключён.")

    name = name.strip()
    if not 1 <= len(name) <= 40:
        raise HTTPException(422, "Введите имя от 1 до 40 символов.")

    row = conn.execute(
        "SELECT id, name, avatar FROM users WHERE demo_login = %s",
        (name.lower(),),
    ).fetchone()

    if row is not None:
        return row

    return conn.execute(
        "INSERT INTO users (name) VALUES (%s) RETURNING id, name, avatar",
        (name,),
    ).fetchone()


def login_with_password(conn, login, password):
    login = login.strip().lower()
    row = conn.execute(
        "SELECT id, name, avatar, password_hash FROM users WHERE login = %s",
        (login,),
    ).fetchone()

    if row is None or row[3] is None or not 8 <= len(password) <= 128:
        raise HTTPException(401, "Неверный логин или пароль.")

    salt, expected = row[3].split(":", 1)
    actual = password_digest(password, bytes.fromhex(salt))
    if not compare_digest(actual, expected):
        raise HTTPException(401, "Неверный логин или пароль.")

    return row[:3]


@router.post("/api/auth/login")
def api_login(data: Login):
    with connect() as conn:
        if data.password is None:
            row = login_demo(conn, data.name)
        else:
            row = login_with_password(conn, data.login, data.password)

        return make_session(conn, row)


def user_info(row):
    user_id, name, avatar = row
    return {"id": user_id, "display_name": name, "avatar": avatar}


def current_user(conn, request):
    token = request.headers.get("Authorization", "").removeprefix("Bearer ")
    row = conn.execute(
        """SELECT users.id, users.name, users.avatar FROM sessions
           JOIN users ON users.id = sessions.user_id
           WHERE token = %s AND expires_at > NOW()""",
        (token,),
    ).fetchone()

    if row is None:
        raise HTTPException(401, "Войдите в аккаунт.")

    return user_info(row)


def make_session(conn, row):
    token = uuid4().hex
    conn.execute(
        """INSERT INTO sessions (token, user_id, expires_at)
           VALUES (%s, %s, NOW() + INTERVAL '168 hours')""",
        (token, row[0]),
    )
    return {"user": user_info(row), "access_token": token}


def password_digest(password, salt):
    return scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**15,
        r=8,
        p=3,
        maxmem=64 * 1024 * 1024,
        dklen=32,
    ).hex()


@router.post("/api/auth/register", status_code=201)
def api_register(data: Registration):
    name = data.name.strip()
    login = data.login.strip().lower()

    if not 1 <= len(name) <= 40:
        raise HTTPException(422, "Введите имя от 1 до 40 символов.")
    if not re.fullmatch(r"[a-z0-9_]{3,24}", login):
        raise HTTPException(422, "Введите логин из 3–24 латинских букв, цифр или знаков _.")
    if not 8 <= len(data.password) <= 128:
        raise HTTPException(422, "Пароль должен содержать от 8 до 128 символов.")

    salt = token_bytes(16)
    stored = salt.hex() + ":" + password_digest(data.password, salt)

    with connect() as conn:
        demo = conn.execute(
            "SELECT 1 FROM users WHERE demo_login = %s",
            (login,),
        ).fetchone()
        if demo:
            raise HTTPException(409, "Этот логин зарезервирован для показа.")

        avatar = (data.avatar or Avatar()).model_dump()
        row = conn.execute(
            """INSERT INTO users (name, login, password_hash, avatar)
               VALUES (%s, %s, %s, %s)
               ON CONFLICT (login) DO NOTHING RETURNING id, name, avatar""",
            (name, login, stored, Jsonb(avatar)),
        ).fetchone()

        if row is None:
            raise HTTPException(409, "Этот логин уже занят.")

        return make_session(conn, row)


@router.get("/api/auth/me")
def api_me(request: Request):
    with connect() as conn:
        return {"user": current_user(conn, request)}


@router.put("/api/profile/avatar")
def api_save_avatar(data: Avatar, request: Request):
    avatar = data.model_dump()
    with connect() as conn:
        user = current_user(conn, request)
        conn.execute(
            "UPDATE users SET avatar = %s WHERE id = %s",
            (Jsonb(avatar), user["id"]),
        )

    return {"avatar": avatar}