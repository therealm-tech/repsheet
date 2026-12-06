-- The rear-delt row, lateral lunges and decline push-ups join the catalog as
-- movements of their own, so their loads keep their own history. A catalog
-- exercise a super admin already gave one of these names is kept.
INSERT INTO exercises (
    name_fr, name_en, modes, default_mode, load, equipment, default_equipment, unilateral
) VALUES
(
    'Rowing deltoïdes postérieurs', 'Rear delt row', ARRAY['reps'], 'reps', 'required',
    ARRAY['dumbbell', 'barbell'], 'dumbbell', FALSE
),
(
    'Fentes latérales', 'Lateral lunges', ARRAY['reps'], 'reps', 'required',
    ARRAY['dumbbell', 'barbell'], 'dumbbell', TRUE
),
(
    'Pompes déclinées', 'Decline push-ups', ARRAY['reps', 'time'], 'reps', 'optional',
    ARRAY['bodyweight'], 'bodyweight', FALSE
)
ON CONFLICT DO NOTHING;
