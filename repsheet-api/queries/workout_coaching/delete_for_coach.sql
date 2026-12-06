-- The workouts of athlete $1 coached by $2.
DELETE FROM workout_coaching AS wc
USING workouts AS w
WHERE wc.workout_id = w.id AND w.user_id = $1 AND wc.coach_id = $2;
