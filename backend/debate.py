from fastapi import HTTPException
from pydantic import BaseModel


class Round(BaseModel):
    round: int


class Argument(Round):
    body: str


def check_round(room, number):
    if room["debate_round"] != number:
        raise HTTPException(409, "Раунд уже сменился. Проверьте текущий этап.")


def read_arguments(conn, code):
    rows = conn.execute(
        """SELECT debate_arguments.round_number, debate_arguments.user_id,
                  users.name, debate_arguments.body
           FROM debate_arguments JOIN users ON users.id = debate_arguments.user_id
           WHERE room_code = %s
           ORDER BY round_number, created_at, user_id""",
        (code,),
    ).fetchall()
    return [
        {"round": number, "user_id": user_id, "author": name, "body": body}
        for number, user_id, name, body in rows
    ]


def advance(conn, room):
    number = room["debate_round"]
    if room["state"] != "lobby" or number is None or number == 4:
        raise HTTPException(409, "В этой комнате нельзя открыть следующий раунд.")

    if number == 0:
        count = conn.execute(
            "SELECT COUNT(*) FROM members WHERE room_code = %s",
            (room["code"],),
        ).fetchone()[0]
        if count < 2:
            raise HTTPException(422, "Для дебатов нужны минимум два участника.")
    else:
        argument = conn.execute(
            "SELECT 1 FROM debate_arguments WHERE room_code = %s AND round_number = %s LIMIT 1",
            (room["code"], number),
        ).fetchone()
        if argument is None:
            raise HTTPException(422, "Добавьте хотя бы один аргумент в этом раунде.")

    conn.execute(
        "UPDATE rooms SET debate_round = %s WHERE code = %s",
        (number + 1, room["code"]),
    )
    room["debate_round"] = number + 1


def add_argument(conn, room, user_id, body):
    number = room["debate_round"]
    if room["state"] != "lobby" or number not in (1, 2, 3):
        raise HTTPException(409, "Сейчас нет открытого раунда дебатов.")

    body = body.strip()
    if not 1 <= len(body) <= 500 or "\0" in body:
        raise HTTPException(422, "Введите аргумент от 1 до 500 символов.")

    row = conn.execute(
        """INSERT INTO debate_arguments (room_code, round_number, user_id, body)
           VALUES (%s, %s, %s, %s)
           ON CONFLICT DO NOTHING RETURNING user_id""",
        (room["code"], number, user_id, body),
    ).fetchone()
    if row is None:
        raise HTTPException(409, "Вы уже добавили аргумент в этом раунде.")
