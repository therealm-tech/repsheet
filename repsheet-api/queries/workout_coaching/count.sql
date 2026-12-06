SELECT count(*)
FROM workout_coaching AS wc
INNER JOIN workouts AS w ON wc.workout_id = w.id
INNER JOIN coaching_links AS cl ON w.user_id = cl.athlete_id AND wc.coach_id = cl.coach_id
WHERE
    wc.coach_id = $1
    AND ($2::UUID IS NULL OR w.user_id = $2)
    AND ($3::BOOLEAN IS NULL OR wc.paid = $3);
