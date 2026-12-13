from io import BytesIO
from uuid import uuid4

import qrcode
from fastapi import HTTPException
from pydantic import BaseModel
from qrcode.image.pure import PyPNGImage

from backend.room_data import get_member, get_room, room_view


class Option(BaseModel):
    title: str
    description: str = ""


class RoomCreate(Option):
    method: str = "majority"
    minutes: int = 3
    theme: str = "lilac"


class Join(BaseModel):
    code: str


class Favorite(BaseModel):
    favorite: bool


class Message(BaseModel):
    body: str


def add_message(conn, code, data, user_id):
    body = data.body.strip()
    if not 1 <= len(body) <= 500 or "\0" in body:
        raise HTTPException(422, "Введите сообщение от 1 до 500 символов.")

    room = get_room(conn, code)

    get_member(conn, room["code"], user_id)

    conn.execute(
        "INSERT INTO messages (room_code, user_id, body) VALUES (%s, %s, %s)",
        (room["code"], user_id, body),
    )
    return room_view(conn, room, user_id)


def check_title(data):
    if not data.title.strip() or len(data.title) > 120 or len(data.description) > 500:
        raise HTTPException(422, "Проверьте название и описание.")


def check_lobby(room):
    if room["state"] != "lobby":
        raise HTTPException(409, "Список вариантов и участников уже зафиксирован.")


def list_rooms(conn, user_id):
    rows = conn.execute(
        "SELECT room_code FROM members WHERE user_id = %s ORDER BY room_code",
        (user_id,),
    ).fetchall()

    items = []
    for row in rows:
        room = get_room(conn, row[0])
        items.append(room_view(conn, room, user_id, full=False))

    items.sort(key=lambda item: item["created_at"], reverse=True)
    return items


def save_favorite(conn, code, user_id, favorite):
    row = conn.execute(
        """UPDATE members SET favorite = %s
           WHERE room_code = %s AND user_id = %s
           RETURNING favorite""",
        (favorite, code.strip().upper(), user_id),
    ).fetchone()
    if row is None:
        raise HTTPException(403, "Сначала присоединитесь к комнате.")
    return row[0]


def create_room(conn, data, user_id):
    check_title(data)
    if data.method not in ["majority", "unanimity", "no_objections"] or not 1 <= data.minutes <= 10:
        raise HTTPException(422, "Выберите правило и время от 1 до 10 минут.")
    if data.theme not in ["lilac", "mint", "peach"]:
        raise HTTPException(422, "Выберите оформление комнаты.")

    code = uuid4().hex[:8].upper()
    row = conn.execute(
        """INSERT INTO rooms (code, owner_id, title, description, method, minutes, theme)
           VALUES (%s, %s, %s, %s, %s, %s, %s)
           ON CONFLICT (code) DO NOTHING RETURNING code""",
        (code, user_id, data.title.strip(), data.description.strip(), data.method, data.minutes, data.theme),
    ).fetchone()

    if row is None:
        raise HTTPException(409, "Попробуйте ещё раз создать комнату.")

    conn.execute(
        "INSERT INTO members (room_code, user_id) VALUES (%s, %s)",
        (code, user_id),
    )
    return room_view(conn, get_room(conn, code), user_id)


def join_room(conn, code, user_id):
    room = get_room(conn, code)
    conn.execute(
        """INSERT INTO members (room_code, user_id, can_vote) VALUES (%s, %s, %s)
           ON CONFLICT (room_code, user_id) DO UPDATE SET last_seen = clock_timestamp()""",
        (room["code"], user_id, room["state"] == "lobby"),
    )
    return room_view(conn, room, user_id)


def open_room(conn, code, user_id):
    room = get_room(conn, code)
    member = get_member(conn, room["code"], user_id)
    conn.execute(
        "UPDATE members SET last_seen = clock_timestamp() WHERE id = %s",
        (member[0],),
    )
    return room_view(conn, room, user_id)


def add_option(conn, code, data, user_id):
    check_title(data)
    room = get_room(conn, code)
    get_member(conn, room["code"], user_id)
    check_lobby(room)
    conn.execute(
        "INSERT INTO options (room_code, creator_id, title, description) VALUES (%s, %s, %s, %s)",
        (room["code"], user_id, data.title.strip(), data.description.strip()),
    )


def check_author(conn, room, option_id, user_id):
    check_lobby(room)
    row = conn.execute(
        "SELECT creator_id FROM options WHERE id = %s AND room_code = %s",
        (option_id, room["code"]),
    ).fetchone()

    if row is None:
        raise HTTPException(404, "Вариант не найден.")
    if user_id != row[0] and user_id != room["owner_id"]:
        raise HTTPException(403, "Изменить вариант может автор или организатор.")

    get_member(conn, room["code"], user_id)


def edit_option(conn, code, option_id, data, user_id):
    check_title(data)
    room = get_room(conn, code)
    check_author(conn, room, option_id, user_id)
    conn.execute(
        "UPDATE options SET title = %s, description = %s WHERE id = %s",
        (data.title.strip(), data.description.strip(), option_id),
    )


def delete_option(conn, code, option_id, user_id):
    room = get_room(conn, code)
    check_author(conn, room, option_id, user_id)
    conn.execute("DELETE FROM options WHERE id = %s", (option_id,))


def leave_room(conn, code, user_id, member_id):
    room = get_room(conn, code)
    check_lobby(room)
    target = user_id if member_id is None else member_id

    if target == room["owner_id"] or (target != user_id and user_id != room["owner_id"]):
        raise HTTPException(403, "Это действие недоступно.")

    conn.execute(
        "DELETE FROM members WHERE room_code = %s AND user_id = %s",
        (room["code"], target),
    )


def invite_png(code, base_url):
    if len(code) != 8 or not code.isalnum():
        raise HTTPException(422, "Проверьте код комнаты.")

    image = qrcode.make(base_url + "?room=" + code, image_factory=PyPNGImage)
    buffer = BytesIO()
    image.save(buffer)
    return buffer.getvalue()
