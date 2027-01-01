-- Migration: game rooms, and what the games program (cmd/games) keeps about them.
--
-- rooms.kind is the main backend's: it keeps game rooms out of the lobby and film
-- playback out of game rooms. Only the games program reads or writes the game_* tables.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS kind VARCHAR(10) NOT NULL DEFAULT 'watch'
    CHECK (kind IN ('watch', 'game'));

CREATE TABLE IF NOT EXISTS game_tables (
    room_id    UUID PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE,
    settings   JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One sitting at a table. It outlives its room, so that deleting a table doesn't take
-- anybody's record with it.
CREATE TABLE IF NOT EXISTS game_sessions (
    id         UUID PRIMARY KEY,
    room_id    UUID REFERENCES rooms(id) ON DELETE SET NULL,
    name       VARCHAR(100) NOT NULL,
    hands      INT NOT NULL,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_game_sessions_room_id ON game_sessions(room_id, started_at DESC);

-- seat is where somebody is sitting, and NULL once they have got up.
CREATE TABLE IF NOT EXISTS game_session_players (
    session_id UUID NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    username   VARCHAR(50) NOT NULL,
    seat       SMALLINT,
    taken      INT NOT NULL,
    chips      INT NOT NULL,
    hands      INT NOT NULL,
    PRIMARY KEY (session_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_game_session_players_user_id ON game_session_players(user_id);

CREATE TABLE IF NOT EXISTS game_hands (
    session_id UUID NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
    number     INT NOT NULL,
    small      INT NOT NULL,
    big        INT NOT NULL,
    ante       INT NOT NULL,
    button     SMALLINT NOT NULL,
    board      JSONB NOT NULL,
    pots       JSONB NOT NULL,
    moves      JSONB NOT NULL,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at   TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (session_id, number)
);

-- cards are only ever given to their own player, or to everyone if shown is true.
CREATE TABLE IF NOT EXISTS game_hand_players (
    session_id UUID NOT NULL,
    number     INT NOT NULL,
    seat       SMALLINT NOT NULL,
    user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
    username   VARCHAR(50) NOT NULL,
    cards      JSONB NOT NULL,
    shown      BOOLEAN NOT NULL,
    chips_before INT NOT NULL,
    chips_after  INT NOT NULL,
    PRIMARY KEY (session_id, number, seat),
    FOREIGN KEY (session_id, number) REFERENCES game_hands(session_id, number) ON DELETE CASCADE
);
