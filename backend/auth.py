from base64 import b64decode
import re
from hashlib import scrypt
from hmac import compare_digest
from io import BytesIO
from secrets import token_bytes
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request, Response
from PIL import Image, ImageOps
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from backend.config import DEMO_MODE
from backend.db import connect

router = APIRouter()

DEMO_LOGINS = {"sasha", "mira" , "aki", "kris"}

class Login(BaseModel):
    name: str = ""
    login: str = ""
    password: str | None = None


class Avatar(BaseModel):
    color: Literal["lilac", "mint", "peach", "sky", "rose", "lemon", "berry"] = "lilac"
    face: Literal["smile", "wink", "wow", "cool", "hearts", "sleepy"] = "smile"
    accessory: Literal[
        "none", "cap", "crown", "flower", "headphones", "sparkle", "bow", "party"
    ] = "none"
    background: Literal["plain", "clouds", "night", "confetti"] = "plain"


class Profile(BaseModel):
    name: str = Field(max_length=40)
    avatar: Avatar
    photo: str | None = Field(default=None, max_length=350_000)
    remove_photo: bool = False


class Registration(BaseModel):
    name: str
    login: str
    password: str
    avatar: Avatar | None = None


def login_demo(conn, name):
    if not DEMO_MODE:
        raise HTTPException(403, "Гостевой вход отключён.")

    login_key = name.strip().lower()
    if not 1 <= len(login_key) <= 40:
        raise HTTPException(422, "Введите имя от 1 до 40 символов.")
    if login_key not in DEMO_LOGINS:
        raise HTTPException(403, "Демо-вход доступен только для тестовых аккаунтов.")

    row = conn.execute(
        "SELECT id, name, avatar FROM users WHERE demo_login = %s",
        (login_key,),
    ).fetchone()

    if row is None:
        raise HTTPException(404, "Тестовый демо-аккаунт не найден.")

    return row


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
    with connect() as conn:
        user = current_user(conn, request)
        saved = save_profile(conn, user["id"], None, data.model_dump(), None, False)
    return {"avatar": saved["avatar"]}


def read_photo(encoded):
    try:
        source = BytesIO(b64decode(encoded, validate=True))
        with Image.open(source, formats=["JPEG", "PNG"]) as image:
            if max(image.size) > 1024:
                raise ValueError("Слишком большой размер изображения.")
            photo = ImageOps.fit(ImageOps.exif_transpose(image).convert("RGB"), (320, 320))
            buffer = BytesIO()
            photo.save(buffer, format="JPEG", quality=85)
            return buffer.getvalue()
    except (ValueError, OSError, Image.DecompressionBombError):
        raise HTTPException(422, "Выберите корректную фотографию JPEG или PNG.")


def save_profile(conn, user_id, name, avatar, photo, remove_photo):
    row = conn.execute(
        "SELECT name, avatar FROM users WHERE id = %s FOR UPDATE",
        (user_id,),
    ).fetchone()
    photo_id = (row[1] or {}).get("photo_id")
    if photo is not None:
        avatar["photo_id"] = uuid4().hex
    elif photo_id and not remove_photo:
        avatar["photo_id"] = photo_id

    updated = conn.execute(
        """UPDATE users
           SET name = %s, avatar = %s,
               avatar_photo = CASE WHEN %s THEN %s ELSE avatar_photo END
           WHERE id = %s RETURNING id, name, avatar""",
        (name if name is not None else row[0], Jsonb(avatar),
         photo is not None or remove_photo, photo, user_id),
    ).fetchone()
    return user_info(updated)


@router.put("/api/profile")
def api_edit_profile(data: Profile, request: Request):
    name = data.name.strip()
    if not name or "\0" in name:
        raise HTTPException(422, "Введите никнейм от 1 до 40 символов.")
    if data.photo is not None and data.remove_photo:
        raise HTTPException(422, "Выберите одно действие с фотографией.")

    with connect() as conn:
        user = current_user(conn, request)
        photo = read_photo(data.photo) if data.photo is not None else None
        saved = save_profile(conn, user["id"], name, data.avatar.model_dump(), photo, data.remove_photo)
    return {"user": saved}


@router.get("/api/profile/photo/{photo_id}")
def api_profile_photo(photo_id: str):
    if not re.fullmatch(r"[a-f0-9]{32}", photo_id):
        raise HTTPException(404, "Фотография не найдена.")
    with connect() as conn:
        row = conn.execute(
            "SELECT avatar_photo FROM users WHERE avatar->>'photo_id' = %s",
            (photo_id,),
        ).fetchone()
    if row is None or row[0] is None:
        raise HTTPException(404, "Фотография не найдена.")
    return Response(row[0], media_type="image/jpeg", headers={
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
    })
