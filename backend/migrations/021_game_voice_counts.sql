-- Migration: how well voice commands work at the poker tables, counted for each session.
-- Only numbers: what was said never leaves the player's device.
ALTER TABLE game_sessions
    ADD COLUMN IF NOT EXISTS voice_understood INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS voice_cancelled  INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS voice_missed     INT NOT NULL DEFAULT 0;
