-- Whether coach $2 was paid for workout $1, which they coached for an athlete
-- they still coach.
UPDATE workout_coaching
SET paid = $3
WHERE
    workout_id = $1
    AND coach_id = $2
    AND workout_id IN (
        SELECT w.id
        FROM workouts AS w
        INNER JOIN coaching_links AS cl ON w.user_id = cl.athlete_id
        WHERE w.id = $1 AND cl.coach_id = $2
    )
RETURNING coach_id, paid;
