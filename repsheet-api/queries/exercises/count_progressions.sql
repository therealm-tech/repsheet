SELECT count(DISTINCT e.id)
FROM block_exercises AS be
INNER JOIN blocks AS b ON be.block_id = b.id
INNER JOIN workouts AS w ON b.workout_id = w.id
INNER JOIN exercises AS e ON be.exercise_id = e.id
WHERE w.user_id = $1 AND (e.owner_id IS NULL OR e.owner_id = $1);
