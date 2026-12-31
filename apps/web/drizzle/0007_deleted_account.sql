CREATE TABLE "DeletedAccount" (
	"clerkId" text PRIMARY KEY NOT NULL,
	"deletedAt" timestamp (3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
