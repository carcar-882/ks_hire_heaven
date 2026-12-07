-- Incremental verification & integrity migration for Supabase project: gzspuubdjcllvejfqcmz
-- Preserves all existing tables, job postings, applications, statuses, and resume references.

-- 1. Ensure jobs.job_id is unique so applications.job_id can reference it reliably (1-to-many)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'jobs_job_id_unique'
  ) THEN
    ALTER TABLE public.jobs ADD CONSTRAINT jobs_job_id_unique UNIQUE (job_id);
  END IF;
EXCEPTION WHEN others THEN
  NULL;
END $$;

-- 2. Ensure applications.job_id is NEVER unique (ONE JOB -> MANY APPLICATIONS)
DROP INDEX IF EXISTS applications_job_id_key;
ALTER TABLE public.applications DROP CONSTRAINT IF EXISTS applications_job_id_key;

-- 3. Non-unique lookup index for fast per-job applicant queries
CREATE INDEX IF NOT EXISTS idx_applications_job_id ON public.applications (job_id);
CREATE INDEX IF NOT EXISTS idx_applications_created_at ON public.applications (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON public.jobs (status);

-- 4. Foreign key relationship (allow NULL for general applications; ON UPDATE CASCADE, ON DELETE SET NULL so existing applications are never accidentally wiped)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_name = 'applications' AND constraint_type = 'FOREIGN KEY'
  ) THEN
    ALTER TABLE public.applications
      ADD CONSTRAINT fk_applications_job_id
      FOREIGN KEY (job_id) REFERENCES public.jobs (job_id)
      ON UPDATE CASCADE
      ON DELETE SET NULL;
  END IF;
EXCEPTION WHEN others THEN
  NULL;
END $$;
