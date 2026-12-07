import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import fs from 'fs';
import crypto from 'crypto';
import {
  normalizeJobRecord,
  normalizeJobStatus,
  mergeJobUpdate,
  validateJobPayload,
  isJobPubliclyAvailable,
  isJobExpired,
  matchesExperienceFilter
} from '../src/utils/jobUtils.js';
import {
  APPLICATION_STATUSES,
  normalizeApplicationStatus,
  normalizeApplicationRecord,
  doesApplicationMatchJob
} from '../src/utils/applicationUtils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const require = createRequire(import.meta.url);

const jsonServer = require('json-server');
const cors = require('cors');

const defaultDbPath = resolve(__dirname, '../db.json');

// ---------- Supabase Configuration (Project: gzspuubdjcllvejfqcmz) ----------
const SUPA_URL = (
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  'https://gzspuubdjcllvejfqcmz.supabase.co'
).replace(/\/$/, '');

const SUPA_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  'sb_publishable_iIOpVIjwNhrVF4Bdw1LI8A_Ai4LN1Xp';

const SUPABASE_PROJECT_REF = 'gzspuubdjcllvejfqcmz';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const readLocalSeedSettings = () => {
  try {
    const raw = fs.readFileSync(defaultDbPath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed?.websiteSettings || {};
  } catch {
    return {};
  }
};

// ---------- Auth Configuration ----------
const ADMIN_EMAILS = (
  process.env.ADMIN_EMAILS ||
  'kshh@kshireheaven.in,ks.hireheavensoftwareindia@gmail.com'
)
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Hireheaven@2026##';
const SESSION_SECRET =
  process.env.ADMIN_SESSION_SECRET ||
  process.env.SESSION_SECRET ||
  'ks-hire-heaven-admin-session-key-2026';
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

const signToken = (payloadObj) => {
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
};

const verifyToken = (token) => {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!decoded || !decoded.email || !decoded.exp || Date.now() > decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
};

const getAdminFromReq = (req) => {
  const authHeader = req.headers.authorization || req.headers.Authorization || '';
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    return verifyToken(token);
  }
  return null;
};

const requireAdmin = (req, res, next) => {
  const admin = getAdminFromReq(req);
  if (!admin) {
    return res.status(401).json({ error: 'Unauthorized. Please sign in as an administrator.' });
  }
  req.adminUser = admin;
  next();
};

// ---------- Supabase REST & Storage Helpers ----------
const supaHeaders = (extra = {}) => ({
  apikey: SUPA_KEY,
  Authorization: `Bearer ${SUPA_KEY}`,
  'Content-Type': 'application/json',
  ...extra
});

