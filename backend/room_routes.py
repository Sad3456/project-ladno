from fastapi import APIRouter, HTTPException, Request, Response

from backend import debate, fortune, room, room_data, voting
from backend.auth import current_user
from backend.db import connect

router = APIRouter()


@router.get("/api/rooms")
def api_list_rooms(request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        return {"rooms": room.list_rooms(conn, user["id"])}


@router.post("/api/rooms", status_code=201)
def api_create_room(data: room.RoomCreate, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        return {"room": room.create_room(conn, data, user["id"])}


@router.post("/api/rooms/join")
def api_join_room(data: room.Join, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        return {"room": room.join_room(conn, data.code, user["id"])}


@router.get("/api/rooms/{code}")
def api_open_room(code: str, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        return {"room": room.open_room(conn, code, user["id"])}


@router.post("/api/rooms/{code}/options", status_code=201)
def api_add_option(code: str, data: room.Option, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        room.add_option(conn, code, data, user["id"])
    return {"ok": True}


@router.put("/api/rooms/{code}/favorite")
def api_favorite(code: str, data: room.Favorite, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        favorite = room.save_favorite(conn, code, user["id"], data.favorite)
        return {"favorite": favorite}


@router.post("/api/rooms/{code}/messages", status_code=201)
def api_add_message(code: str, data: room.Message, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        return {"room": room.add_message(conn, code, data, user["id"])}


@router.patch("/api/rooms/{code}/options/{option_id}")
def api_edit_option(code: str, option_id: int, data: room.Option, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        room.edit_option(conn, code, option_id, data, user["id"])
    return {"ok": True}


@router.delete("/api/rooms/{code}/options/{option_id}")
def api_delete_option(code: str, option_id: int, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        room.delete_option(conn, code, option_id, user["id"])
    return {"ok": True}


@router.delete("/api/rooms/{code}/leave")
@router.delete("/api/rooms/{code}/members/{member_id}")
def api_leave_room(code: str, request: Request, member_id: int | None = None):
    with connect() as conn:
        user = current_user(conn, request)
        room.leave_room(conn, code, user["id"], member_id)
    return {"ok": True}


@router.post("/api/rooms/{code}/start")
def api_start_vote(code: str, request: Request, data: room.VoterSelection | None = None):
    with connect() as conn:
        user = current_user(conn, request)
        current_room = room_data.get_room(conn, code)

        voting.check_owner(current_room, user["id"])
        room.check_lobby(current_room)
        if current_room["debate_round"] not in (None, 4):
            raise HTTPException(409, "Сначала завершите три раунда дебатов.")
        options = room_data.get_options(conn, current_room["code"])
        room.choose_voters(conn, current_room, data)
        voting.start_vote(conn, current_room, user["id"], len(options))

        return {
            "room": room_data.room_view(conn, current_room, user["id"]),
            "message": "Этап обновлён.",
        }


@router.post("/api/rooms/{code}/debate/advance")
def api_advance_debate(code: str, data: debate.Round, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        current_room = room_data.get_room(conn, code)
        voting.check_owner(current_room, user["id"])
        debate.check_round(current_room, data.round)
        debate.advance(conn, current_room)
        return {"room": room_data.room_view(conn, current_room, user["id"])}


@router.post("/api/rooms/{code}/debate/arguments", status_code=201)
def api_add_argument(code: str, data: debate.Argument, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        current_room = room_data.get_room(conn, code)
        room_data.get_member(conn, current_room["code"], user["id"])
        debate.check_round(current_room, data.round)
        debate.add_argument(conn, current_room, user["id"], data.body)
        return {"room": room_data.room_view(conn, current_room, user["id"])}


@router.post("/api/rooms/{code}/close")
def api_close_vote(code: str, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        current_room = room_data.get_room(conn, code)

        voting.close_vote(conn, current_room, user["id"])

        return {
            "room": room_data.room_view(conn, current_room, user["id"]),
            "message": "Этап обновлён.",
        }


@router.post("/api/rooms/{code}/vote")
def api_vote(code: str, data: voting.Vote, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        current_room = room_data.get_room(conn, code)
        member = room_data.get_member(conn, current_room["code"], user["id"])
        options = room_data.get_options(conn, current_room["code"])

        voting.cast_vote(conn, current_room, member, options, data)

        return {
            "room": room_data.room_view(conn, current_room, user["id"]),
            "message": "Голос принят.",
        }


@router.post("/api/rooms/{code}/fortune")
def api_spin_fortune(code: str, data: fortune.Spin, request: Request):
    with connect() as conn:
        user = current_user(conn, request)
        current_room = room.open_room(conn, code, user["id"])
        fortune.spin(conn, current_room, data.mode)
        return {"room": current_room}


@router.get("/api/qr/{code}")
def api_invite_qr(code: str, request: Request):
    return Response(
        room.invite_png(code, str(request.base_url)),
        media_type="image/png",
    )
