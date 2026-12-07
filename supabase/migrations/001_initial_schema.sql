-- ============================================================================
-- KS Hire Heaven - Initial Persistent Supabase Schema & Row Level Security
-- ============================================================================

-- 1. JOBS TABLE
CREATE TABLE IF NOT EXISTS public.jobs (
  id TEXT PRIMARY KEY,
  job_id TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT 'Engineering',
  category TEXT,
  description TEXT NOT NULL DEFAULT '',
  short_description TEXT,
  responsibilities JSONB NOT NULL DEFAULT '[]'::jsonb,
  required_skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  location TEXT NOT NULL DEFAULT 'Hyderabad',
  experience TEXT NOT NULL DEFAULT 'Experienced',
  employment_type TEXT NOT NULL DEFAULT 'Full Time',
  salary TEXT,
  package TEXT,
  salary_min TEXT,
  salary_max TEXT,
  salary_currency TEXT NOT NULL DEFAULT 'INR',
  salary_period TEXT NOT NULL DEFAULT 'LPA',
  openings INTEGER NOT NULL DEFAULT 1 CHECK (openings >= 1),
  application_deadline TEXT,
  badge TEXT,
  project TEXT,
  project_tenure TEXT,
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Published', 'Closed', 'Archived')),
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_jobs_status ON public.jobs (status);
CREATE INDEX IF NOT EXISTS idx_jobs_job_id ON public.jobs (job_id);
CREATE INDEX IF NOT EXISTS idx_jobs_updated_at ON public.jobs (updated_at DESC);

-- 2. APPLICATIONS TABLE
CREATE TABLE IF NOT EXISTS public.applications (
  id BIGSERIAL PRIMARY KEY,
  application_number TEXT UNIQUE NOT NULL,
  job_id TEXT REFERENCES public.jobs(job_id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  role TEXT NOT NULL,
  experience TEXT NOT NULL,
  location TEXT NOT NULL,
  currentctc TEXT,
  expectedctc TEXT,
  noticeperiod TEXT NOT NULL,
  message TEXT,
  resume_name TEXT,
  resume_url TEXT,
  resume_data TEXT,
  status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'Pipeline', 'Shortlisted', 'Interview', 'Selected', 'Rejected', 'Hired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_applications_job_id ON public.applications (job_id);
CREATE INDEX IF NOT EXISTS idx_applications_status ON public.applications (status);
CREATE INDEX IF NOT EXISTS idx_applications_created_at ON public.applications (created_at DESC);

-- 3. WEBSITE CMS SETTINGS TABLE (Singleton Row id = 1)
CREATE TABLE IF NOT EXISTS public.settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  company_name TEXT NOT NULL,
  tagline TEXT,
  description TEXT,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  whatsapp TEXT,
  address TEXT,
  office_location TEXT,
  maps_link TEXT,
  cin TEXT,
  incorporation_date TEXT,
  linkedin TEXT,
  instagram TEXT,
  x TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. RECRUITERS TABLE
CREATE TABLE IF NOT EXISTS public.recruiters (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT,
  role TEXT DEFAULT 'HR Recruiter',
  assigned_jobs INTEGER NOT NULL DEFAULT 0,
  total_candidates INTEGER NOT NULL DEFAULT 0,
  hiring_rate TEXT DEFAULT '0%',
  status TEXT NOT NULL DEFAULT 'Active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. INTERVIEWS TABLE
CREATE TABLE IF NOT EXISTS public.interviews (
  id BIGSERIAL PRIMARY KEY,
  application_id BIGINT REFERENCES public.applications(id) ON DELETE CASCADE,
  candidate TEXT NOT NULL,
  job TEXT NOT NULL,
  round TEXT DEFAULT 'Technical',
  date TEXT,
  time TEXT,
  interviewer TEXT,
  meeting_link TEXT,
  status TEXT NOT NULL DEFAULT 'Scheduled',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. UPDATED_AT TIMESTAMP HELPER (Never touches status!)
CREATE OR REPLACE FUNCTION public.set_updated_at_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_jobs_updated_at ON public.jobs;
CREATE TRIGGER trg_jobs_updated_at
  BEFORE UPDATE ON public.jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at_timestamp();

DROP TRIGGER IF EXISTS trg_applications_updated_at ON public.applications;
CREATE TRIGGER trg_applications_updated_at
  BEFORE UPDATE ON public.applications
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at_timestamp();

DROP TRIGGER IF EXISTS trg_settings_updated_at ON public.settings;
CREATE TRIGGER trg_settings_updated_at
  BEFORE UPDATE ON public.settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at_timestamp();

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recruiters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interviews ENABLE ROW LEVEL SECURITY;

-- JOBS POLICIES:
-- Public users (anon & authenticated) can ONLY read non-archived Published jobs
DROP POLICY IF EXISTS "Public can read published jobs" ON public.jobs;
CREATE POLICY "Public can read published jobs"
  ON public.jobs
  FOR SELECT
  TO anon, authenticated
  USING (status = 'Published' AND archived_at IS NULL);

-- Service role / admin JWT has full access
DROP POLICY IF EXISTS "Admins manage all jobs" ON public.jobs;
CREATE POLICY "Admins manage all jobs"
  ON public.jobs
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- APPLICATIONS POLICIES:
-- Public users CANNOT read, update, or delete applicant records
-- Public users can ONLY submit applications for general applications or active Published jobs
DROP POLICY IF EXISTS "Public can apply to published jobs" ON public.applications;
CREATE POLICY "Public can apply to published jobs"
  ON public.applications
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    job_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.jobs j
      WHERE j.job_id = applications.job_id
        AND j.status = 'Published'
        AND j.archived_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Admins manage all applications" ON public.applications;
CREATE POLICY "Admins manage all applications"
  ON public.applications
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- SETTINGS POLICIES:
DROP POLICY IF EXISTS "Public can read website settings" ON public.settings;
CREATE POLICY "Public can read website settings"
  ON public.settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins manage website settings" ON public.settings;
CREATE POLICY "Admins manage website settings"
  ON public.settings
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- RECRUITERS & INTERVIEWS POLICIES (Admin / service_role only):
DROP POLICY IF EXISTS "Admins manage recruiters" ON public.recruiters;
CREATE POLICY "Admins manage recruiters"
  ON public.recruiters
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Admins manage interviews" ON public.interviews;
CREATE POLICY "Admins manage interviews"
  ON public.interviews
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- STORAGE BUCKET FOR APPLICANT RESUMES (Private bucket; accessed via signed backend routes)
INSERT INTO storage.buckets (id, name, public)
VALUES ('resumes', 'resumes', false)
ON CONFLICT (id) DO NOTHING;
