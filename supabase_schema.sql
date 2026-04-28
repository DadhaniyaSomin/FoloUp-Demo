-- Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto; -- provides gen_random_uuid()

-- Enums
CREATE TYPE plan_type AS ENUM ('free', 'pro', 'free_trial_over');

-- Tables
CREATE TABLE organization (
    id              TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    name            TEXT,
    image_url       TEXT,
    allowed_responses_count INTEGER,
    plan            plan_type
);

-- Renamed from "user" (reserved keyword)
CREATE TABLE users (
    id              TEXT PRIMARY KEY,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    email           TEXT,
    organization_id TEXT REFERENCES organization(id) ON DELETE SET NULL
);

CREATE TABLE interviewer (
    id              SERIAL PRIMARY KEY,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    agent_id        TEXT,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL,
    image           TEXT NOT NULL,
    audio           TEXT,
    empathy         INTEGER NOT NULL,
    exploration     INTEGER NOT NULL,
    rapport         INTEGER NOT NULL,
    speed           INTEGER NOT NULL
);

CREATE TABLE interview (
    id              TEXT PRIMARY KEY,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    name            TEXT,
    description     TEXT,
    objective       TEXT,
    organization_id TEXT REFERENCES organization(id) ON DELETE CASCADE,
    user_id         TEXT REFERENCES users(id) ON DELETE SET NULL,     -- fixed ref: users
    interviewer_id  INTEGER REFERENCES interviewer(id) ON DELETE SET NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    is_anonymous    BOOLEAN NOT NULL DEFAULT FALSE,
    is_archived     BOOLEAN NOT NULL DEFAULT FALSE,
    logo_url        TEXT,
    theme_color     TEXT,
    url             TEXT,
    readable_slug   TEXT UNIQUE,
    questions       JSONB,
    quotes          JSONB,                                            -- was JSONB[] (non-idiomatic)
    insights        TEXT[],
    respondents     TEXT[],
    question_count  INTEGER,
    response_count  INTEGER,
    time_duration   TEXT
);

CREATE TABLE response (
    id              SERIAL PRIMARY KEY,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    interview_id    TEXT REFERENCES interview(id) ON DELETE CASCADE,
    name            TEXT,
    email           TEXT,
    call_id         TEXT,
    candidate_status TEXT,
    duration        INTEGER,
    details         JSONB,
    analytics       JSONB,
    is_analysed     BOOLEAN NOT NULL DEFAULT FALSE,
    is_ended        BOOLEAN NOT NULL DEFAULT FALSE,
    is_viewed       BOOLEAN NOT NULL DEFAULT FALSE,
    tab_switch_count INTEGER
);

CREATE TABLE feedback (
    id              SERIAL PRIMARY KEY,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    interview_id    TEXT REFERENCES interview(id) ON DELETE CASCADE,
    email           TEXT,
    feedback        TEXT,
    satisfaction    INTEGER
);

-- Indexes on foreign keys (prevent slow JOINs and cascades)
CREATE INDEX idx_users_organization_id       ON users(organization_id);
CREATE INDEX idx_interview_organization_id   ON interview(organization_id);
CREATE INDEX idx_interview_user_id           ON interview(user_id);
CREATE INDEX idx_interview_interviewer_id    ON interview(interviewer_id);
CREATE INDEX idx_response_interview_id       ON response(interview_id);
CREATE INDEX idx_feedback_interview_id       ON feedback(interview_id);
