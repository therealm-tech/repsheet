-- Workout $1 as account $2 may change its details and blocks: as one who
-- writes it, or as the coach it is coached by. Returns its owner.
SELECT
    id,
    user_id,
    template_id,
    name,
    note,
    performed_on,
    duration_minutes,
    TRUE AS editable
FROM workouts
WHERE id = $1 AND edits_workout(id, user_id, $2);
