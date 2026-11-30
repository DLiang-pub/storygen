CREATE TABLE `storygen_claude_streams` (
	`id` text PRIMARY KEY NOT NULL,
	`claim_key` text NOT NULL,
	`status` text NOT NULL,
	`text` text NOT NULL,
	`error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `storygen_claude_streams_claim_key_unique` ON `storygen_claude_streams` (`claim_key`);