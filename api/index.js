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
let activeDbPath = defaultDbPath;

// In Vercel / Lambda serverless environments, root bundle is read-only; /tmp is writable
if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
  const tmpDbPath = '/tmp/db.json';
  if (!fs.existsSync(tmpDbPath)) {
    try {
      const initialData = fs.readFileSync(defaultDbPath, 'utf8');
      fs.writeFileSync(tmpDbPath, initialData, 'utf8');
    } catch (e) {
      console.warn('Error initializing /tmp/db.json:', e);
    }
  }
  if (fs.existsSync(tmpDbPath)) {
    activeDbPath = tmpDbPath;
  }
}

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

// ---------- Shared Remote + Disk Storage Adapter ----------
const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const KV_DB_KEY = process.env.KV_DB_KEY || 'ks_hire_heaven_db_v1';

const SUPA_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SUPA_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  '';
const hasRemoteSupabase = Boolean(
  SUPA_URL && SUPA_KEY && !SUPA_URL.includes('gzspuubdjcllvejfqcmz')
);
const hasRemoteKV = Boolean(KV_URL && KV_TOKEN);

const getStorageMode = () => {
  if (hasRemoteKV) return 'upstash-kv';
  if (hasRemoteSupabase) return 'supabase-rest';
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) return 'vercel-tmp-json';
  return 'local-db-json';
};

const readSeedFromDisk = () => {
  try {
    const raw = fs.readFileSync(activeDbPath, 'utf8');
    const parsed = JSON.parse(raw);
    return ensureStoreShape(parsed);
  } catch {
    try {
      const fallbackRaw = fs.readFileSync(defaultDbPath, 'utf8');
      return ensureStoreShape(JSON.parse(fallbackRaw));
    } catch {
      return ensureStoreShape({});
    }
  }
};

const ensureStoreShape = (data = {}) => ({
  jobs: Array.isArray(data.jobs) ? data.jobs.map((j, i) => normalizeJobRecord(j, i)) : [],
  applications: Array.isArray(data.applications)
    ? data.applications.map((a, i) => normalizeApplicationRecord(a, i))
    : [],
  recruiters: Array.isArray(data.recruiters) ? data.recruiters : [],
  interviews: Array.isArray(data.interviews) ? data.interviews : [],
  websiteSettings:
    data.websiteSettings && typeof data.websiteSettings === 'object' ? data.websiteSettings : {}
});

const readStore = async () => {
  if (hasRemoteKV) {
    try {
      const res = await fetch(`${KV_URL.replace(/\/$/, '')}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${KV_TOKEN}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(['GET', KV_DB_KEY])
      });
      if (res.ok) {
        const json = await res.json();
        if (json && json.result) {
          const parsed = typeof json.result === 'string' ? JSON.parse(json.result) : json.result;
          if (parsed && typeof parsed === 'object') {
            return ensureStoreShape(parsed);
          }
        } else {
          const seed = readSeedFromDisk();
          await writeStore(seed);
          return seed;
        }
      }
    } catch (err) {
      console.warn('KV read fallback to local disk:', err?.message);
    }
  }

  if (hasRemoteSupabase) {
    try {
      const base = SUPA_URL.replace(/\/$/, '');
      const headers = {
        apikey: SUPA_KEY,
        Authorization: `Bearer ${SUPA_KEY}`
      };
      const [jobsRes, appsRes] = await Promise.all([
        fetch(`${base}/rest/v1/jobs?select=*`, { headers }),
        fetch(`${base}/rest/v1/applications?select=*`, { headers })
      ]);
      if (jobsRes.ok) {
        const jobsData = await jobsRes.json();
        const appsData = appsRes.ok ? await appsRes.json() : [];
        if (Array.isArray(jobsData)) {
          const seed = readSeedFromDisk();
          return ensureStoreShape({
            ...seed,
            jobs: jobsData,
            applications: Array.isArray(appsData) ? appsData : seed.applications
          });
        }
      }
    } catch (err) {
      console.warn('Supabase read fallback to disk:', err?.message);
    }
  }

  return readSeedFromDisk();
};

const writeStore = async (storeData) => {
  const normalizedStore = ensureStoreShape(storeData);

  if (hasRemoteKV) {
    const res = await fetch(`${KV_URL.replace(/\/$/, '')}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${KV_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', KV_DB_KEY, JSON.stringify(normalizedStore)])
    });
    if (!res.ok) {
      throw new Error(`Remote KV write failed with status ${res.status}`);
    }
  }

  try {
    fs.writeFileSync(activeDbPath, JSON.stringify(normalizedStore, null, 2), 'utf8');
  } catch (fsErr) {
    if (!hasRemoteKV && !hasRemoteSupabase) {
      throw new Error(`Database disk write failed: ${fsErr?.message}`);
    }
  }

  try {
    if (router && router.db) {
      router.db.setState(normalizedStore);
    }
  } catch {}

  return normalizedStore;
};

// Optional Supabase mirror helper when custom Supabase server credentials are configured
const syncJobToSupabase = async (action, jobData, matchId) => {
  if (!hasRemoteSupabase) return;
  try {
    const base = `${SUPA_URL.replace(/\/$/, '')}/rest/v1/jobs`;
    const headers = {
      apikey: SUPA_KEY,
      Authorization: `Bearer ${SUPA_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    };
    if (action === 'create') {
      await fetch(base, { method: 'POST', headers, body: JSON.stringify(jobData) });
    } else if (action === 'update') {
      await fetch(`${base}?job_id=eq.${encodeURIComponent(String(matchId))}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(jobData)
      });
    } else if (action === 'delete') {
      await fetch(`${base}?job_id=eq.${encodeURIComponent(String(matchId))}`, {
        method: 'DELETE',
        headers
      });
    }
  } catch (err) {
    console.warn('Supabase sync notice:', err?.message);
  }
};

