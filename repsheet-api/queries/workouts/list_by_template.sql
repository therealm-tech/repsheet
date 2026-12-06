-- The workouts logged from template $1, as account $2 sees them; $3 limit,
-- $4 offset.
SELECT
    id,
    template_id,
    name,
    note,
    performed_on,
    duration_minutes,
    edits_workout(id, user_id, $2) AS editable
FROM workouts
WHERE template_id = $1
ORDER BY performed_on DESC, created_at DESC
LIMIT $3 OFFSET $4;
