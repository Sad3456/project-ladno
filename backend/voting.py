from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from pydantic import BaseModel


class Vote(BaseModel):
    selected_option_id: int | None = None
    marks: dict[int, bool] | None = None


def finish_vote(conn, room):
    conn.execute(
        "UPDATE rooms SET state = 'finished' WHERE code = %s",
        (room["code"],),
    )
    room["state"] = "finished"


def check_timer(conn, room):
    if room["state"] == "voting" and datetime.now(timezone.utc) >= room["ends_at"]:
        finish_vote(conn, room)


def check_owner(room, user_id):
    if room["owner_id"] != user_id:
        raise HTTPException(403, "Это действие доступно организатору.")


def start_vote(conn, room, user_id, option_count):
    check_owner(room, user_id)
    if room["state"] != "lobby":
        raise HTTPException(409, "Голосование уже запущено или завершено.")

    total = conn.execute(
        "SELECT COUNT(*) FROM members WHERE room_code = %s AND can_vote",
        (room["code"],),
    ).fetchone()[0]

    if total < 2 or option_count < 2:
        raise HTTPException(422, "Нужны хотя бы два участника и два варианта.")

    ends_at = datetime.now(timezone.utc) + timedelta(
        minutes=room["minutes"], seconds=room["seconds"],
    )
    conn.execute(
        "UPDATE rooms SET state = 'voting', ends_at = %s WHERE code = %s",
        (ends_at, room["code"]),
    )
    room["state"] = "voting"
    room["ends_at"] = ends_at


def close_vote(conn, room, user_id):
    check_owner(room, user_id)
    if room["state"] == "voting":
        finish_vote(conn, room)


def cast_vote(conn, room, member, options, data):
    member_id, can_vote, voted = member
    if room["state"] != "voting" or voted:
        raise HTTPException(409, "Голосование закрыто или ответ уже принят.")
    if not can_vote:
        raise HTTPException(403, "Наблюдатель не голосует.")

    option_ids = [option["id"] for option in options]
    if room["method"] == "no_objections":
        if data.marks is None or sorted(data.marks) != sorted(option_ids):
            raise HTTPException(422, "Ответьте по каждому варианту.")
        answers = data.marks
    else:
        if data.selected_option_id not in option_ids:
            raise HTTPException(422, "Выберите один вариант.")
        answers = {data.selected_option_id: True}

    for option_id, supports in answers.items():
        conn.execute(
            "INSERT INTO votes (member_id, option_id, supports) VALUES (%s, %s, %s)",
            (member_id, option_id, supports),
        )

    conn.execute(
        "UPDATE members SET voted = TRUE WHERE id = %s",
        (member_id,),
    )
    pending = conn.execute(
        "SELECT COUNT(*) FROM members WHERE room_code = %s AND can_vote AND NOT voted",
        (room["code"],),
    ).fetchone()[0]

    if pending == 0:
        finish_vote(conn, room)
    else:
        check_timer(conn, room)


def count_results(conn, room):
    counts = {}
    for option in room["options"]:
        counts[option["id"]] = {
            "id": option["id"],
            "title": option["title"], 
            "count": 0, 
            "names": [],
        }

    answers = conn.execute(
        """SELECT votes.option_id, users.name, votes.supports
           FROM votes JOIN members ON votes.member_id = members.id
           JOIN users ON members.user_id = users.id
           WHERE members.room_code = %s ORDER BY users.id""",
        (room["code"],),
    ).fetchall()

    method = room["method"]
    for option_id, name, supports in answers:
        item = counts[option_id]
        if method == "no_objections":
            item["names"].append(name + (" · подходит" if supports else " · против"))
            if not supports:
                item["count"] += 1
        else:
            item["count"] += 1
            item["names"].append(name)

    highest = max((item["count"] for item in counts.values()), default=0)
    total = room["member_count"]
    everyone = room["vote_count"] == total and total > 0

    winners = []
    for item in counts.values():
        if method == "majority" and item["count"] == highest and highest > 0:
            winners.append(item)
        elif method == "unanimity" and everyone and item["count"] == total:
            winners.append(item)
        elif method == "no_objections" and everyone and item["count"] == 0:
            winners.append(item)

    explanation = "Условия выбранного правила выполнены." if winners else "Общее решение не найдено."
    if method == "majority" and len(winners) > 1:
        explanation = "Лидеры набрали одинаковое число голосов."

    return {
        "options": winners,
        "counts": list(counts.values()),
        "has_result": bool(winners),
        "explanation": explanation,
    }
