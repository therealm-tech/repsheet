-- The workouts coach $1 coached for the athletes they still coach, of athlete
-- $2 when set, paid or not as $3 says when set; $4 limit, $5 offset.
SELECT
    w.id,
    w.user_id AS athlete_id,
    w.name,
    w.performed_on,
    w.duration_minutes,
    wc.paid,
    (
        SELECT count(*) FROM blocks AS b
        WHERE b.workout_id = w.id
    ) AS block_count
FROM workout_coaching AS wc
INNER JOIN workouts AS w ON wc.workout_id = w.id
INNER JOIN coaching_links AS cl ON w.user_id = cl.athlete_id AND wc.coach_id = cl.coach_id
WHERE
    wc.coach_id = $1
    AND ($2::UUID IS NULL OR w.user_id = $2)
    AND ($3::BOOLEAN IS NULL OR wc.paid = $3)
ORDER BY w.performed_on DESC, w.created_at DESC
LIMIT $4 OFFSET $5;
