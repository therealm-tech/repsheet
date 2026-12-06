-- $1 coach, $2 limit, $3 offset.
SELECT
    u.id,
    u.name,
    u.email,
    u.weight_unit,
    cl.created_at AS linked_at,
    u.managed_by IS NOT NULL AS managed,
    (
        SELECT count(*)
        FROM workout_coaching AS wc
        INNER JOIN workouts AS w ON wc.workout_id = w.id
        WHERE w.user_id = u.id AND wc.coach_id = cl.coach_id AND NOT wc.paid
    ) AS unpaid_workout_count
FROM coaching_links AS cl
INNER JOIN users AS u ON cl.athlete_id = u.id
WHERE cl.coach_id = $1
ORDER BY fold(u.name) ASC, u.id ASC
LIMIT $2 OFFSET $3;
