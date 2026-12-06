-- The coach of workout $1 and whether they were paid, as account $2 may see
-- it: its writer, or that coach.
SELECT
    wc.coach_id,
    wc.paid
FROM workout_coaching AS wc
INNER JOIN workouts AS w ON wc.workout_id = w.id
WHERE wc.workout_id = $1 AND (acts_for(w.user_id, $2) OR wc.coach_id = $2);
