-- Migration 019: Voice trials
--
-- Results of the voice trial: people saying poker commands, to find out whether
-- the speech listener is good enough to build the game on. Temporary. Dropping
-- the table when testing ends is what deletes everyone's results and recordings.
--
-- Recordings are people's voices, so they live here rather than in the media
-- store, which serves whatever it holds to anyone with the link. No route reads
-- this table back.

CREATE TABLE IF NOT EXISTS voice_trials (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL,
    result     JSONB       NOT NULL,
    -- A WAV file, only from people who agreed to be recorded.
    recording  BYTEA,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Sending the same trial again after a lost answer replaces it.
    UNIQUE (user_id, started_at)
);
