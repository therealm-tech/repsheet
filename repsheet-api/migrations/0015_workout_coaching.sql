-- The coach who coached a workout, as its writer says, and whether that coach
-- was paid for it. A workout has at most one; the row goes with the coaching
-- link, like a share.
CREATE TABLE workout_coaching (
    workout_id UUID PRIMARY KEY REFERENCES workouts (id) ON DELETE CASCADE,
    coach_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    paid BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX workout_coaching_coach_id_idx ON workout_coaching (coach_id);

-- The workouts coached before the table existed: a profile's by its manager,
-- the others by the coach who planned them while still linked. They count as
-- paid, so a coach starts with nothing owed.
INSERT INTO workout_coaching (workout_id, coach_id, paid)
SELECT
    w.id,
    coalesce(u.managed_by, t.author_id) AS coach_id,
    TRUE AS paid
FROM workouts AS w
INNER JOIN users AS u ON w.user_id = u.id
LEFT JOIN templates AS t ON w.template_id = t.id AND t.planned_on IS NOT NULL
WHERE
    u.managed_by IS NOT NULL
    OR EXISTS (
        SELECT 1 FROM coaching_links AS cl
        WHERE cl.athlete_id = w.user_id AND cl.coach_id = t.author_id
    );

-- Whether coach $3 reads workout $1, logged from template $2: shared with
-- them, coached by them, or logged from a session they planned. The coaching
-- link is checked apart.
CREATE OR REPLACE FUNCTION coach_reads_workout(UUID, UUID, UUID) RETURNS BOOLEAN
LANGUAGE sql
STABLE
PARALLEL SAFE
RETURN EXISTS (
    SELECT 1 FROM workout_shares AS ws
    WHERE ws.workout_id = $1 AND ws.coach_id = $3
)
OR EXISTS (
    SELECT 1 FROM workout_coaching AS wc
    WHERE wc.workout_id = $1 AND wc.coach_id = $3
)
OR EXISTS (
    SELECT 1 FROM templates AS t
    WHERE t.id = $2 AND t.planned_on IS NOT NULL AND t.author_id = $3
);
