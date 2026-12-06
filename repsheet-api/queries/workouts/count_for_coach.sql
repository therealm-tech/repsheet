SELECT count(*)
FROM workouts AS w
WHERE
    w.user_id = $1
    AND (
        EXISTS (
            SELECT 1 FROM workout_coaching AS wc
            WHERE wc.workout_id = w.id AND wc.coach_id = $2
        )
        OR EXISTS (
            SELECT 1 FROM workout_shares AS ws
            WHERE ws.workout_id = w.id AND ws.coach_id = $2
        )
    );
