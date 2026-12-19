BEGIN;

SET LOCAL search_path TO ladno_student;

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS avatar_photo BYTEA;

ALTER TABLE rooms
    ADD COLUMN IF NOT EXISTS seconds SMALLINT NOT NULL DEFAULT 0 CHECK (seconds BETWEEN 0 AND 59),
    ADD COLUMN IF NOT EXISTS voter_limit SMALLINT CHECK (voter_limit BETWEEN 2 AND 10),
    ADD COLUMN IF NOT EXISTS debate_round SMALLINT CHECK (debate_round BETWEEN 0 AND 4);

ALTER TABLE rooms DROP CONSTRAINT IF EXISTS rooms_minutes_check;
ALTER TABLE rooms ADD CONSTRAINT rooms_minutes_check
    CHECK (minutes BETWEEN 0 AND 30 AND minutes * 60 + seconds >= 1);

CREATE TABLE IF NOT EXISTS debate_arguments (
    room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
    round_number SMALLINT NOT NULL CHECK (round_number BETWEEN 1 AND 3),
    user_id INTEGER NOT NULL REFERENCES users(id),
    body VARCHAR(500) NOT NULL CHECK (char_length(btrim(body)) > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (room_code, round_number, user_id)
);

COMMIT;
