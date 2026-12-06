-- Coach $2 coached workout $1. Another coach than before starts unpaid.
INSERT INTO workout_coaching AS wc (workout_id, coach_id)
VALUES ($1, $2)
ON CONFLICT (workout_id) DO UPDATE
    SET
        coach_id = excluded.coach_id,
        paid = wc.paid AND wc.coach_id = excluded.coach_id
RETURNING coach_id, paid;
