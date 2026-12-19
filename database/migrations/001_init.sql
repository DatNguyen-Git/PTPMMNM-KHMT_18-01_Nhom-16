-- PostgreSQL schema for Topic 10: Voice Archive with Transcription, AI Insights & Full-Text Search
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE OR REPLACE FUNCTION immutable_unaccent(text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE STRICT AS
$func$
SELECT public.unaccent('public.unaccent', $1);
$func$;

CREATE TABLE IF NOT EXISTS topics (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS recordings (
    id SERIAL PRIMARY KEY,
    topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE RESTRICT,
    title VARCHAR(255) NOT NULL,
    recorded_at DATE NOT NULL,
    source_info VARCHAR(255) NOT NULL DEFAULT '',
    consent_confirmed BOOLEAN NOT NULL DEFAULT TRUE,
    audio_filename VARCHAR(255) NOT NULL,
    audio_path VARCHAR(500) NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    duration_sec NUMERIC(8,2) NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'error')),
    error_message TEXT,
    raw_transcript TEXT NOT NULL DEFAULT '',
    edited_transcript TEXT NOT NULL DEFAULT '',
    segments_json TEXT NOT NULL DEFAULT '[]',
    asr_model VARCHAR(100) NOT NULL DEFAULT '',
    asr_latency_ms INTEGER NOT NULL DEFAULT 0,
    ai_summary TEXT NOT NULL DEFAULT '',
    ai_tags TEXT NOT NULL DEFAULT '',
    ai_provider VARCHAR(80) NOT NULL DEFAULT '',
    denoise_applied BOOLEAN NOT NULL DEFAULT FALSE,
    transcript_edited_at TIMESTAMP NULL,
    transcript_tsv tsvector,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE OR REPLACE FUNCTION recordings_update_tsv()
RETURNS trigger
LANGUAGE plpgsql AS
$func$
DECLARE
    effective_text TEXT;
BEGIN
    effective_text := COALESCE(NULLIF(BTRIM(NEW.edited_transcript), ''), NEW.raw_transcript, '');
    NEW.transcript_tsv :=
        setweight(to_tsvector('simple', COALESCE(NEW.title, '')), 'A') ||
        setweight(to_tsvector('simple', immutable_unaccent(COALESCE(NEW.title, ''))), 'A') ||
        setweight(to_tsvector('simple', COALESCE(NEW.ai_tags, '')), 'A') ||
        setweight(to_tsvector('simple', effective_text), 'B') ||
        setweight(to_tsvector('simple', immutable_unaccent(effective_text)), 'B') ||
        setweight(to_tsvector('simple', COALESCE(NEW.ai_summary, '')), 'C');
    NEW.updated_at := CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$func$;

DROP TRIGGER IF EXISTS trg_recordings_tsv ON recordings;
CREATE TRIGGER trg_recordings_tsv
BEFORE INSERT OR UPDATE ON recordings
FOR EACH ROW
EXECUTE FUNCTION recordings_update_tsv();

CREATE INDEX IF NOT EXISTS idx_recordings_topic_id ON recordings(topic_id);
CREATE INDEX IF NOT EXISTS idx_recordings_status ON recordings(status);
CREATE INDEX IF NOT EXISTS idx_recordings_tsv ON recordings USING GIN(transcript_tsv);

INSERT INTO topics (name, description) VALUES
    ('Bài giảng & Seminar', 'Ghi âm bài giảng, thuyết trình môn học và seminar'),
    ('Phỏng vấn & Khảo sát', 'Ghi âm phỏng vấn có xác nhận đồng ý của người nói'),
    ('Ghi chú cá nhân', 'Các đoạn ghi âm ngắn và thuật ngữ kỹ thuật')
ON CONFLICT (name) DO NOTHING;
