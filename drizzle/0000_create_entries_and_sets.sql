CREATE TABLE "entries" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "entries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" text COLLATE "C" NOT NULL,
	"exercise_name" text COLLATE "C" NOT NULL,
	"exercise" text COLLATE "C" NOT NULL,
	"training_day" date NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"idempotency_key" text COLLATE "C",
	"position" integer NOT NULL,
	CONSTRAINT "entries_key_position_unique" UNIQUE("user_id","idempotency_key","position"),
	CONSTRAINT "entries_copied_columns_unique" UNIQUE("id","user_id","exercise","training_day")
);
--> statement-breakpoint
CREATE TABLE "sets" (
	"entry_id" bigint NOT NULL,
	"set_number" integer NOT NULL,
	"user_id" text COLLATE "C" NOT NULL,
	"exercise" text COLLATE "C" NOT NULL,
	"training_day" date NOT NULL,
	"reps" integer NOT NULL,
	"weight" numeric NOT NULL,
	"unit" text COLLATE "C" NOT NULL,
	"weight_kg" numeric NOT NULL,
	CONSTRAINT "sets_primary_key" PRIMARY KEY("entry_id","set_number"),
	CONSTRAINT "sets_weight_kg_check" CHECK ("sets"."weight_kg" between 0 and 5000),
	CONSTRAINT "sets_reps_check" CHECK ("sets"."reps" between 0 and 10000)
);
--> statement-breakpoint
ALTER TABLE "sets" ADD CONSTRAINT "sets_entry_foreign_key" FOREIGN KEY ("entry_id","user_id","exercise","training_day") REFERENCES "public"."entries"("id","user_id","exercise","training_day") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entries_history_index" ON "entries" USING btree ("user_id","training_day","id");--> statement-breakpoint
CREATE INDEX "sets_period_index" ON "sets" USING btree ("user_id","exercise","training_day");--> statement-breakpoint
CREATE INDEX "sets_max_weight_index" ON "sets" USING btree ("user_id","exercise","weight_kg" desc,"training_day","entry_id","set_number") WHERE "sets"."reps" > 0;--> statement-breakpoint
CREATE INDEX "sets_max_volume_index" ON "sets" USING btree ("user_id","exercise",("weight_kg" * "reps") desc,"training_day","entry_id","set_number") WHERE "sets"."reps" > 0;--> statement-breakpoint
CREATE INDEX "sets_estimated_1rm_index" ON "sets" USING btree ("user_id","exercise",("weight_kg" * (30 + "reps")) desc,"training_day","entry_id","set_number") WHERE "sets"."reps" > 0;