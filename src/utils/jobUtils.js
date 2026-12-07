export const VALID_JOB_STATUSES = ['Draft', 'Published', 'Closed', 'Archived'];

export const normalizeJobStatus = (rawStatus, fallback = 'Draft') => {
  if (rawStatus === undefined || rawStatus === null || String(rawStatus).trim() === '') {
    return fallback;
  }
  const lower = String(rawStatus).trim().toLowerCase();
  if (lower === 'published' || lower === 'publish' || lower === 'active' || lower === 'live') return 'Published';
  if (lower === 'draft' || lower === 'unpublished' || lower === 'unpublish') return 'Draft';
  if (lower === 'closed' || lower === 'close') return 'Closed';
  if (lower === 'archived' || lower === 'archive') return 'Archived';
  return fallback;
};

export const parseSalaryRange = (salaryStr = '') => {
  if (!salaryStr || typeof salaryStr !== 'string') return { min: '', max: '' };
  const matches = salaryStr.match(/\d+(?:\.\d+)?/g);
  if (!matches || matches.length === 0) return { min: '', max: '' };
  if (matches.length === 1) return { min: matches[0], max: matches[0] };
  return { min: matches[0], max: matches[1] };
};

export const formatJobSalary = (job = {}) => {
  if (job.salary_min !== undefined && job.salary_min !== '' && job.salary_max !== undefined && job.salary_max !== '') {
    const currency = job.salary_currency === 'USD' ? '$' : (job.salary_currency === 'INR' || !job.salary_currency ? '₹' : `${job.salary_currency} `);
    const period = job.salary_period || 'LPA';
    return `${currency}${job.salary_min}–${job.salary_max} ${period}`;
  }
  if (job.salary && String(job.salary).trim()) return String(job.salary).trim();
  if (job.package && String(job.package).trim()) return String(job.package).trim();
  return 'Competitive';
};

export const normalizeStringArray = (val) => {
  if (!Array.isArray(val)) {
    if (typeof val === 'string' && val.trim()) {
      return val.split(',').map(s => s.trim()).filter(Boolean);
    }
    return [];
  }
  return Array.from(new Set(val.map(v => (typeof v === 'string' ? v.trim() : '')).filter(Boolean)));
};

export const normalizeJobRecord = (job = {}, idx = 0, options = {}) => {
  const defaultStatus = options.defaultStatus !== undefined ? options.defaultStatus : 'Draft';
  const rawSalary = job.salary || job.package || '';
  const parsedRange = parseSalaryRange(rawSalary);
  const salary_min = job.salary_min !== undefined && job.salary_min !== '' ? String(job.salary_min).trim() : parsedRange.min;
  const salary_max = job.salary_max !== undefined && job.salary_max !== '' ? String(job.salary_max).trim() : parsedRange.max;
  const salary_currency = job.salary_currency || (rawSalary.includes('$') || rawSalary.includes('USD') ? 'USD' : 'INR');
  const salary_period = job.salary_period || (rawSalary.toLowerCase().includes('month') ? 'Per Month' : 'LPA');

  const skills = normalizeStringArray(
    Array.isArray(job.required_skills) && job.required_skills.length > 0
      ? job.required_skills
      : Array.isArray(job.requiredSkills) && job.requiredSkills.length > 0
        ? job.requiredSkills
        : job.technologies
  );

  const responsibilities = normalizeStringArray(job.responsibilities);
  const parsedOpenings = Number.parseInt(job.openings, 10);
  const openings = Number.isFinite(parsedOpenings) && parsedOpenings > 0 ? parsedOpenings : 1;

  const hasArchivedAt = Boolean(job.archived_at && String(job.archived_at).trim() && String(job.archived_at).trim() !== 'null');
  const candidateStatus = job.status ?? job.jobStatus ?? job.job_status;
  let status = normalizeJobStatus(candidateStatus, defaultStatus);
  if (hasArchivedAt && status !== 'Published' && status !== 'Draft' && status !== 'Closed') {
    status = 'Archived';
  }

  const id = job.id !== undefined && job.id !== null && String(job.id).trim() !== ''
    ? job.id
    : (job.job_id || `job_${idx + 1}`);
  const job_id = job.job_id && String(job.job_id).trim() !== ''
    ? String(job.job_id).trim()
    : String(id);

  const formattedSalary = formatJobSalary({
    salary_min,
    salary_max,
    salary_currency,
    salary_period,
    salary: job.salary,
    package: job.package
  });

  const normalized = {
    ...job,
    id,
    job_id,
    title: (job.title || '').trim(),
    description: (job.description || job.shortDescription || '').trim(),
    department: (job.department || job.category || 'Engineering').trim(),
    category: (job.category || job.department || 'Engineering').trim(),
    location: (job.location || 'Hyderabad').trim(),
    employment_type: (job.employment_type || 'Full Time').trim(),
    experience: (job.experience || 'Experienced').trim(),
    salary_currency,
    salary_period,
    salary_min,
    salary_max,
    salary: formattedSalary,
    package: formattedSalary,
    openings,
    application_deadline: job.application_deadline ? String(job.application_deadline).trim() : '',
    responsibilities,
    required_skills: skills,
    requiredSkills: skills,
    status
  };

  if (!hasArchivedAt) {
    delete normalized.archived_at;
  }

  return normalized;
};

