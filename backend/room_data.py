from fastapi import HTTPException

from backend import debate, fortune, voting

def get_messages(conn, code):
    rows = conn.execute(
        """SELECT messages.id, messages.user_id, users.name, messages.body,
                  messages.created_at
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


def get_room(conn, code):

    row = conn.execute(
        """SELECT code, owner_id, title, description, method, minutes,
                  state, created_at, ends_at, theme, seconds, voter_limit, debate_round
           FROM rooms WHERE code = %s FOR UPDATE""",
        (code.strip().upper(),),
    ).fetchone()

    if row is None:
        raise HTTPException(404, "Комната не найдена.")

    (code, owner, title, description, method, minutes, state, created_at,
     ends_at, theme, seconds, voter_limit, debate_round) = row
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
        "theme": theme,
        "seconds": seconds,
        "voter_limit": voter_limit,
        "debate_round": debate_round,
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

    
def fill_room_members(conn, room, user_id):
    rows = conn.execute(
        """SELECT users.id, users.name, members.can_vote, members.voted,
                  members.last_seen > clock_timestamp() - INTERVAL '15 seconds',
                  users.avatar, members.favorite
           FROM members JOIN users ON users.id = members.user_id
           WHERE room_code = %s ORDER BY users.id""",
        (room["code"],),
    ).fetchall()

    room["members"] = []
    room["member_count"] = 0
    room["vote_count"] = 0
    room["is_owner"] = room["owner_id"] == user_id

    for person_id, name, can_vote, voted, online, avatar, favorite in rows:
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
            room["favorite"] = favorite

def room_view(conn, room, user_id, full=True):
    fill_room_members(conn, room, user_id)

    if full:
        room["options"] = get_options(conn, room["code"])
        room["messages"] = get_messages(conn, room["code"])
        room["results"] = None
        room["fortune"] = None
        if room["debate_round"] is not None:
            room["arguments"] = debate.read_arguments(conn, room["code"])

        if room["state"] == "finished":
            room["results"] = voting.count_results(conn, room)
            room["fortune"] = fortune.read_fortune(conn, room)

    return room
