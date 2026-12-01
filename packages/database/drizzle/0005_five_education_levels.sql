-- Education levels change from High School, Undergraduate, Graduate to High School, Associate, Bachelor, Master, PhD.
-- This converts a database that holds the old names and keeps every link. A database without them is left as it is:
-- the seed creates the five rows there.
INSERT INTO "education_levels" ("name", "sort_order")
SELECT v."name", v."sort_order" FROM (VALUES ('Associate', 2), ('PhD', 5)) AS v("name", "sort_order")
WHERE EXISTS (SELECT 1 FROM "education_levels" WHERE "name" IN ('Undergraduate', 'Graduate'))
ON CONFLICT ("name") DO UPDATE SET "sort_order" = EXCLUDED."sort_order";--> statement-breakpoint
-- The old Graduate covered master's and doctoral study, so each of its links also gets PhD.
INSERT INTO "opportunity_education_levels" ("opportunity_id", "education_level_id")
SELECT link."opportunity_id", phd."id" FROM "opportunity_education_levels" link
JOIN "education_levels" graduate ON graduate."id" = link."education_level_id" AND graduate."name" = 'Graduate'
JOIN "education_levels" phd ON phd."name" = 'PhD'
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "user_education_levels" ("user_id", "education_level_id")
SELECT link."user_id", phd."id" FROM "user_education_levels" link
JOIN "education_levels" graduate ON graduate."id" = link."education_level_id" AND graduate."name" = 'Graduate'
JOIN "education_levels" phd ON phd."name" = 'PhD'
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "education_levels" SET "name" = 'Bachelor', "sort_order" = 3 WHERE "name" = 'Undergraduate';--> statement-breakpoint
UPDATE "education_levels" SET "name" = 'Master', "sort_order" = 4 WHERE "name" = 'Graduate';
