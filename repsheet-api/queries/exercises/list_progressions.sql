-- One row per exercise the user performed, most recently performed first, with
-- how its latest performance was done. $1 user, $2 locale of the returned name,
-- $3 limit, $4 offset.
WITH latest AS (
    SELECT DISTINCT ON (be.exercise_id)
        be.exercise_id,
        be.mode,
        be.equipment,
        be.grip,
        w.performed_on,
        w.created_at,
        (
            SELECT count(*) FROM block_exercises AS sibling
            WHERE sibling.block_id = b.id
        ) AS block_exercise_count
    FROM block_exercises AS be
    INNER JOIN blocks AS b ON be.block_id = b.id
    INNER JOIN workouts AS w ON b.workout_id = w.id
    WHERE w.user_id = $1
    ORDER BY
        be.exercise_id ASC,
        w.performed_on DESC,
        w.created_at DESC,
        b.position DESC,
        be.position DESC
)

SELECT
    e.id,
    e.modes,
    e.default_mode,
    e.load,
    e.equipment,
    e.default_equipment,
    e.grips,
    e.default_grip,
    e.unilateral,
    latest.mode AS performed_mode,
    latest.equipment AS performed_equipment,
    latest.grip AS performed_grip,
    latest.block_exercise_count,
    latest.performed_on AS last_performed_on,
    exercise_name(e.name_fr, e.name_en, $2) AS name,
    exercise_labels_of(e.id, $1) AS labels
FROM latest
INNER JOIN exercises AS e ON latest.exercise_id = e.id
WHERE e.owner_id IS NULL OR e.owner_id = $1
ORDER BY
    latest.performed_on DESC,
    latest.created_at DESC,
    fold(exercise_name(e.name_fr, e.name_en, $2)) ASC,
    e.id ASC
LIMIT $3 OFFSET $4;