const supaRequest = async (pathWithQuery, options = {}) => {
  const res = await fetch(`${SUPA_URL}${pathWithQuery}`, {
    ...options,
    headers: supaHeaders(options.headers || {})
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    const msg = json?.message || json?.error_description || json?.error || text || `Supabase HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    err.details = json;
    throw err;
  }
  return json;
};

const buildJobFilter = (rawId) => {
  const s = String(rawId || '').trim();
  if (UUID_REGEX.test(s)) {
    return `or=(id.eq.${s},job_id.eq.${encodeURIComponent(s)})`;
  }
  return `job_id=eq.${encodeURIComponent(s)}`;
};

const buildAppFilter = (rawId) => {
  const s = String(rawId || '').trim();
  if (UUID_REGEX.test(s)) {
    return `id=eq.${s}`;
  }
  return `application_number=eq.${encodeURIComponent(s)}`;
};

// Strictly whitelist columns existing in Supabase public.jobs
const toSupabaseJobRow = (job = {}, isInsert = false) => {
  const row = {
    job_id: job.job_id,
    title: job.title,
    department: job.department || 'Engineering',
    location: job.location || 'Hyderabad',
    employment_type: job.employment_type || 'Full Time',
    experience: job.experience || 'Experienced',
    salary: job.salary || '',
    salary_min: job.salary_min !== undefined ? String(job.salary_min) : '',
    salary_max: job.salary_max !== undefined ? String(job.salary_max) : '',
    salary_currency: job.salary_currency || 'INR',
    salary_period: job.salary_period || 'LPA',
    description: job.description || '',
    responsibilities: Array.isArray(job.responsibilities) ? job.responsibilities : [],
    required_skills: Array.isArray(job.required_skills) ? job.required_skills : [],
    status: normalizeJobStatus(job.status, 'Draft'),
    updated_at: job.updated_at || new Date().toISOString(),
    archived_at: job.archived_at || null
  };
  if (isInsert) {
    row.created_at = job.created_at || new Date().toISOString();
  }
  return row;
};

// Strictly whitelist columns existing in Supabase public.applications
const toSupabaseApplicationRow = (app = {}) => {
  const row = {
    job_id: app.job_id || null,
    name: app.name,
    email: app.email,
    phone: app.phone,
    experience: app.experience || '',
    location: app.location || '',
    currentctc: app.currentctc || app.currentCTC || null,
    expectedctc: app.expectedctc || app.expectedCTC || null,
    noticeperiod: app.noticeperiod || app.noticePeriod || '',
    message: app.message || null,
    role: app.role || null,
    status: normalizeApplicationStatus(app.status || app.application_status || 'New'),
    resume_url: app.resume_url || null,
    resume_name: app.resume_name || app.resumeName || null
  };
  if (app.created_at) row.created_at = app.created_at;
  if (app.application_number) row.application_number = app.application_number;
  return row;
};

const toSupabaseSettingsRow = (settings = {}) => ({
  company_name: settings.company_name || '',
  phone: settings.phone || '',
  email: settings.email || '',
  address: settings.office_location || settings.address || '',
  linkedin: settings.linkedin || '',
  instagram: settings.instagram || ''
});

const uploadResumeToSupabaseStorage = async (resumeName, base64DataUrl) => {
  if (!base64DataUrl || !base64DataUrl.startsWith('data:')) return null;
  const match = base64DataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;

  const mime = match[1];
  const buf = Buffer.from(match[2], 'base64');
  const safeBase = (resumeName || 'resume.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeBase}`;

  const uploadRes = await fetch(`${SUPA_URL}/storage/v1/object/resumes/${storagePath}`, {
    method: 'POST',
    headers: {
      apikey: SUPA_KEY,
      Authorization: `Bearer ${SUPA_KEY}`,
      'Content-Type': mime
    },
    body: buf
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Resume storage upload failed: ${errText}`);
  }

  return `${SUPA_URL}/storage/v1/object/public/resumes/${storagePath}`;
};

const fetchJobsFromSupabase = async () => {
  const rows = await supaRequest('/rest/v1/jobs?select=*&order=updated_at.desc');
  return Array.isArray(rows) ? rows.map((j, idx) => normalizeJobRecord(j, idx)) : [];
};

const fetchJobByIdFromSupabase = async (rawId) => {
  const rows = await supaRequest(`/rest/v1/jobs?select=*&${buildJobFilter(rawId)}&limit=1`);
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return normalizeJobRecord(rows[0], 0);
};

const fetchApplicationsFromSupabase = async () => {
  const rows = await supaRequest('/rest/v1/applications?select=*&order=created_at.desc');
  return Array.isArray(rows) ? rows.map((a, idx) => normalizeApplicationRecord(a, idx)) : [];
};

// ---------- Express Setup ----------
const server = jsonServer.create();
const middlewares = jsonServer.defaults({ noCache: true });

server.use(
  cors({
    origin: '*',
    credentials: true
  })
);

server.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  next();
});

server.use(jsonServer.bodyParser);
server.use(middlewares);

// ---------- Health Check ----------
const handleHealth = async (req, res) => {
  try {
    const [jobs, apps] = await Promise.all([
      fetchJobsFromSupabase(),
      fetchApplicationsFromSupabase()
    ]);
    const publishedCount = jobs.filter((j) => isJobPubliclyAvailable(j)).length;
    res.json({
      status: 'ok',
      storageMode: 'supabase-postgres',
      supabaseProject: SUPABASE_PROJECT_REF,
      supabaseUrl: SUPA_URL,
      persistentRemote: true,
      jobsCount: jobs.length,
      publishedJobsCount: publishedCount,
      applicationsCount: apps.length,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({
      status: 'error',
      storageMode: 'supabase-postgres',
      supabaseProject: SUPABASE_PROJECT_REF,
      persistentRemote: false,
      error: err?.message || 'Unable to connect to Supabase'
    });
  }
};
server.get('/health', handleHealth);
server.get('/api/health', handleHealth);

// ---------- Admin Auth Routes ----------
const handleAdminLogin = (req, res) => {
  const { email, password } = req.body || {};
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!ADMIN_EMAILS.includes(normalizedEmail) || password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  const exp = Date.now() + TOKEN_TTL_MS;
  const token = signToken({ email: normalizedEmail, role: 'Super Admin', exp });
  res.json({
    token,
    expiresAt: new Date(exp).toISOString(),
    user: { email: normalizedEmail, role: 'Super Admin' }
  });
};

const handleAdminVerify = (req, res) => {
  const admin = getAdminFromReq(req);
  if (!admin) {
    return res.status(401).json({ authenticated: false });
  }
  res.json({ authenticated: true, user: { email: admin.email, role: admin.role } });
};

server.post('/admin/login', handleAdminLogin);
server.post('/api/admin/login', handleAdminLogin);
server.get('/admin/verify', handleAdminVerify);
server.get('/api/admin/verify', handleAdminVerify);

// ---------- Website Settings Routes ----------
const normalizeSettingsPayload = (current = {}, incoming = {}) => {
  const merged = { ...current, ...incoming };

  const phone =
    incoming.phone !== undefined
      ? incoming.phone
      : incoming.primaryPhone !== undefined
        ? incoming.primaryPhone
        : merged.phone;

  const email =
    incoming.email !== undefined
      ? incoming.email
      : incoming.supportEmail !== undefined
        ? incoming.supportEmail
        : incoming.companyEmail !== undefined
          ? incoming.companyEmail
          : merged.email;

  const office_location =
    incoming.office_location !== undefined
      ? incoming.office_location
      : incoming.address !== undefined
        ? incoming.address
        : incoming.officeLocation !== undefined
          ? incoming.officeLocation
          : merged.office_location;

  const whatsapp =
    incoming.whatsapp !== undefined
      ? incoming.whatsapp
      : incoming.whatsappNumber !== undefined
        ? incoming.whatsappNumber
        : merged.whatsapp;

  const maps_link =
    incoming.maps_link !== undefined
      ? incoming.maps_link
      : incoming.mapsLink !== undefined
        ? incoming.mapsLink
        : merged.maps_link;

  return {
    ...merged,
    phone,
    primaryPhone: phone,
    email,
    supportEmail: email,
    companyEmail: email,
    office_location,
    address: office_location,
    officeLocation: office_location,
    whatsapp,
    whatsappNumber: whatsapp,
    maps_link,
    mapsLink: maps_link,
    updated_at: new Date().toISOString()
  };
};

const handleGetSettings = async (req, res) => {
  try {
    const seed = readLocalSeedSettings();
    const rows = await supaRequest('/rest/v1/settings?id=eq.1&select=*');
    const row = Array.isArray(rows) && rows[0] ? rows[0] : {};
    const combined = normalizeSettingsPayload(seed, {
      ...row,
      office_location: row.address || seed.office_location || 'Alt. F Begumpet'
    });
    res.json(combined);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch settings from Supabase: ' + (err?.message || err) });
  }
};

const handlePutSettings = async (req, res) => {
  try {
    const seed = readLocalSeedSettings();
    const currentRows = await supaRequest('/rest/v1/settings?id=eq.1&select=*');
    const currentRow = Array.isArray(currentRows) && currentRows[0] ? currentRows[0] : {};
    const merged = normalizeSettingsPayload({ ...seed, ...currentRow }, req.body || {});
    const supaPayload = toSupabaseSettingsRow(merged);

    const updatedRows = await supaRequest('/rest/v1/settings?id=eq.1', {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(supaPayload)
    });

    const savedRow = Array.isArray(updatedRows) && updatedRows[0] ? updatedRows[0] : supaPayload;
    res.json(normalizeSettingsPayload(merged, savedRow));
  } catch (err) {
    res.status(500).json({ error: 'Failed to save settings to Supabase: ' + (err?.message || err) });
  }
};

server.get('/websiteSettings', handleGetSettings);
server.get('/api/websiteSettings', handleGetSettings);
server.put('/websiteSettings', requireAdmin, handlePutSettings);
server.put('/api/websiteSettings', requireAdmin, handlePutSettings);
server.post('/websiteSettings', requireAdmin, handlePutSettings);
server.post('/api/websiteSettings', requireAdmin, handlePutSettings);

// ---------- Jobs CRUD & Publishing Routes (Supabase Public.Jobs) ----------
const slugifyTitle = (title = '') => {
  const slug = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return slug || 'job';
};

const handleGetJobs = async (req, res) => {
  try {
    const isAdminScope = req.query.scope === 'admin' && Boolean(getAdminFromReq(req));
    let list = await fetchJobsFromSupabase();

    if (!isAdminScope) {
      list = list.filter((j) => isJobPubliclyAvailable(j));
    } else if (req.query.status && req.query.status !== 'All') {
      list = list.filter((j) => j.status === req.query.status);
    }

    const q = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    if (q) {
      list = list.filter(
        (j) =>
          j.title.toLowerCase().includes(q) ||
          j.description.toLowerCase().includes(q) ||
          j.department.toLowerCase().includes(q) ||
          j.location.toLowerCase().includes(q) ||
          j.required_skills.some((s) => s.toLowerCase().includes(q))
      );
    }

    if (req.query.category && req.query.category !== 'All Roles') {
      list = list.filter((j) => j.department === req.query.category);
    }
    if (req.query.location && req.query.location !== 'All Locations') {
      list = list.filter((j) => j.location.toLowerCase() === String(req.query.location).toLowerCase());
    }
    if (req.query.type && req.query.type !== 'All Types') {
      list = list.filter((j) => j.employment_type === req.query.type);
    }
    if (req.query.experience && req.query.experience !== 'All Experience') {
      list = list.filter((j) => matchesExperienceFilter(j.experience, req.query.experience));
    }

    const sortBy = req.query.sort || 'newest';
    if (sortBy === 'newest') {
      list.sort((a, b) => {
        const ta = new Date(a.updated_at || a.created_at || 0).getTime();
        const tb = new Date(b.updated_at || b.created_at || 0).getTime();
        return tb - ta;
      });
    } else if (sortBy === 'salary_desc') {
      list.sort((a, b) => (Number(b.salary_max) || 0) - (Number(a.salary_max) || 0));
    } else if (sortBy === 'salary_asc') {
      list.sort((a, b) => (Number(a.salary_min) || 0) - (Number(b.salary_min) || 0));
    } else if (sortBy === 'title_asc') {
      list.sort((a, b) => a.title.localeCompare(b.title));
    }

    if (req.query.page !== undefined) {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 9));
      const total = list.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const items = list.slice((page - 1) * limit, page * limit);
      return res.json({ items, total, page, limit, totalPages });
    }

    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve jobs from Supabase: ' + (err?.message || err) });
  }
};

const handleGetJobById = async (req, res) => {
  try {
    const job = await fetchJobByIdFromSupabase(req.params.id);
    if (!job) {
      return res.status(404).json({ error: 'Job posting not found.' });
    }

    const isAdmin = Boolean(getAdminFromReq(req)) && req.query.scope === 'admin';
    if (!isAdmin && !isJobPubliclyAvailable(job)) {
      return res.status(404).json({
        error: isJobExpired(job)
          ? 'This job opening has expired and is no longer accepting applications.'
          : 'This job posting is currently unavailable or closed.'
      });
    }

    res.json(job);
  } catch (err) {
    res.status(500).json({ error: 'Failed to load job details from Supabase: ' + (err?.message || err) });
  }
};

const handleCreateJob = async (req, res) => {
  try {
    const incoming = req.body || {};
    const nowIso = new Date().toISOString();

    const baseSlug = slugifyTitle(incoming.title);
    const uniqueJobId =
      incoming.job_id && String(incoming.job_id).trim()
        ? String(incoming.job_id).trim()
        : `${baseSlug}-${Date.now().toString(36)}`;

    const incomingStatus = normalizeJobStatus(
      incoming.status ?? incoming.jobStatus ?? incoming.job_status,
      'Draft'
    );

    const candidate = normalizeJobRecord(
      {
        ...incoming,
        job_id: uniqueJobId,
        status: incomingStatus,
        created_at: nowIso,
        updated_at: nowIso
      },
      0,
      { defaultStatus: incomingStatus }
    );

    const validation = validateJobPayload(candidate);
    if (!validation.valid) {
      return res.status(400).json({
        error: Object.values(validation.errors)[0] || 'Invalid job data.',
        validationErrors: validation.errors
      });
    }

    const supaRow = toSupabaseJobRow(candidate, true);
    const inserted = await supaRequest('/rest/v1/jobs', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(supaRow)
    });

    const saved = Array.isArray(inserted) && inserted[0] ? normalizeJobRecord(inserted[0], 0) : candidate;
    res.status(201).json(saved);
  } catch (err) {
    res.status(err.status || 500).json({ error: 'Failed to create job in Supabase: ' + (err?.message || err) });
  }
};

const handleUpdateJob = async (req, res) => {
  try {
    const existing = await fetchJobByIdFromSupabase(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Job posting not found.' });
    }

    const updated = mergeJobUpdate(existing, req.body || {}, 0);
    const validation = validateJobPayload(updated);
    if (!validation.valid) {
      return res.status(400).json({
        error: Object.values(validation.errors)[0] || 'Invalid job update data.',
        validationErrors: validation.errors
      });
    }

    const supaRow = toSupabaseJobRow(updated, false);
    const patched = await supaRequest(`/rest/v1/jobs?id=eq.${existing.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(supaRow)
    });

    const saved = Array.isArray(patched) && patched[0] ? normalizeJobRecord(patched[0], 0) : updated;
    res.json(saved);
  } catch (err) {
    res.status(err.status || 500).json({ error: 'Failed to update job in Supabase: ' + (err?.message || err) });
  }
};

const handleStatusAction = (targetStatus) => async (req, res) => {
  try {
    const existing = await fetchJobByIdFromSupabase(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Job posting not found.' });
    }

    const normalizedTarget = normalizeJobStatus(targetStatus, 'Draft');
    const patchBody = {
      status: normalizedTarget,
      archived_at: normalizedTarget === 'Archived' ? new Date().toISOString() : null,
      updated_at: new Date().toISOString()
    };

    const patched = await supaRequest(`/rest/v1/jobs?id=eq.${existing.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(patchBody)
    });

    const saved = Array.isArray(patched) && patched[0] ? normalizeJobRecord(patched[0], 0) : { ...existing, ...patchBody };
    res.json(saved);
  } catch (err) {
    res.status(err.status || 500).json({ error: `Failed to set job status to ${targetStatus}: ` + (err?.message || err) });
  }
};

const handlePatchJobStatus = async (req, res) => {
  const requestedStatus = req.body?.status ?? req.body?.jobStatus ?? req.body?.job_status;
  const normalizedTarget = normalizeJobStatus(requestedStatus, null);
  if (!normalizedTarget) {
    return res.status(400).json({ error: 'Valid job status (Draft, Published, Closed, Archived) is required.' });
  }
  return handleStatusAction(normalizedTarget)(req, res);
};

const handleDeleteJob = async (req, res) => {
  try {
    const existing = await fetchJobByIdFromSupabase(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Job posting not found.' });
    }

    // Preserve existing candidate applications referencing this job_id if needed
    await supaRequest(`/rest/v1/jobs?id=eq.${existing.id}`, {
      method: 'DELETE'
    });

    res.json({ deleted: true, id: existing.id, job_id: existing.job_id });
  } catch (err) {
    res.status(err.status || 500).json({ error: 'Failed to delete job from Supabase: ' + (err?.message || err) });
  }
};

server.get('/jobs', handleGetJobs);
server.get('/api/jobs', handleGetJobs);
server.get('/jobs/:id', handleGetJobById);
server.get('/api/jobs/:id', handleGetJobById);

server.post('/jobs', requireAdmin, handleCreateJob);
server.post('/api/jobs', requireAdmin, handleCreateJob);
server.put('/jobs/:id', requireAdmin, handleUpdateJob);
server.put('/api/jobs/:id', requireAdmin, handleUpdateJob);
server.patch('/jobs/:id', requireAdmin, handleUpdateJob);
server.patch('/api/jobs/:id', requireAdmin, handleUpdateJob);
server.post('/jobs/:id/publish', requireAdmin, handleStatusAction('Published'));
server.post('/api/jobs/:id/publish', requireAdmin, handleStatusAction('Published'));
server.post('/jobs/:id/unpublish', requireAdmin, handleStatusAction('Draft'));
server.post('/api/jobs/:id/unpublish', requireAdmin, handleStatusAction('Draft'));
server.post('/jobs/:id/close', requireAdmin, handleStatusAction('Closed'));
server.post('/api/jobs/:id/close', requireAdmin, handleStatusAction('Closed'));
server.patch('/jobs/:id/status', requireAdmin, handlePatchJobStatus);
server.patch('/api/jobs/:id/status', requireAdmin, handlePatchJobStatus);
server.delete('/jobs/:id', requireAdmin, handleDeleteJob);
server.delete('/api/jobs/:id', requireAdmin, handleDeleteJob);

// ---------- Applications Routes (Supabase Public.Applications + Storage) ----------
const VALID_APP_STATUSES = [
  ...APPLICATION_STATUSES,
  'Pipeline',
  'Interview',
  'Hired'
];

const handleGetApplications = async (req, res) => {
  try {
    let list = await fetchApplicationsFromSupabase();
    const jobFilter = req.params.jobId || req.query.job_id || req.query.job;

    if (jobFilter) {
      const jobs = await fetchJobsFromSupabase();
      list = list.filter((app) => doesApplicationMatchJob(app, jobFilter, jobs));
    }

    if (req.query.status && req.query.status !== 'All') {
      const targetStatus = normalizeApplicationStatus(req.query.status);
      list = list.filter((app) => app.status === targetStatus);
    }

    if (req.query.date) {
      const targetDate = String(req.query.date).trim();
      list = list.filter((app) => String(app.dateApplied || '').slice(0, 10) === targetDate);
    }

    const q = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    if (q) {
      list = list.filter(
        (app) =>
          (app.name || '').toLowerCase().includes(q) ||
          (app.email || '').toLowerCase().includes(q) ||
          (app.phone || '').toLowerCase().includes(q) ||
          (app.role || '').toLowerCase().includes(q) ||
          (app.application_number || '').toLowerCase().includes(q)
      );
    }

    const sortDir = req.query.sort === 'oldest' ? 1 : -1;
    list.sort((a, b) => {
      const ta = new Date(a.applied_at || a.created_at || a.dateApplied || 0).getTime();
      const tb = new Date(b.applied_at || b.created_at || b.dateApplied || 0).getTime();
      return (ta - tb) * sortDir;
    });

    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch applications from Supabase: ' + (err?.message || err) });
  }
};

const handleCreateApplication = async (req, res) => {
  try {
    const body = req.body || {};
    const name = typeof (body.name || body.applicant_name) === 'string'
      ? (body.name || body.applicant_name).trim()
      : '';
    const email = typeof (body.email || body.applicant_email) === 'string'
      ? (body.email || body.applicant_email).trim()
      : '';
    const phone = typeof (body.phone || body.applicant_phone) === 'string'
      ? (body.phone || body.applicant_phone).trim()
      : '';
    const role = typeof (body.role || body.job_title) === 'string'
      ? (body.role || body.job_title).trim()
      : '';
    const experience = typeof body.experience === 'string' ? body.experience.trim() : String(body.experience || '').trim();
    const location = typeof body.location === 'string' ? body.location.trim() : '';
    const noticeperiod = String(body.noticeperiod || body.noticePeriod || '').trim();

    if (!name || !email || !phone || !role || !experience || !location || !noticeperiod) {
      return res.status(400).json({ error: 'All required application fields must be provided.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    let matchedJob = null;
    if (body.job_id && body.job_id !== 'general-application') {
      matchedJob = await fetchJobByIdFromSupabase(body.job_id);
      if (!matchedJob) {
        return res.status(404).json({ error: 'The selected job opening could not be found.' });
      }
      if (!isJobPubliclyAvailable(matchedJob)) {
        return res.status(403).json({
          error: isJobExpired(matchedJob)
            ? 'The application deadline for this position has passed.'
            : 'Applications are closed for this position because it is not currently published.'
        });
      }
    }

    let resumeUrl = body.resume_url || null;
    const resumeName = body.resume_name || body.resumeName || null;

    if (!resumeUrl && typeof body.resume_data === 'string' && body.resume_data.startsWith('data:')) {
      if (body.resume_data.length > 4_800_000) {
        return res.status(400).json({ error: 'Resume file exceeds maximum allowed upload size.' });
      }
      resumeUrl = await uploadResumeToSupabaseStorage(resumeName, body.resume_data);
    }

    const insertRow = toSupabaseApplicationRow({
      job_id: matchedJob ? matchedJob.job_id : null,
      name,
      email,
      phone,
      experience,
      location,
      currentctc: body.currentctc || body.currentCTC || null,
      expectedctc: body.expectedctc || body.expectedCTC || null,
      noticeperiod,
      message: typeof (body.message || body.cover_letter) === 'string' ? (body.message || body.cover_letter).trim() : null,
      role: matchedJob ? matchedJob.title : role,
      status: 'New',
      resume_url: resumeUrl,
      resume_name: resumeName,
      created_at: new Date().toISOString()
    });

    const inserted = await supaRequest('/rest/v1/applications', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(insertRow)
    });

    const rawSaved = Array.isArray(inserted) && inserted[0] ? inserted[0] : insertRow;
    const savedApp = normalizeApplicationRecord(rawSaved, 0);

    res.status(201).json({
      id: savedApp.id,
      application_id: savedApp.application_id,
      application_number: savedApp.application_number,
      role: savedApp.role,
      job_id: savedApp.job_id,
      status: savedApp.status,
      resume_url: savedApp.resume_url,
      resume_name: savedApp.resume_name,
      applied_at: savedApp.applied_at,
      created_at: savedApp.created_at
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: 'Failed to submit application to Supabase: ' + (err?.message || err) });
  }
};

const handleUpdateApplication = async (req, res) => {
  try {
    const nextStatusRaw = req.body?.status ?? req.body?.application_status;
    if (nextStatusRaw && !VALID_APP_STATUSES.includes(nextStatusRaw)) {
      return res.status(400).json({ error: 'Invalid application status.' });
    }

    const patchBody = {};
    if (nextStatusRaw) {
      patchBody.status = normalizeApplicationStatus(nextStatusRaw);
    }
    if (req.body?.message !== undefined) patchBody.message = req.body.message;

    const patched = await supaRequest(`/rest/v1/applications?${buildAppFilter(req.params.id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(patchBody)
    });

    if (!Array.isArray(patched) || patched.length === 0) {
      return res.status(404).json({ error: 'Application not found.' });
    }

    res.json(normalizeApplicationRecord(patched[0], 0));
  } catch (err) {
    res.status(err.status || 500).json({ error: 'Failed to update application in Supabase: ' + (err?.message || err) });
  }
};

const handleDeleteApplication = async (req, res) => {
  try {
    const deleted = await supaRequest(`/rest/v1/applications?${buildAppFilter(req.params.id)}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=representation' }
    });
    if (!Array.isArray(deleted) || deleted.length === 0) {
      return res.status(404).json({ error: 'Application not found.' });
    }
    res.json({ deleted: true, id: deleted[0].id });
  } catch (err) {
    res.status(err.status || 500).json({ error: 'Failed to delete application from Supabase: ' + (err?.message || err) });
  }
};

const handleDownloadApplicationResume = async (req, res) => {
  try {
    const rows = await supaRequest(`/rest/v1/applications?select=id,resume_url,resume_name&${buildAppFilter(req.params.id)}&limit=1`);
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(404).json({ error: 'Application not found.' });
    }
    const app = rows[0];
    if (app.resume_url) {
      return res.redirect(app.resume_url);
    }
    return res.status(404).json({ error: 'No resume file stored for this application.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve resume.' });
  }
};

server.get('/applications', requireAdmin, handleGetApplications);
server.get('/api/applications', requireAdmin, handleGetApplications);
server.get('/jobs/:jobId/applications', requireAdmin, handleGetApplications);
server.get('/api/jobs/:jobId/applications', requireAdmin, handleGetApplications);
server.post('/applications', handleCreateApplication);
server.post('/api/applications', handleCreateApplication);
server.patch('/applications/:id', requireAdmin, handleUpdateApplication);
server.patch('/api/applications/:id', requireAdmin, handleUpdateApplication);
server.put('/applications/:id', requireAdmin, handleUpdateApplication);
server.put('/api/applications/:id', requireAdmin, handleUpdateApplication);
server.delete('/applications/:id', requireAdmin, handleDeleteApplication);
server.delete('/api/applications/:id', requireAdmin, handleDeleteApplication);
server.get('/applications/:id/resume', requireAdmin, handleDownloadApplicationResume);
server.get('/api/applications/:id/resume', requireAdmin, handleDownloadApplicationResume);

// ---------- Recruiters & Interviews (Empty Array Fallback when not yet provisioned in Supabase) ----------
server.get('/recruiters', requireAdmin, (req, res) => res.json([]));
server.get('/api/recruiters', requireAdmin, (req, res) => res.json([]));
server.get('/interviews', requireAdmin, (req, res) => res.json([]));
server.get('/api/interviews', requireAdmin, (req, res) => res.json([]));

export default server;
