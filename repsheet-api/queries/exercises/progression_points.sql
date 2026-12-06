-- The points of each series, oldest first, one per day: the best working value
-- of the series' metric over the blocks of that day done the series' way. Keeps
-- the first point, the latest one before $8 and every one since.
-- $1 user; per series, one element of each array: $2 exercise, $3 mode,
-- $4 equipment, $5 grip (NULL when none was recorded), $6 exercise count of
-- the latest block, $7 metric; $8 first day of the window.
WITH series AS (
    SELECT
        s.exercise_id,
        s.mode,
        s.equipment,
        s.grip,
        s.block_exercise_count,
        s.metric
    FROM unnest(
        $2::UUID[], $3::TEXT[], $4::TEXT[], $5::TEXT[], $6::BIGINT[], $7::TEXT[]
    ) AS s (exercise_id, mode, equipment, grip, block_exercise_count, metric)
),

daily AS (
    SELECT
        s.exercise_id,
        w.performed_on,
        max(
            CASE s.metric
                WHEN 'load' THEN ws.weight_kg
                WHEN 'reps' THEN ws.reps
                WHEN 'time' THEN ws.duration_seconds
                WHEN 'distance' THEN ws.distance_meters
            END
        ) AS value
    FROM series AS s
    INNER JOIN block_exercises AS be
        ON
            s.exercise_id = be.exercise_id
            AND s.mode = be.mode
            AND s.equipment = be.equipment
            AND s.grip IS NOT DISTINCT FROM be.grip
    INNER JOIN blocks AS b ON be.block_id = b.id
    INNER JOIN workouts AS w ON b.workout_id = w.id
    INNER JOIN workout_sets AS ws ON be.id = ws.block_exercise_id
    WHERE
        w.user_id = $1
        AND NOT ws.warmup
        -- Same block kind: one exercise is simple, two a superset, more a circuit.
        AND least(s.block_exercise_count, 3) = least((
            SELECT count(*) FROM block_exercises AS sibling
            WHERE sibling.block_id = b.id
        ), 3)
    GROUP BY s.exercise_id, w.performed_on
),

ranked AS (
    SELECT
        exercise_id,
        performed_on,
        value,
        row_number() OVER (
            PARTITION BY exercise_id ORDER BY performed_on ASC
        ) AS from_first,
        row_number() OVER (
            PARTITION BY exercise_id, performed_on < $8 ORDER BY performed_on DESC
        ) AS from_window
    FROM daily
    WHERE value IS NOT NULL
)

SELECT
    exercise_id,
    performed_on,
    value
FROM ranked
WHERE performed_on >= $8 OR from_first = 1 OR from_window = 1
ORDER BY exercise_id ASC, performed_on ASC;
