CREATE TABLE `ranked_solution_bests` (
	`problem_slug` text NOT NULL,
	`problem_version` integer NOT NULL,
	`ranking_version` integer NOT NULL,
	`grader_version` text NOT NULL,
	`metric_id` text NOT NULL,
	`user_id` text NOT NULL,
	`submission_id` text NOT NULL,
	`value` real NOT NULL,
	`sort_value` real NOT NULL,
	PRIMARY KEY(`problem_slug`, `problem_version`, `ranking_version`, `grader_version`, `metric_id`, `user_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`submission_id`) REFERENCES `submissions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_ranked_solution_order` ON `ranked_solution_bests` (`problem_slug`,`problem_version`,`ranking_version`,`grader_version`,`metric_id`,`sort_value`,`user_id`);