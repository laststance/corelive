-- EXP+ took the place of Skill Tree, and nothing reads these tables any more. Two kinds of writing could stand only
-- here, so this counts them first. When there is one, it stops with the numbers and changes nothing.
DO $$
DECLARE
	texts_of_lines integer;
	skills_of_a_person integer;
BEGIN
	-- Nobody writes between the count and the drop.
	LOCK TABLE "SkillTree", "SkillNode", "NodeEdge", "NodeAssignment" IN ACCESS EXCLUSIVE MODE;
	LOCK TABLE "Category", "Todo", "Completed" IN SHARE MODE;

	-- A skill kept the words of a finished line from that moment. They stand only here when the line is gone, or when it
	-- has other words today.
	SELECT count(*) INTO texts_of_lines
	FROM "NodeAssignment" assignment
	WHERE NOT EXISTS (
			SELECT 1 FROM "Todo" task
			WHERE task.id = assignment."todoId" AND task.text = assignment."todoText"
		)
		AND NOT EXISTS (
			SELECT 1 FROM "Completed" line
			WHERE line.id = assignment."completedId" AND line.title = assignment."todoText"
		);

	-- A skill with a description, or with a name that neither a category of the account has nor the program gave: the
	-- first version put the same 28 skills into every tree. A tree with one more, or with one name twice, was changed.
	SELECT count(*) INTO skills_of_a_person
	FROM "SkillNode" skill
	JOIN "SkillTree" tree ON tree.id = skill."skillTreeId"
	WHERE coalesce(skill.description, '') <> ''
		OR NOT (
			EXISTS (
				SELECT 1 FROM "Category" category
				WHERE category."userId" = tree."userId" AND category.name = skill.name
			)
			OR (
				tree."templateKey" IS NOT DISTINCT FROM 'backend-developer-core'
				AND (
					SELECT count(*) = 28 AND count(DISTINCT other.name) = 28
					FROM "SkillNode" other
					WHERE other."skillTreeId" = tree.id
				)
				AND skill.name IN (
					'Auth', 'Caching', 'CI/CD', 'DNS', 'Docker', 'Git', 'Go', 'GraphQL', 'gRPC', 'HTTP',
					'Integration Tests', 'Internet', 'JavaScript', 'Kubernetes', 'Message Queues', 'Microservices',
					'MongoDB', 'Monitoring', 'PostgreSQL', 'Python', 'Redis', 'REST APIs', 'Rust', 'Scaling', 'Security',
					'SQL', 'Terminal', 'Unit Tests'
				)
			)
		);

	-- The program gave these two names to trees, and nobody could write another one.
	SELECT skills_of_a_person + count(*) INTO skills_of_a_person
	FROM "SkillTree"
	WHERE name NOT IN ('Skill Tree', 'Backend Developer Core');

	-- A skill under another one. Only the ready-made trees may have that: they became ordinary ones before their first
	-- change.
	SELECT skills_of_a_person + count(*) INTO skills_of_a_person
	FROM "NodeEdge" edge
	JOIN "SkillTree" tree ON tree.id = edge."skillTreeId"
	WHERE tree."templateKey" IS DISTINCT FROM 'backend-developer-core';

	IF texts_of_lines > 0 OR skills_of_a_person > 0 THEN
		RAISE EXCEPTION 'Nothing was dropped. Only in these tables: % texts of finished lines, % skills, names of trees and places that a person made',
			texts_of_lines, skills_of_a_person;
	END IF;
END $$;--> statement-breakpoint
DROP TABLE "NodeAssignment";--> statement-breakpoint
DROP TABLE "NodeEdge";--> statement-breakpoint
DROP TABLE "SkillNode";--> statement-breakpoint
DROP TABLE "SkillTree";
