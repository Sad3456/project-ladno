import os
import re
from hashlib import scrypt
from hmac import compare_digest
from pathlib import Path
from secrets import token_bytes
from typing import Literal
from uuid import uuid4

import psycopg
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.staticfiles import StaticFiles
from psycopg.types.json import Jsonb
from pydantic import BaseModel

import fortune
import room
import voting

app = FastAPI(title="Ладно")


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


def connect():
    try:
        return psycopg.connect(
            host="localhost",
            port=os.getenv("PGPORT", "5433"),
            dbname=os.getenv("PGDATABASE", "ladno_db"),
            user=os.getenv("PGUSER", "postgres"),
            options="-c search_path=ladno_student",
            connect_timeout=3,
        )
    except psycopg.OperationalError:
        raise HTTPException(503, "Проверьте подключение к PostgreSQL.")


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
    conn.execute("INSERT INTO sessions (token, user_id) VALUES (%s, %s)", (token, row[0]))
    return {"user": user_info(row), "access_token": token}


def password_digest(password, salt):
    return scrypt(
        password.encode("utf-8"), salt=salt, n=2**15, r=8, p=3,
        maxmem=64 * 1024 * 1024, dklen=32,
    ).hex()


@app.get("/api/health")
def health():
    with connect() as conn:
        database = conn.execute("SELECT current_database()").fetchone()[0]
        profiles = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    return {"database": database, "profiles": profiles}


@app.post("/api/auth/register", status_code=201)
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
        demo = conn.execute("SELECT 1 FROM users WHERE demo_login = %s", (login,)).fetchone()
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


@app.post("/api/auth/login")
def api_login(data: Login):
    with connect() as conn:
        if data.password is None:
            if os.getenv("LADNO_DEMO") != "1":
                raise HTTPException(403, "Гостевой вход отключён.")
            name = data.name.strip()
            if not 1 <= len(name) <= 40:
                raise HTTPException(422, "Введите имя от 1 до 40 символов.")
            row = conn.execute(
                "SELECT id, name, avatar FROM users WHERE demo_login = %s", (name.lower(),),
            ).fetchone()
            if row is None:
                row = conn.execute(
                    "INSERT INTO users (name) VALUES (%s) RETURNING id, name, avatar", (name,),
                ).fetchone()
        else:
            login = data.login.strip().lower()
            row = conn.execute(
                "SELECT id, name, avatar, password_hash FROM users WHERE login = %s", (login,),
            ).fetchone()
            if row is None or row[3] is None or not 8 <= len(data.password) <= 128:
                raise HTTPException(401, "Неверный логин или пароль.")
            salt, expected = row[3].split(":", 1)
            actual = password_digest(data.password, bytes.fromhex(salt))
            if not compare_digest(actual, expected):
                raise HTTPException(401, "Неверный логин или пароль.")
            row = row[:3]
        return make_session(conn, row)


@app.get("/api/auth/me")
def api_me(request: Request):
    with connect() as conn:
        return {"user": current_user(conn, request)}


@app.put("/api/profile/avatar")
def api_save_avatar(data: Avatar, request: Request):
    avatar = data.model_dump()
    with connect() as conn:
        user = current_user(conn, request)
        conn.execute(
            "UPDATE users SET avatar = %s WHERE id = %s",
            (Jsonb(avatar), user["id"]),
        )
    return {"avatar": avatar}


@app.get("/api/rooms")
def api_list_rooms(request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        return {"rooms": room.list_rooms(conn, user["id"])}


@app.post("/api/rooms", status_code=201)
def api_create_room(data: room.RoomCreate, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        return {"room": room.create_room(conn, data, user["id"])}


@app.post("/api/rooms/join")
def api_join_room(data: room.Join, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        return {"room": room.join_room(conn, data.code, user["id"])}


@app.get("/api/rooms/{code}")
def api_open_room(code: str, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        return {"room": room.open_room(conn, code, user["id"])}


@app.post("/api/rooms/{code}/options", status_code=201)
def api_add_option(code: str, data: room.Option, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        room.add_option(conn, code, data, user["id"])
    return {"ok": True}

@app.post("/api/rooms/{code}/messages", status_code=201)
def api_add_message(code : str, data: room.Message, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        return{"room": room.add_message(conn, code, data, user["id"])}


@app.patch("/api/rooms/{code}/options/{option_id}")
def api_edit_option(code: str, option_id: int, data: room.Option, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        room.edit_option(conn, code, option_id, data, user["id"])
    return {"ok": True}


@app.delete("/api/rooms/{code}/options/{option_id}")
def api_delete_option(code: str, option_id: int, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        room.delete_option(conn, code, option_id, user["id"])
    return {"ok": True}


@app.delete("/api/rooms/{code}/leave")
@app.delete("/api/rooms/{code}/members/{member_id}")
def api_leave_room(code: str, request: Request, member_id: int | None = None):
    with connect() as conn:
        user = current_user(conn, request)
        room.leave_room(conn, code, user["id"], member_id)
    return {"ok": True}


@app.post("/api/rooms/{code}/start")
def api_start_vote(code: str, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        current_room = room.get_room(conn, code)
        options = room.get_options(conn, current_room["code"])
        voting.start_vote(conn, current_room, user["id"], len(options))
        return {"room": room.room_view(conn, current_room, user["id"]), "message": "Этап обновлён."}


@app.post("/api/rooms/{code}/close")
def api_close_vote(code: str, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        current_room = room.get_room(conn, code)
        voting.close_vote(conn, current_room, user["id"])
        return {"room": room.room_view(conn, current_room, user["id"]), "message": "Этап обновлён."}


@app.post("/api/rooms/{code}/vote")
def api_vote(code: str, data: voting.Vote, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        current_room = room.get_room(conn, code)
        member = room.get_member(conn, current_room["code"], user["id"])
        options = room.get_options(conn, current_room["code"])
        voting.cast_vote(conn, current_room, member, options, data)
        return {"room": room.room_view(conn, current_room, user["id"]), "message": "Голос принят."}


@app.post("/api/rooms/{code}/fortune")
def api_spin_fortune(code: str, data: fortune.Spin, request: Request):
    with connect() as conn:
        user = current_user(conn, request)

        current_room = room.open_room(conn, code, user["id"])
        fortune.spin(conn, current_room, data.mode)
        return {"room": current_room}


@app.get("/api/qr/{code}")
def api_invite_qr(code: str, request: Request):
    return Response(room.invite_png(code, str(request.base_url)), media_type="image/png")


frontend = Path(__file__).resolve().parent / "frontend"
app.mount("/", StaticFiles(directory=frontend, html=True))