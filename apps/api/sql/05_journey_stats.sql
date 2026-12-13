CREATE TABLE journey_tags (
    journey_id UUID NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
    tag TEXT NOT NULL,
    PRIMARY KEY (journey_id, tag)
);

CREATE VIEW journey_stats AS
SELECT
    journeys.id AS journey_id,
    (SELECT count(*)::int FROM steps WHERE steps.journey_id = journeys.id) AS steps_count,
    (SELECT count(*)::int FROM comments WHERE comments.journey_id = journeys.id AND comments.deleted_at IS NULL) AS comments_count,
    ARRAY(SELECT tag FROM journey_tags WHERE journey_tags.journey_id = journeys.id ORDER BY tag) AS tags
FROM journeys;
