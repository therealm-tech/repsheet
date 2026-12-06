-- Whether account $3 writes workout $1 of user $2: acting for its owner, or
-- the coach it is coached by while the owner still has them. Deleting it, its
-- coach and its shares stay with whoever acts for the owner.
CREATE FUNCTION edits_workout(UUID, UUID, UUID) RETURNS BOOLEAN
LANGUAGE sql
STABLE
PARALLEL SAFE
RETURN acts_for($2, $3)
OR (
    EXISTS (
        SELECT 1 FROM workout_coaching AS wc
        WHERE wc.workout_id = $1 AND wc.coach_id = $3
    )
    AND EXISTS (
        SELECT 1 FROM coaching_links AS cl
        WHERE cl.athlete_id = $2 AND cl.coach_id = $3
    )
);
