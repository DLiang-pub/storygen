CREATE TABLE `storygen_generation_ledger` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`recorded_at` integer NOT NULL,
	`stage` text NOT NULL,
	`outcome` text NOT NULL,
	`attempt` integer NOT NULL,
	`codes` text NOT NULL,
	`total_words` integer NOT NULL,
	`stage_ms` integer NOT NULL,
	`total_ms` integer NOT NULL,
	`scenario` text NOT NULL,
	`bad_guy` text NOT NULL,
	`expires_at` integer NOT NULL
);
