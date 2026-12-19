-- SQLite portable schema fallback for Topic 10 (zero-install dev / Windows / CI)
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS topics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS recordings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE RESTRICT,
    title TEXT NOT NULL,
    recorded_at TEXT NOT NULL,
    source_info TEXT NOT NULL DEFAULT '',
    consent_confirmed INTEGER NOT NULL DEFAULT 1,
    audio_filename TEXT NOT NULL,
    audio_path TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    duration_sec REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'error')),
    error_message TEXT,
    raw_transcript TEXT NOT NULL DEFAULT '',
    edited_transcript TEXT NOT NULL DEFAULT '',
    segments_json TEXT NOT NULL DEFAULT '[]',
    asr_model TEXT NOT NULL DEFAULT '',
    asr_latency_ms INTEGER NOT NULL DEFAULT 0,
    ai_summary TEXT NOT NULL DEFAULT '',
    ai_tags TEXT NOT NULL DEFAULT '',
    ai_provider TEXT NOT NULL DEFAULT '',
    denoise_applied INTEGER NOT NULL DEFAULT 0,
    transcript_edited_at TEXT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_recordings_topic_id ON recordings(topic_id);
CREATE INDEX IF NOT EXISTS idx_recordings_status ON recordings(status);

INSERT OR IGNORE INTO topics (name, description) VALUES
    ('Bài giảng & Seminar', 'Ghi âm bài giảng, thuyết trình môn học và seminar'),
    ('Phỏng vấn & Khảo sát', 'Ghi âm phỏng vấn có xác nhận đồng ý của người nói'),
    ('Ghi chú cá nhân', 'Các đoạn ghi âm ngắn và thuật ngữ kỹ thuật');
