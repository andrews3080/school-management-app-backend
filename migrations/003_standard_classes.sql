-- ─────────────────────────────────────────────
-- 003: Standard Ghanaian basic-school classes, in school order:
--   KG 1, KG 2, Class 1 … Class 6, JHS 1, JHS 2, JHS 3
--
--  1. Tidies spellings of these names ("jhs2", "Jhs 2", "kg1" → "JHS 2", "KG 1").
--     Students and teacher assignments follow automatically (ON UPDATE CASCADE).
--  2. Adds any of these classes that don't exist yet.
--  3. Puts EVERY class in school order:
--       Crèche → Nursery → KG → Class/Primary/Basic → JHS → SHS
--     then by number. Classes with other names go after, in their old order.
--
-- Runs once (npm run migrate records it in schema_migrations).
-- ─────────────────────────────────────────────
BEGIN;

-- The standard names
CREATE TEMP TABLE standard_classes (name VARCHAR(50)) ON COMMIT DROP;
INSERT INTO standard_classes (name) VALUES
  ('KG 1'), ('KG 2'),
  ('Class 1'), ('Class 2'), ('Class 3'), ('Class 4'), ('Class 5'), ('Class 6'),
  ('JHS 1'), ('JHS 2'), ('JHS 3');

-- 1. Fix spellings: same letters and number, ignoring case and spaces
--    (only when the correctly spelled class doesn't already exist)
UPDATE classes c
SET name = sc.name
FROM standard_classes sc
WHERE LOWER(REPLACE(c.name, ' ', '')) = LOWER(REPLACE(sc.name, ' ', ''))
  AND c.name <> sc.name
  AND NOT EXISTS (SELECT 1 FROM classes x WHERE x.name = sc.name);

-- 2. Add the missing ones (their position is set in step 3)
INSERT INTO classes (name, sort_order)
SELECT sc.name, 0 FROM standard_classes sc
WHERE NOT EXISTS (SELECT 1 FROM classes c WHERE LOWER(c.name) = LOWER(sc.name));

-- 3. Re-number every class in school order: 10, 20, 30, ...
WITH ranked AS (
  SELECT id,
         CASE
           WHEN name ~* '^(cr[eè]che|day ?care|pre-?school)' THEN 0
           WHEN name ~* '^(nursery|nur\M)'                  THEN 1
           WHEN name ~* '^(kg|kindergarten)'                 THEN 2
           WHEN name ~* '^(class|primary|basic|grade)'       THEN 3
           WHEN name ~* '^(jhs|jss|junior)'                  THEN 4
           WHEN name ~* '^(shs|sss|senior)'                  THEN 5
           ELSE 9                                             -- other names: at the end
         END AS level,
         COALESCE(SUBSTRING(name FROM '[0-9]+')::int, 0) AS num,
         sort_order AS old_order
  FROM classes
)
UPDATE classes c
SET sort_order = r.pos * 10
FROM (
  SELECT id, ROW_NUMBER() OVER (ORDER BY level, CASE WHEN level = 9 THEN 0 ELSE num END, old_order, id) AS pos
  FROM ranked
) r
WHERE c.id = r.id;

COMMIT;
