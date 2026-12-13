from secrets import choice
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel


class Spin(BaseModel):
    mode: Literal["all", "top3"]


def read_fortune(conn, room):
    saved = conn.execute(
        "SELECT mode, option_id FROM room_fortune WHERE room_code = %s",
        (room["code"],),
    ).fetchone()

    if saved is None and room["vote_count"] < 2:
        return None

    rows = conn.execute(
        """SELECT options.id, options.title, COUNT(votes.option_id) AS support
           FROM options
           LEFT JOIN votes ON votes.option_id = options.id AND votes.supports = TRUE
           WHERE options.room_code = %s
           GROUP BY options.id, options.title
           ORDER BY support DESC, options.id""",
        (room["code"],),
    ).fetchall()

    ranked = [
        {"id": option_id, "title": title, "support": support}
        for option_id, title, support in rows
    ]

    supported = [option for option in ranked if option["support"] > 0]

    if saved is None and len(supported) < 2:
        return None

    top = supported[:3]
    if len(top) == 3:
        cutoff = top[-1]["support"]
        top = [option for option in supported if option["support"] >= cutoff]

    result = None
    if saved is not None:
        mode, option_id = saved
        selected = next(option for option in ranked if option["id"] == option_id)
        result = {"mode": mode, "option": selected}

    return {
        "pools": {
            "all": sorted(ranked, key=lambda option: option["id"]),
            "top3": top,
        },
        "result": result,
    }


def spin(conn, room, mode):
    state = room["fortune"]

    if state is None:
        raise HTTPException(
            409,
            "Фортуна доступна после голосования с поддержкой разных вариантов.",
        )

    if state["result"] is not None:
        return

    selected = choice(state["pools"][mode])

    conn.execute(
        "INSERT INTO room_fortune (room_code, option_id, mode) VALUES (%s, %s, %s)",
        (room["code"], selected["id"], mode),
    )

    state["result"] = {"mode": mode, "option": selected}