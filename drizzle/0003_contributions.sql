CREATE TABLE `contributions` (
	`id` text PRIMARY KEY NOT NULL,
	`submission_id` text,
	`kind` text NOT NULL,
	`track` text NOT NULL,
	`title` text NOT NULL,
	`problem_slug` text,
	`body` text NOT NULL,
	`source` text,
	`user_id` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_contributions_submission_id` ON `contributions` (`submission_id`);--> statement-breakpoint
CREATE INDEX `idx_contributions_status_created` ON `contributions` (`status`,`created_at`);