CREATE TABLE steps (
    id UUID PRIMARY KEY,
    journey_id UUID NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    photo_path TEXT NOT NULL,
    position INTEGER NOT NULL CHECK (position >= 1),
    date TIMESTAMPTZ NOT NULL,
    CONSTRAINT steps_position_unique UNIQUE (journey_id, position) DEFERRABLE INITIALLY DEFERRED
);