const syncApplicationToSupabase = async (action, appData, matchId) => {
  if (!hasRemoteSupabase) return;
  try {
    const base = `${SUPA_URL.replace(/\/$/, '')}/rest/v1/applications`;
    const headers = {
      apikey: SUPA_KEY,
      Authorization: `Bearer ${SUPA_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    };
    if (action === 'create') {
      const { resume_data: _omitted, ...cleanData } = appData;
      await fetch(base, { method: 'POST', headers, body: JSON.stringify(cleanData) });
    } else if (action === 'update') {
      await fetch(`${base}?id=eq.${encodeURIComponent(String(matchId))}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(appData)
      });
    } else if (action === 'delete') {
      await fetch(`${base}?id=eq.${encodeURIComponent(String(matchId))}`, {
        method: 'DELETE',
        headers
      });
    }
  } catch (err) {
    console.warn('Supabase application sync notice:', err?.message);
  }
};

// ---------- Express / json-server Setup ----------
const server = jsonServer.create();
const middlewares = jsonServer.defaults({ noCache: true });

server.use(
  cors({
    origin: '*',
    credentials: true
  })
);

// Prevent browser, Vercel CDN, or proxy caching on all API routes
server.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  next();
});

server.use(jsonServer.bodyParser);
server.use(middlewares);

const router = jsonServer.router(activeDbPath);

// ---------- Settings Normalization ----------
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