/**
 * Safely merges a partial or full update payload onto an existing job record
 * without ever resetting an existing status to Draft when status is omitted/null.
 */
export const mergeJobUpdate = (existing = {}, incoming = {}, idx = 0) => {
  const sanitizedIncoming = { ...incoming };

  // Never overwrite existing fields with undefined or empty-status nulls
  Object.keys(sanitizedIncoming).forEach((key) => {
    if (sanitizedIncoming[key] === undefined) {
      delete sanitizedIncoming[key];
    }
  });

  const incomingStatusRaw =
    sanitizedIncoming.status ?? sanitizedIncoming.jobStatus ?? sanitizedIncoming.job_status;

  const existingStatus = normalizeJobStatus(
    existing.status ?? existing.jobStatus ?? existing.job_status,
    'Draft'
  );

  // A missing/null/empty status in an update MUST preserve existing.status
  const resolvedStatus =
    incomingStatusRaw !== undefined &&
    incomingStatusRaw !== null &&
    String(incomingStatusRaw).trim() !== ''
      ? normalizeJobStatus(incomingStatusRaw, existingStatus)
      : existingStatus;

  const merged = {
    ...existing,
    ...sanitizedIncoming,
    id: existing.id !== undefined ? existing.id : sanitizedIncoming.id,
    job_id: existing.job_id || sanitizedIncoming.job_id || existing.id,
    status: resolvedStatus,
    created_at: existing.created_at || sanitizedIncoming.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  // Clear archived_at when job is set to Published, Draft, or Closed (or archived_at explicitly null)
  if (
    sanitizedIncoming.archived_at === null ||
    (resolvedStatus !== 'Archived' && !sanitizedIncoming.archived_at)
  ) {
    delete merged.archived_at;
  }

  return normalizeJobRecord(merged, idx, { defaultStatus: resolvedStatus });
};

export const isJobExpired = (job, now = new Date()) => {
  if (!job || !job.application_deadline) return false;
  const deadlineStr = String(job.application_deadline).trim();
  if (!deadlineStr) return false;
  const parsed = new Date(`${deadlineStr}T23:59:59.999`);
  if (Number.isNaN(parsed.getTime())) return false;
  return now.getTime() > parsed.getTime();
};

export const isJobPubliclyAvailable = (job, now = new Date()) => {
  if (!job || typeof job !== 'object') return false;
  if (job.archived_at) return false;
  if (normalizeJobStatus(job.status, '') !== 'Published') return false;
  if (isJobExpired(job, now)) return false;
  return true;
};

export const validateJobPayload = (job = {}) => {
  const errors = {};
  const title = typeof job.title === 'string' ? job.title.trim() : '';
  const description = typeof (job.description || job.shortDescription) === 'string'
    ? (job.description || job.shortDescription).trim()
    : '';
  const location = typeof job.location === 'string' ? job.location.trim() : '';
  const department = typeof (job.department || job.category) === 'string'
    ? (job.department || job.category).trim()
    : '';
  const responsibilities = normalizeStringArray(job.responsibilities);
  const skills = normalizeStringArray(
    Array.isArray(job.required_skills) && job.required_skills.length > 0
      ? job.required_skills
      : job.requiredSkills
  );

  if (!title) errors.title = 'Job Title is required.';
  if (!description) errors.description = 'Job Description is required.';
  if (!location) errors.location = 'Job Location is required.';
  if (!department) errors.department = 'Job Category / Department is required.';
  if (responsibilities.length === 0) errors.responsibilities = 'At least one responsibility is required.';
  if (skills.length === 0) errors.required_skills = 'At least one required skill is required.';

  const minVal = job.salary_min !== undefined && job.salary_min !== '' ? Number(job.salary_min) : null;
  const maxVal = job.salary_max !== undefined && job.salary_max !== '' ? Number(job.salary_max) : null;

  if (minVal === null || Number.isNaN(minVal) || minVal < 0) {
    errors.salary_min = 'Valid minimum salary is required.';
  }
  if (maxVal === null || Number.isNaN(maxVal) || maxVal < 0) {
    errors.salary_max = 'Valid maximum salary is required.';
  }
  if (minVal !== null && maxVal !== null && !Number.isNaN(minVal) && !Number.isNaN(maxVal) && minVal > maxVal) {
    errors.salary_max = 'Maximum salary must be greater than or equal to minimum salary.';
  }

  if (job.openings !== undefined && job.openings !== '') {
    const op = Number(job.openings);
    if (!Number.isInteger(op) || op < 1) {
      errors.openings = 'Number of openings must be a whole number of at least 1.';
    }
  }

  if (job.application_deadline) {
    const d = String(job.application_deadline).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(new Date(`${d}T00:00:00`).getTime())) {
      errors.application_deadline = 'Application deadline must be a valid YYYY-MM-DD date.';
    }
  }

  const normalizedStatus = job.status ? normalizeJobStatus(job.status, null) : null;
  if (job.status && !normalizedStatus) {
    errors.status = `Status must be one of: ${VALID_JOB_STATUSES.join(', ')}.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors
  };
};

export const parseExperienceBounds = (expStr = '') => {
  const lower = String(expStr || '').toLowerCase().trim();
  if (!lower) return null;
  if (lower.includes('fresher') || lower.includes('entry')) {
    return { min: 0, max: 1, isFresher: true };
  }
  const nums = lower.match(/\d+(?:\.\d+)?/g)?.map(Number) || [];
  if (nums.length === 0) return null;
  if (lower.includes('+') || nums.length === 1) {
    const min = nums[0];
    const max = lower.includes('+') ? Infinity : nums[0];
    return { min, max, isFresher: min === 0 };
  }
  return { min: Math.min(nums[0], nums[1]), max: Math.max(nums[0], nums[1]), isFresher: nums[0] === 0 };
};

export const matchesExperienceFilter = (jobExperience, filterValue) => {
  if (!filterValue || filterValue === 'All Experience') return true;
  const bounds = parseExperienceBounds(jobExperience);
  if (!bounds) return false;

  if (filterValue === 'Freshers') return bounds.isFresher || bounds.min === 0;
  if (filterValue === '3–5 Years') return bounds.max >= 3 && bounds.min <= 5;
  if (filterValue === '5–8 Years') return bounds.max >= 5 && bounds.min <= 8;
  if (filterValue === '8–10 Years') return bounds.max >= 8 && bounds.min <= 10;
  if (filterValue === '10+ Years') return bounds.max >= 10;
  return true;
};
