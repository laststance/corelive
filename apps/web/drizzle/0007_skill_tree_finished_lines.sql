ALTER TABLE "NodeAssignment" ADD COLUMN "completedId" integer;--> statement-breakpoint
ALTER TABLE "NodeAssignment" ADD CONSTRAINT "NodeAssignment_completedId_fkey" FOREIGN KEY ("completedId") REFERENCES "public"."Completed"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "NodeAssignment_completedId_key" ON "NodeAssignment" USING btree ("completedId");--> statement-breakpoint
ALTER TABLE "NodeAssignment" ADD CONSTRAINT "NodeAssignment_one_source_check" CHECK ("NodeAssignment"."todoId" IS NULL OR "NodeAssignment"."completedId" IS NULL);