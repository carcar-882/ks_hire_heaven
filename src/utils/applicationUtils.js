export const APPLICATION_STATUSES = [
  'New',
  'Under Review',
  'Shortlisted',
  'Interview Scheduled',
  'Selected',
  'Rejected'
];

export const normalizeApplicationStatus = (rawStatus) => {
  if (!rawStatus || typeof rawStatus !== 'string') return 'New';
  const lower = rawStatus.trim().toLowerCase();
  if (lower === 'new') return 'New';
  if (lower === 'under review' || lower === 'under_review' || lower === 'pipeline' || lower === 'review') {
    return 'Under Review';
  }
  if (lower === 'shortlisted') return 'Shortlisted';
  if (lower === 'interview scheduled' || lower === 'interview_scheduled' || lower === 'interview') {
    return 'Interview Scheduled';
  }
  if (lower === 'selected' || lower === 'hired' || lower === 'offered') return 'Selected';
  if (lower === 'rejected') return 'Rejected';
  return 'New';
};

export const normalizeApplicationRecord = (app = {}, idx = 0) => {
  const id = app.id !== undefined && app.id !== null && String(app.id).trim() !== ''
    ? app.id
    : (app.application_id || `app_${idx + 1}`);
  const application_id = app.application_id || app.application_number || String(id);
  const application_number = app.application_number || (String(application_id).startsWith('KSHH-') ? application_id : `KSHH-${String(id).padStart(6, '0')}`);
  const status = normalizeApplicationStatus(app.status || app.application_status);
  const appliedAt = app.applied_at || app.created_at || app.dateApplied || '';

  return {
    ...app,
    id,
    application_id,
    application_number,
    job_id: app.job_id || app.jobId || null,
    jobId: app.job_id || app.jobId || null,
    name: app.name || app.applicant_name || '',
    applicant_name: app.applicant_name || app.name || '',
    email: app.email || app.applicant_email || '',
    applicant_email: app.applicant_email || app.email || '',
    phone: app.phone || app.applicant_phone || '',
    applicant_phone: app.applicant_phone || app.phone || '',
    role: app.role || app.job_title || '',
    experience: app.experience || '',
    location: app.location || '',
    currentCTC: app.currentCTC || app.currentctc || '',
    currentctc: app.currentctc || app.currentCTC || '',
    expectedCTC: app.expectedCTC || app.expectedctc || '',
    expectedctc: app.expectedctc || app.expectedCTC || '',
    noticePeriod: app.noticePeriod || app.noticeperiod || '',
    noticeperiod: app.noticeperiod || app.noticePeriod || '',
    message: app.message || app.cover_letter || '',
    cover_letter: app.cover_letter || app.message || '',
    resumeName: app.resumeName || app.resume_name || app.resume?.name || '',
    resume_name: app.resume_name || app.resumeName || app.resume?.name || '',
    resume_url: app.resume_url || null,
    resume_data: app.resume_data || null,
    status,
    application_status: status,
    applied_at: appliedAt,
    created_at: app.created_at || appliedAt,
    dateApplied: appliedAt
  };
};

export const countApplicationsForJob = (applications = [], job = {}) => {
  if (!Array.isArray(applications) || !job) return 0;
  const targetId = job.id !== undefined && job.id !== null ? String(job.id) : '';
  const targetSlug = job.job_id ? String(job.job_id) : '';
  const targetTitle = (job.title || '').trim().toLowerCase();

  return applications.filter((app) => {
    const appJobId = app.job_id !== undefined && app.job_id !== null ? String(app.job_id) : '';
    if (appJobId && ((targetId && appJobId === targetId) || (targetSlug && appJobId === targetSlug))) {
      return true;
    }
    if (!appJobId && targetTitle && (app.role || '').trim().toLowerCase() === targetTitle) {
      return true;
    }
    return false;
  }).length;
};

export const doesApplicationMatchJob = (app, jobFilterValue, jobs = []) => {
  if (!jobFilterValue || jobFilterValue === 'All Jobs') return true;
  const filterStr = String(jobFilterValue).trim();
  const appJobId = app.job_id !== undefined && app.job_id !== null ? String(app.job_id) : '';
  const appRole = (app.role || '').trim();

  if (appJobId && appJobId === filterStr) return true;
  if (appRole.toLowerCase() === filterStr.toLowerCase()) return true;

  const matchedJob = jobs.find(
    (j) => String(j.id) === filterStr || String(j.job_id) === filterStr || (j.title || '').toLowerCase() === filterStr.toLowerCase()
  );
  if (matchedJob) {
    if (appJobId && (appJobId === String(matchedJob.id) || appJobId === String(matchedJob.job_id))) {
      return true;
    }
    if (!appJobId && appRole.toLowerCase() === (matchedJob.title || '').trim().toLowerCase()) {
      return true;
    }
  }
  return false;
};
