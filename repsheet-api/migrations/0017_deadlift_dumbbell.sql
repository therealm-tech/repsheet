-- The deadlift can also be done with dumbbells. The barbell stays its default
-- equipment. It is found by its seeded French name, so one a super admin
-- renamed, or already gave dumbbells, is left as it is.
UPDATE exercises AS e
SET equipment = array_append(e.equipment, 'dumbbell')
WHERE
    e.owner_id IS NULL
    AND e.name_fr = 'Soulevé de terre'
    AND NOT 'dumbbell' = any(e.equipment);
