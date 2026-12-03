ALTER TABLE "sub_responses" ADD COLUMN "image_media_id" uuid;--> statement-breakpoint
ALTER TABLE "sub_responses" ADD COLUMN "image_alt" text;--> statement-breakpoint
ALTER TABLE "sub_responses" ADD COLUMN "image_align" text DEFAULT 'top' NOT NULL;--> statement-breakpoint
ALTER TABLE "sub_responses" ADD CONSTRAINT "sub_responses_image_media_id_media_id_fk" FOREIGN KEY ("image_media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sub_responses" ADD CONSTRAINT "sub_responses_image_align_valid" CHECK ("sub_responses"."image_align" in ('left', 'right', 'top', 'bottom'));