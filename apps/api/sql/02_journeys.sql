CREATE TABLE journeys (
    id UUID PRIMARY KEY,
    author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    cover_path TEXT,
    visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility In ('public', 'private')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX journeys_author_id_idx ON journeys (author_id);
CREATE INDEX journeys_created_at_idx ON journeys (created_at DESC); /* DESC = décroissants */