// ---------- Health Check ----------
const handleHealth = async (req, res) => {
  try {
    const store = await readStore();
    const publishedCount = store.jobs.filter((j) => isJobPubliclyAvailable(j)).length;
    res.json({
      status: 'ok',
      storageMode: getStorageMode(),
      persistentRemote: hasRemoteKV || hasRemoteSupabase,
      jobsCount: store.jobs.length,
      publishedJobsCount: publishedCount,
      applicationsCount: store.applications.length,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err?.message });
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
const handleGetSettings = async (req, res) => {
  try {
    const store = await readStore();
    res.json(store.websiteSettings || {});
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
};

const handlePutSettings = async (req, res) => {
  try {
    const store = await readStore();
    const updated = normalizeSettingsPayload(store.websiteSettings || {}, req.body || {});
    store.websiteSettings = updated;
    await writeStore(store);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: 'Failed to save settings: ' + (err?.message || err) });
  }
};

server.get('/websiteSettings', handleGetSettings);
server.get('/api/websiteSettings', handleGetSettings);
server.put('/websiteSettings', requireAdmin, handlePutSettings);
server.put('/api/websiteSettings', requireAdmin, handlePutSettings);
server.post('/websiteSettings', requireAdmin, handlePutSettings);
server.post('/api/websiteSettings', requireAdmin, handlePutSettings);

// ---------- Jobs CRUD & Publishing Routes ----------
const findJobIndex = (jobsList, rawId) => {
  const target = String(rawId);
  return jobsList.findIndex(
    (j) => String(j.id) === target || String(j.job_id) === target
  );
};

const slugifyTitle = (title = '') => {
  const slug = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return slug || 'job';
};

const handleGetJobs = async (req, res) => {
  try {
    const store = await readStore();
    const isAdminScope = req.query.scope === 'admin' && Boolean(getAdminFromReq(req));

    let list = store.jobs.map((j, idx) => normalizeJobRecord(j, idx));

    if (!isAdminScope) {
      list = list.filter((j) => isJobPubliclyAvailable(j));
    } else if (req.query.status && req.query.status !== 'All') {
      list = list.filter((j) => j.status === req.query.status);
    }

    // Optional server-side filtering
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

    // Optional sorting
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

    // Optional pagination when ?page= is explicitly passed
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
    res.status(500).json({ error: 'Failed to retrieve jobs.' });
  }
};

const handleGetJobById = async (req, res) => {
  try {
    const store = await readStore();
    const idx = findJobIndex(store.jobs, req.params.id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Job posting not found.' });
    }
    const job = normalizeJobRecord(store.jobs[idx], idx);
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
    res.status(500).json({ error: 'Failed to load job details.' });
  }
};

const handleCreateJob = async (req, res) => {
  try {
    const incoming = req.body || {};
    const store = await readStore();
    const nowIso = new Date().toISOString();

    const baseSlug = slugifyTitle(incoming.title);
    let uniqueJobId = incoming.job_id && String(incoming.job_id).trim()
      ? String(incoming.job_id).trim()
      : `${baseSlug}-${Date.now().toString(36)}`;

    // Guarantee uniqueness
    if (findJobIndex(store.jobs, uniqueJobId) !== -1) {
      uniqueJobId = `${baseSlug}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)}`;
    }

    const incomingStatus = normalizeJobStatus(
      incoming.status ?? incoming.jobStatus ?? incoming.job_status,
      'Draft'
    );

    const candidate = normalizeJobRecord(
      {
        ...incoming,
        id: incoming.id || `job_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        job_id: uniqueJobId,
        status: incomingStatus,
        created_at: nowIso,
        updated_at: nowIso
      },
      store.jobs.length,
      { defaultStatus: incomingStatus }
    );

    const validation = validateJobPayload(candidate);
    if (!validation.valid) {
      return res.status(400).json({
        error: Object.values(validation.errors)[0] || 'Invalid job data.',
        validationErrors: validation.errors
      });
    }

    store.jobs.unshift(candidate);
    const savedStore = await writeStore(store);
    await syncJobToSupabase('create', candidate);

    const verifiedIdx = findJobIndex(savedStore.jobs, candidate.id);
    const verifiedJob = verifiedIdx !== -1 ? savedStore.jobs[verifiedIdx] : candidate;

    res.status(201).json(verifiedJob);
  } catch (err) {
    res.status(500).json({ error: 'Failed to create job: ' + (err?.message || err) });
  }
};

const handleUpdateJob = async (req, res) => {
  try {
    const store = await readStore();
    const idx = findJobIndex(store.jobs, req.params.id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Job posting not found.' });
    }

    const existing = store.jobs[idx];
    const incoming = req.body || {};

    const updated = mergeJobUpdate(existing, incoming, idx);
    const validation = validateJobPayload(updated);
    if (!validation.valid) {
      return res.status(400).json({
        error: Object.values(validation.errors)[0] || 'Invalid job update data.',
        validationErrors: validation.errors
      });
    }

    store.jobs[idx] = updated;
    const savedStore = await writeStore(store);
    await syncJobToSupabase('update', updated, updated.job_id);

    const verifiedIdx = findJobIndex(savedStore.jobs, updated.id);
    const verifiedJob = verifiedIdx !== -1 ? savedStore.jobs[verifiedIdx] : updated;

    res.json(verifiedJob);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update job: ' + (err?.message || err) });
  }
};

const handleStatusAction = (targetStatus) => async (req, res) => {
  try {
    const store = await readStore();
    const idx = findJobIndex(store.jobs, req.params.id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Job posting not found.' });
    }

    const normalizedTarget = normalizeJobStatus(targetStatus, 'Draft');
    const updated = mergeJobUpdate(
      store.jobs[idx],
      {
        status: normalizedTarget,
        archived_at: normalizedTarget === 'Archived' ? new Date().toISOString() : null
      },
      idx
    );

    store.jobs[idx] = updated;
    const savedStore = await writeStore(store);
    await syncJobToSupabase('update', updated, updated.job_id);

    const verifiedIdx = findJobIndex(savedStore.jobs, updated.id);
    const verifiedJob = verifiedIdx !== -1 ? savedStore.jobs[verifiedIdx] : updated;

    res.json(verifiedJob);
  } catch (err) {
    res.status(500).json({ error: `Failed to set status to ${targetStatus}: ` + (err?.message || err) });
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
    const store = await readStore();
    const idx = findJobIndex(store.jobs, req.params.id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Job posting not found.' });
    }

    const removed = store.jobs[idx];
    // Remove only the job record; existing applications remain preserved for compliance/audit
    store.jobs.splice(idx, 1);
    await writeStore(store);
    await syncJobToSupabase('delete', null, removed.job_id || removed.id);

    res.json({ deleted: true, id: removed.id, job_id: removed.job_id });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete job: ' + (err?.message || err) });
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

// ---------- Applications Routes ----------
const VALID_APP_STATUSES = [
  ...APPLICATION_STATUSES,
  'Pipeline',
  'Interview',
  'Hired'
];

const handleGetApplications = async (req, res) => {
  try {
    const store = await readStore();
    let list = store.applications.map((a, idx) => normalizeApplicationRecord(a, idx));

    const jobFilter = req.params.jobId || req.query.job_id || req.query.job;
    if (jobFilter) {
      list = list.filter((app) => doesApplicationMatchJob(app, jobFilter, store.jobs));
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
    res.status(500).json({ error: 'Failed to fetch applications.' });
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

    const store = await readStore();
    let matchedJob = null;

    if (body.job_id && body.job_id !== 'general-application') {
      const idx = findJobIndex(store.jobs, body.job_id);
      if (idx === -1) {
        return res.status(404).json({ error: 'The selected job opening could not be found.' });
      }
      matchedJob = normalizeJobRecord(store.jobs[idx], idx);
      if (!isJobPubliclyAvailable(matchedJob)) {
        return res.status(403).json({
          error: isJobExpired(matchedJob)
            ? 'The application deadline for this position has passed.'
            : 'Applications are closed for this position because it is not currently published.'
        });
      }
    }

    let resumeData = null;
    if (typeof body.resume_data === 'string' && body.resume_data.startsWith('data:')) {
      if (body.resume_data.length > 4_800_000) {
        return res.status(400).json({ error: 'Resume file exceeds maximum allowed upload size.' });
      }
      resumeData = body.resume_data;
    }

    const numericIds = store.applications
      .map((a) => Number(a.id))
      .filter((n) => Number.isFinite(n));
    const nextId = numericIds.length > 0 ? Math.max(...numericIds) + 1 : 1;
    const nowIso = new Date().toISOString();

    const existingAppNums = new Set(store.applications.map((a) => a.application_number));
    let appNumber = body.application_number || `KSHH-${Math.floor(100000 + Math.random() * 900000)}`;
    while (existingAppNums.has(appNumber)) {
      appNumber = `KSHH-${Math.floor(100000 + Math.random() * 900000)}`;
    }

    const newApp = normalizeApplicationRecord(
      {
        id: nextId,
        application_id: appNumber,
        application_number: appNumber,
        name,
        applicant_name: name,
        phone,
        applicant_phone: phone,
        email,
        applicant_email: email,
        role: matchedJob ? matchedJob.title : role,
        job_id: matchedJob ? matchedJob.job_id : (body.job_id || null),
        experience,
        location,
        currentctc: body.currentctc || body.currentCTC || '',
        expectedctc: body.expectedctc || body.expectedCTC || '',
        noticeperiod,
        message: typeof (body.message || body.cover_letter) === 'string' ? (body.message || body.cover_letter).trim() : '',
        status: 'New',
        resume_name: body.resume_name || body.resumeName || null,
        resumeName: body.resume_name || body.resumeName || null,
        resume_url: body.resume_url || null,
        resume_data: resumeData,
        applied_at: nowIso,
        created_at: nowIso,
        dateApplied: nowIso
      },
      store.applications.length
    );

    // Independent INSERT: never overwrite existing application records
    store.applications.unshift(newApp);
    await writeStore(store);
    await syncApplicationToSupabase('create', newApp);

    res.status(201).json({
      id: newApp.id,
      application_id: newApp.application_id,
      application_number: newApp.application_number,
      role: newApp.role,
      job_id: newApp.job_id,
      status: newApp.status,
      applied_at: newApp.applied_at,
      created_at: newApp.created_at
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to submit application: ' + (err?.message || err) });
  }
};

const handleUpdateApplication = async (req, res) => {
  try {
    const store = await readStore();
    const targetId = String(req.params.id);
    const idx = store.applications.findIndex(
      (a) => String(a.id) === targetId || String(a.application_id) === targetId
    );
    if (idx === -1) {
      return res.status(404).json({ error: 'Application not found.' });
    }

    const nextStatusRaw = req.body?.status ?? req.body?.application_status;
    if (nextStatusRaw && !VALID_APP_STATUSES.includes(nextStatusRaw)) {
      return res.status(400).json({ error: 'Invalid application status.' });
    }

    const normalizedNextStatus = nextStatusRaw
      ? normalizeApplicationStatus(nextStatusRaw)
      : store.applications[idx].status;

    const updatedApp = normalizeApplicationRecord(
      {
        ...store.applications[idx],
        ...req.body,
        id: store.applications[idx].id,
        status: normalizedNextStatus,
        application_status: normalizedNextStatus,
        updated_at: new Date().toISOString()
      },
      idx
    );

    store.applications[idx] = updatedApp;
    await writeStore(store);
    await syncApplicationToSupabase('update', { status: updatedApp.status }, updatedApp.id);
    res.json(updatedApp);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update application.' });
  }
};

const handleDeleteApplication = async (req, res) => {
  try {
    const store = await readStore();
    const targetId = String(req.params.id);
    const idx = store.applications.findIndex(
      (a) => String(a.id) === targetId || String(a.application_id) === targetId
    );
    if (idx === -1) {
      return res.status(404).json({ error: 'Application not found.' });
    }

    const removed = store.applications[idx];
    store.applications.splice(idx, 1);
    await writeStore(store);
    await syncApplicationToSupabase('delete', null, removed.id);

    res.json({ deleted: true, id: removed.id });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete application: ' + (err?.message || err) });
  }
};

const handleDownloadApplicationResume = async (req, res) => {
  try {
    const store = await readStore();
    const targetId = String(req.params.id);
    const app = store.applications.find(
      (a) => String(a.id) === targetId || String(a.application_id) === targetId
    );
    if (!app) {
      return res.status(404).json({ error: 'Application not found.' });
    }
    if (app.resume_data && app.resume_data.startsWith('data:')) {
      const match = app.resume_data.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        const mime = match[1];
        const buf = Buffer.from(match[2], 'base64');
        const safeName = (app.resume_name || app.resumeName || 'resume.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
        res.setHeader('Content-Type', mime);
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        return res.send(buf);
      }
    }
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

// ---------- Protected Recruiters & Interviews ----------
const handleGetCollection = (key) => async (req, res) => {
  try {
    const store = await readStore();
    res.json(store[key] || []);
  } catch (err) {
    res.status(500).json({ error: `Failed to fetch ${key}.` });
  }
};

server.get('/recruiters', requireAdmin, handleGetCollection('recruiters'));
server.get('/api/recruiters', requireAdmin, handleGetCollection('recruiters'));
server.get('/interviews', requireAdmin, handleGetCollection('interviews'));
server.get('/api/interviews', requireAdmin, handleGetCollection('interviews'));

// Fallback json-server router for any other routes
server.use('/api', router);
server.use(router);

export default server;
