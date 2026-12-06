from io import BytesIO
from uuid import uuid4

import qrcode
from fastapi import HTTPException
from pydantic import BaseModel
from qrcode.image.pure import PyPNGImage

import voting
import fortune


class Option(BaseModel):
    title: str
    description: str = ""


class RoomCreate(Option):
    method: str = "majority"
    minutes: int = 3


class Join(BaseModel):
    code: str

class Message(BaseModel):
    body: str

def get_messages(conn, code):
    rows = conn.execute(
        """SELECT messages.id, messages.user_id, users.name, messages.body, messages.created_at
              FROM messages JOIN users ON users.id = messages.user_id
              WHERE messages.room_code = %s
              ORDER BY messages.id DESC LIMIT 50""",
        (code,),
    ).fetchall()

    return [
        {
            "id": message_id,
            "user_id": user_id,
            "author": name,
            "body": body,
            "created_at": created_at,
        }
        for message_id, user_id, name, body, created_at in reversed(rows)
    ]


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


def get_room(conn, code):

    row = conn.execute(
        """SELECT code, owner_id, title, description, method, minutes,
                  state, created_at, ends_at
           FROM rooms WHERE code = %s FOR UPDATE""",
        (code.strip().upper(),),
    ).fetchone()

    if row is None:
        raise HTTPException(404, "Комната не найдена.")

    code, owner, title, description, method, minutes, state, created_at, ends_at = row
    room = {
        "code": code,
        "owner_id": owner,
        "title": title,
        "description": description,
        "method": method,
        "minutes": minutes,
        "state": state,
        "created_at": created_at,
        "ends_at": ends_at,
    }
    voting.check_timer(conn, room)
    return room


def get_member(conn, code, user_id):
    row = conn.execute(
        "SELECT id, can_vote, voted FROM members WHERE room_code = %s AND user_id = %s",
        (code, user_id),
    ).fetchone()

    if row is None:
        raise HTTPException(403, "Сначала присоединитесь к комнате.")
    return row


def get_options(conn, code):
    rows = conn.execute(
        """SELECT options.id, title, description, creator_id, users.name
           FROM options JOIN users ON users.id = options.creator_id
           WHERE room_code = %s ORDER BY options.id""",
        (code,),
    ).fetchall()

    options = []
    for option_id, title, description, creator_id, name in rows:
        options.append({
            "id": option_id,
            "title": title,
            "description": description,
            "creator_id": creator_id,
            "creator_name": name,
        })
    return options


def room_view(conn, room, user_id, full=True):
    rows = conn.execute(
        """SELECT users.id, users.name, members.can_vote, members.voted,
                  members.last_seen > clock_timestamp() - INTERVAL '15 seconds',
                  users.avatar
           FROM members JOIN users ON users.id = members.user_id
           WHERE room_code = %s ORDER BY users.id""",
        (room["code"],),
    ).fetchall()

    room["members"] = []
    room["member_count"] = 0
    room["vote_count"] = 0
    room["is_owner"] = room["owner_id"] == user_id

    for person_id, name, can_vote, voted, online, avatar in rows:
        room["members"].append({
            "id": person_id,
            "display_name": name,
            "can_vote": can_vote,
            "is_owner": person_id == room["owner_id"],
            "online": online,
            "avatar": avatar,
        })

        if can_vote:
            room["member_count"] += 1
        if voted:
            room["vote_count"] += 1
        if person_id == user_id:
            room["can_vote"] = can_vote
            room["current_user_voted"] = voted

    if full:
        room["options"] = get_options(conn, room["code"])
        room["messages"] = get_messages(conn, room["code"])
        room["results"] = None
        room["fortune"] = None

        if room["state"] == "finished":
            room["results"] = voting.count_results(conn, room)
            room["fortune"] = fortune.read_fortune(conn, room)

    return room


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


def create_room(conn, data, user_id):
    check_title(data)
    if data.method not in ["majority", "unanimity", "no_objections"] or not 1 <= data.minutes <= 10:
        raise HTTPException(422, "Выберите правило и время от 1 до 10 минут.")

    code = uuid4().hex[:8].upper()
    row = conn.execute(
        """INSERT INTO rooms (code, owner_id, title, description, method, minutes)
           VALUES (%s, %s, %s, %s, %s, %s)
           ON CONFLICT (code) DO NOTHING RETURNING code""",
        (code, user_id, data.title.strip(), data.description.strip(), data.method, data.minutes),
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