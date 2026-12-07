import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import {
  normalizeJobRecord,
  normalizeJobStatus,
  mergeJobUpdate,
  validateJobPayload,
  isJobPubliclyAvailable,
  isJobExpired,
  matchesExperienceFilter
} from '../src/utils/jobUtils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const require = createRequire(import.meta.url);

const jsonServer = require('json-server');
const cors = require('cors');

const defaultDbPath = resolve(__dirname, '../db.json');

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

// ---------- Strict Column Mappers for Supabase PostgreSQL ----------
const toSupabaseJobRow = (job) => ({
  id: String(job.id),
  job_id: String(job.job_id || job.id),
  title: job.title || '',
  department: job.department || 'Engineering',
  category: job.category || job.department || 'Engineering',
  description: job.description || '',
  short_description: job.shortDescription || job.description || '',
  responsibilities: Array.isArray(job.responsibilities) ? job.responsibilities : [],
  required_skills: Array.isArray(job.required_skills) ? job.required_skills : [],
  location: job.location || 'Hyderabad',
  experience: job.experience || 'Experienced',
  employment_type: job.employment_type || 'Full Time',
  salary: job.salary || '',
  package: job.package || job.salary || '',
  salary_min: job.salary_min !== undefined ? String(job.salary_min) : '',
  salary_max: job.salary_max !== undefined ? String(job.salary_max) : '',
  salary_currency: job.salary_currency || 'INR',
  salary_period: job.salary_period || 'LPA',
  openings: Number.isFinite(Number(job.openings)) && Number(job.openings) >= 1 ? Number(job.openings) : 1,
  application_deadline: job.application_deadline || '',
  badge: job.badge || null,
  project: job.project || null,
  project_tenure: job.projectTenure || job.project_tenure || null,
  status: normalizeJobStatus(job.status, 'Draft'),
  archived_at: job.archived_at || null,
  created_at: job.created_at || new Date().toISOString(),
  updated_at: job.updated_at || new Date().toISOString()
});

const fromSupabaseJobRow = (row, idx = 0) => {
  if (!row) return null;
  return normalizeJobRecord(
    {
      ...row,
      shortDescription: row.short_description || row.description || '',
      projectTenure: row.project_tenure || row.projectTenure || ''
    },
    idx,
    { defaultStatus: normalizeJobStatus(row.status, 'Draft') }
  );
};

const toSupabaseSettingsRow = (s = {}) => ({
  id: 1,
  company_name: s.company_name || s.companyName || 'KS HIRE HEAVEN SOFTWARE INDIA PRIVATE LIMITED',
  tagline: s.tagline || '',
  description: s.description || '',
  email: s.email || s.supportEmail || s.companyEmail || '',
  phone: s.phone || s.primaryPhone || '',
  whatsapp: s.whatsapp || s.whatsappNumber || '',
  address: s.address || s.office_location || s.officeLocation || '',
  office_location: s.office_location || s.address || s.officeLocation || '',
  maps_link: s.maps_link || s.mapsLink || '',
  cin: s.cin || 'U62020TS2026PTC225045',
  incorporation_date: s.incorporation_date || s.incorporationDate || '2026',
  linkedin: s.linkedin || '',
  instagram: s.instagram || '',
  x: s.x || '',
  updated_at: new Date().toISOString()
});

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

const toSupabaseApplicationRow = (app) => ({
  application_number: app.application_number,
  job_id: app.job_id || null,
  name: app.name,
  email: app.email,
  phone: app.phone,
  role: app.role,
  experience: app.experience,
  location: app.location,
  currentctc: app.currentctc || '',
  expectedctc: app.expectedctc || '',
  noticeperiod: app.noticeperiod,
  message: app.message || '',
  resume_name: app.resume_name || null,
  resume_url: app.resume_url || null,
  resume_data: app.resume_data || null,
  status: app.status || 'New',
  created_at: app.created_at || new Date().toISOString(),
  updated_at: app.updated_at || new Date().toISOString()
});

const fromSupabaseApplicationRow = (row) => ({
  ...row,
  currentCTC: row.currentctc || '',
  expectedCTC: row.expectedctc || '',
  noticePeriod: row.noticeperiod || '',
  resumeName: row.resume_name || null,
  dateApplied: row.created_at || row.dateApplied
});

const slugifyTitle = (title = '') => {
  const slug = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return slug || 'job';
};

const VALID_APP_STATUSES = ['New', 'Pipeline', 'Shortlisted', 'Interview', 'Selected', 'Rejected', 'Hired'];

// ---------- Express App Factory ----------
export function createApiServer(options = {}) {
  const env = options.env || process.env;
  const localDbPath = options.dbPath || defaultDbPath;

  const isServerless =
    options.isServerless !== undefined
      ? options.isServerless
      : Boolean(env.VERCEL || env.AWS_LAMBDA_FUNCTION_NAME);

  const supaUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim();
  const supaKey = (
    env.SUPABASE_SERVICE_ROLE_KEY ||
    env.SUPABASE_ANON_KEY ||
    ''
  ).trim();

  const isSupabaseConfigured = Boolean(
    supaUrl && supaKey && !supaUrl.includes('gzspuubdjcllvejfqcmz')
  );

  const supabaseAdmin = isSupabaseConfigured
    ? createClient(supaUrl, supaKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      })
    : null;

  const getStorageMode = () => {
    if (isSupabaseConfigured) return 'supabase-postgres';
    if (isServerless) return 'unconfigured';
    return 'local-db-json';
  };

  // Middleware: in Vercel/serverless production, NEVER fall back to /tmp/db.json
  const requireConfiguredDatabase = (req, res, next) => {
    if (isServerless && !supabaseAdmin) {
      return res.status(503).json({
        error:
          'Persistent database is not configured. Please set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel Environment Variables and apply the Supabase schema migrations.',
        code: 'SUPABASE_NOT_CONFIGURED'
      });
    }
    next();
  };

  // Local disk helper (ONLY for offline local dev / unit tests when !isServerless && !supabaseAdmin)
  const ensureStoreShape = (data = {}) => ({
    jobs: Array.isArray(data.jobs) ? data.jobs.map((j, i) => normalizeJobRecord(j, i)) : [],
    applications: Array.isArray(data.applications) ? data.applications : [],
    recruiters: Array.isArray(data.recruiters) ? data.recruiters : [],
    interviews: Array.isArray(data.interviews) ? data.interviews : [],
    websiteSettings:
      data.websiteSettings && typeof data.websiteSettings === 'object' ? data.websiteSettings : {}
  });

  const readLocalDiskStore = () => {
    const raw = fs.readFileSync(localDbPath, 'utf8');
    return ensureStoreShape(JSON.parse(raw));
  };

  const writeLocalDiskStore = (storeData) => {
    const normalized = ensureStoreShape(storeData);
    fs.writeFileSync(localDbPath, JSON.stringify(normalized, null, 2), 'utf8');
    return normalized;
  };

  const findLocalJobIndex = (jobsList, rawId) => {
    const target = String(rawId);
    return jobsList.findIndex(
      (j) => String(j.id) === target || String(j.job_id) === target
    );
  };

  // ---------- Database Abstraction Operations ----------
  const db = {
    async findJobByIdOrSlug(rawId) {
      const target = String(rawId);
      if (supabaseAdmin) {
        const { data: byId, error: errId } = await supabaseAdmin
          .from('jobs')
          .select('*')
          .eq('id', target)
          .maybeSingle();
        if (errId) throw new Error(errId.message);
        if (byId) return fromSupabaseJobRow(byId);

        const { data: bySlug, error: errSlug } = await supabaseAdmin
          .from('jobs')
          .select('*')
          .eq('job_id', target)
          .maybeSingle();
        if (errSlug) throw new Error(errSlug.message);
        return bySlug ? fromSupabaseJobRow(bySlug) : null;
      }

      const store = readLocalDiskStore();
      const idx = findLocalJobIndex(store.jobs, target);
      return idx !== -1 ? normalizeJobRecord(store.jobs[idx], idx) : null;
    },

    async listJobs() {
      if (supabaseAdmin) {
        const { data, error } = await supabaseAdmin
          .from('jobs')
          .select('*')
          .order('updated_at', { ascending: false });
        if (error) throw new Error(error.message);
        return (data || []).map((row, idx) => fromSupabaseJobRow(row, idx));
      }

      const store = readLocalDiskStore();
      return store.jobs.map((j, idx) => normalizeJobRecord(j, idx));
    },

    async createJob(candidate) {
      if (supabaseAdmin) {
        const row = toSupabaseJobRow(candidate);
        const { data, error } = await supabaseAdmin
          .from('jobs')
          .insert([row])
          .select()
          .single();
        if (error) throw new Error(error.message);
        return fromSupabaseJobRow(data);
      }

      const store = readLocalDiskStore();
      store.jobs.unshift(candidate);
      const saved = writeLocalDiskStore(store);
      const idx = findLocalJobIndex(saved.jobs, candidate.id);
      return idx !== -1 ? saved.jobs[idx] : candidate;
    },

    async updateJob(existing, updated) {
      if (supabaseAdmin) {
        const row = toSupabaseJobRow(updated);
        // Never overwrite created_at or id on update
        const { id: _id, created_at: _created, ...updateFields } = row;
        const { data, error } = await supabaseAdmin
          .from('jobs')
          .update(updateFields)
          .eq('id', String(existing.id))
          .select()
          .single();
        if (error) throw new Error(error.message);
        return fromSupabaseJobRow(data);
      }

      const store = readLocalDiskStore();
      const idx = findLocalJobIndex(store.jobs, existing.id);
      if (idx === -1) return null;
      store.jobs[idx] = updated;
      const saved = writeLocalDiskStore(store);
      return saved.jobs[idx];
    },

    async deleteJob(existing) {
      if (supabaseAdmin) {
        const { error } = await supabaseAdmin
          .from('jobs')
          .delete()
          .eq('id', String(existing.id));
        if (error) throw new Error(error.message);
        return true;
      }

      const store = readLocalDiskStore();
      const idx = findLocalJobIndex(store.jobs, existing.id);
      if (idx === -1) return false;
      store.jobs.splice(idx, 1);
      writeLocalDiskStore(store);
      return true;
    },

    async listApplications() {
      if (supabaseAdmin) {
        const { data, error } = await supabaseAdmin
          .from('applications')
          .select('*')
          .order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return (data || []).map(fromSupabaseApplicationRow);
      }

      const store = readLocalDiskStore();
      return [...store.applications].sort((a, b) => {
        const ta = new Date(a.created_at || a.dateApplied || 0).getTime();
        const tb = new Date(b.created_at || b.dateApplied || 0).getTime();
        return tb - ta;
      });
    },

    async createApplication(appPayload) {
      if (supabaseAdmin) {
        let storageUrl = appPayload.resume_url || null;
        let inlineResumeData = appPayload.resume_data || null;

        // Upload resume binary to private Supabase Storage bucket if provided
        if (inlineResumeData && inlineResumeData.startsWith('data:')) {
          const match = inlineResumeData.match(/^data:([^;]+);base64,(.+)$/);
          if (match) {
            try {
              const mime = match[1];
              const buf = Buffer.from(match[2], 'base64');
              const safeName = (appPayload.resume_name || 'resume.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
              const filePath = `${appPayload.application_number}_${Date.now()}_${safeName}`;
              const { error: uploadErr } = await supabaseAdmin.storage
                .from('resumes')
                .upload(filePath, buf, { contentType: mime, upsert: false });
              if (!uploadErr) {
                storageUrl = `storage://resumes/${filePath}`;
                inlineResumeData = null; // Avoid bloating Postgres row when stored in Storage bucket
              }
            } catch (uploadCatchErr) {
              console.warn('Supabase resume bucket fallback to row storage:', uploadCatchErr?.message);
            }
          }
        }

        const row = toSupabaseApplicationRow({
          ...appPayload,
          resume_url: storageUrl,
          resume_data: inlineResumeData
        });
        const { data, error } = await supabaseAdmin
          .from('applications')
          .insert([row])
          .select()
          .single();
        if (error) throw new Error(error.message);
        return fromSupabaseApplicationRow(data);
      }

      const store = readLocalDiskStore();
      const numericIds = store.applications.map((a) => Number(a.id)).filter((n) => Number.isFinite(n));
      const nextId = numericIds.length > 0 ? Math.max(...numericIds) + 1 : 1;
      const newApp = {
        ...appPayload,
        id: nextId,
        resumeName: appPayload.resume_name || null,
        dateApplied: appPayload.created_at
      };
      store.applications.unshift(newApp);
      writeLocalDiskStore(store);
      return newApp;
    },

    async findApplicationById(rawId) {
      const target = String(rawId);
      if (supabaseAdmin) {
        const { data, error } = await supabaseAdmin
          .from('applications')
          .select('*')
          .eq('id', target)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return data ? fromSupabaseApplicationRow(data) : null;
      }

      const store = readLocalDiskStore();
      return store.applications.find((a) => String(a.id) === target) || null;
    },

    async updateApplication(rawId, patchData) {
      const target = String(rawId);
      if (supabaseAdmin) {
        const allowedPatch = {
          ...(patchData.status ? { status: patchData.status } : {}),
          updated_at: new Date().toISOString()
        };
        const { data, error } = await supabaseAdmin
          .from('applications')
          .update(allowedPatch)
          .eq('id', target)
          .select()
          .single();
        if (error) throw new Error(error.message);
        return fromSupabaseApplicationRow(data);
      }

      const store = readLocalDiskStore();
      const idx = store.applications.findIndex((a) => String(a.id) === target);
      if (idx === -1) return null;
      store.applications[idx] = {
        ...store.applications[idx],
        ...patchData,
        id: store.applications[idx].id,
        updated_at: new Date().toISOString()
      };
      writeLocalDiskStore(store);
      return store.applications[idx];
    },

    async downloadResume(app) {
      if (supabaseAdmin && app.resume_url && app.resume_url.startsWith('storage://resumes/')) {
        const objectPath = app.resume_url.replace('storage://resumes/', '');
        const { data, error } = await supabaseAdmin.storage.from('resumes').download(objectPath);
        if (!error && data) {
          const arrayBuffer = await data.arrayBuffer();
          return {
            buffer: Buffer.from(arrayBuffer),
            mime: data.type || 'application/pdf',
            filename: app.resume_name || app.resumeName || 'resume.pdf'
          };
        }
      }
      if (app.resume_data && app.resume_data.startsWith('data:')) {
        const match = app.resume_data.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          return {
            buffer: Buffer.from(match[2], 'base64'),
            mime: match[1],
            filename: app.resume_name || app.resumeName || 'resume.pdf'
          };
        }
      }
      return null;
    },

    async getSettings() {
      if (supabaseAdmin) {
        const { data, error } = await supabaseAdmin
          .from('settings')
          .select('*')
          .eq('id', 1)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return data ? normalizeSettingsPayload({}, data) : {};
      }

      const store = readLocalDiskStore();
      return store.websiteSettings || {};
    },

    async saveSettings(incoming) {
      if (supabaseAdmin) {
        const current = await this.getSettings();
        const normalized = normalizeSettingsPayload(current, incoming);
        const row = toSupabaseSettingsRow(normalized);
        const { data, error } = await supabaseAdmin
          .from('settings')
          .upsert(row, { onConflict: 'id' })
          .select()
          .single();
        if (error) throw new Error(error.message);
        return normalizeSettingsPayload(normalized, data);
      }

      const store = readLocalDiskStore();
      const updated = normalizeSettingsPayload(store.websiteSettings || {}, incoming);
      store.websiteSettings = updated;
      writeLocalDiskStore(store);
      return updated;
    },

    async listCollection(tableName) {
      if (supabaseAdmin) {
        const { data, error } = await supabaseAdmin.from(tableName).select('*');
        if (error) throw new Error(error.message);
        return data || [];
      }

      const store = readLocalDiskStore();
      return store[tableName] || [];
    }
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
    const mode = getStorageMode();
    if (isServerless && !supabaseAdmin) {
      return res.json({
        status: 'misconfigured',
        storageMode: mode,
        persistentRemote: false,
        error: 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not configured in Vercel Environment Variables.',
        timestamp: new Date().toISOString()
      });
    }

    try {
      const [jobs, apps] = await Promise.all([db.listJobs(), db.listApplications()]);
      const publishedCount = jobs.filter((j) => isJobPubliclyAvailable(j)).length;
      res.json({
        status: 'ok',
        storageMode: mode,
        persistentRemote: isSupabaseConfigured,
        jobsCount: jobs.length,
        publishedJobsCount: publishedCount,
        applicationsCount: apps.length,
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      res.status(500).json({
        status: 'error',
        storageMode: mode,
        persistentRemote: isSupabaseConfigured,
        error: err?.message || 'Database health check failed.',
        timestamp: new Date().toISOString()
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
  const handleGetSettings = async (req, res) => {
    try {
      const settings = await db.getSettings();
      res.json(settings);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch settings: ' + (err?.message || err) });
    }
  };

  const handlePutSettings = async (req, res) => {
    try {
      const updated = await db.saveSettings(req.body || {});
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: 'Failed to save settings to database: ' + (err?.message || err) });
    }
  };

  server.get('/websiteSettings', requireConfiguredDatabase, handleGetSettings);
  server.get('/api/websiteSettings', requireConfiguredDatabase, handleGetSettings);
  server.put('/websiteSettings', requireConfiguredDatabase, requireAdmin, handlePutSettings);
  server.put('/api/websiteSettings', requireConfiguredDatabase, requireAdmin, handlePutSettings);
  server.post('/websiteSettings', requireConfiguredDatabase, requireAdmin, handlePutSettings);
  server.post('/api/websiteSettings', requireConfiguredDatabase, requireAdmin, handlePutSettings);

  // ---------- Jobs CRUD & Status Routes ----------
  const handleGetJobs = async (req, res) => {
    try {
      const isAdminScope = req.query.scope === 'admin' && Boolean(getAdminFromReq(req));
      let list = await db.listJobs();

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
      res.status(500).json({ error: 'Failed to retrieve jobs from database: ' + (err?.message || err) });
    }
  };

  const handleGetJobById = async (req, res) => {
    try {
      const job = await db.findJobByIdOrSlug(req.params.id);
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
      res.status(500).json({ error: 'Failed to load job details: ' + (err?.message || err) });
    }
  };

  const handleCreateJob = async (req, res) => {
    try {
      const incoming = req.body || {};
      const nowIso = new Date().toISOString();
      const existingJobs = await db.listJobs();

      const baseSlug = slugifyTitle(incoming.title);
      let uniqueJobId =
        incoming.job_id && String(incoming.job_id).trim()
          ? String(incoming.job_id).trim()
          : `${baseSlug}-${Date.now().toString(36)}`;

      if (existingJobs.some((j) => String(j.job_id) === uniqueJobId || String(j.id) === uniqueJobId)) {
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
        existingJobs.length,
        { defaultStatus: incomingStatus }
      );

      const validation = validateJobPayload(candidate);
      if (!validation.valid) {
        return res.status(400).json({
          error: Object.values(validation.errors)[0] || 'Invalid job data.',
          validationErrors: validation.errors
        });
      }

      const savedJob = await db.createJob(candidate);
      res.status(201).json(savedJob);
    } catch (err) {
      res.status(500).json({ error: 'Failed to save job to database: ' + (err?.message || err) });
    }
  };

  const handleUpdateJob = async (req, res) => {
    try {
      const existing = await db.findJobByIdOrSlug(req.params.id);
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

      const savedJob = await db.updateJob(existing, updated);
      res.json(savedJob);
    } catch (err) {
      res.status(500).json({ error: 'Failed to update job in database: ' + (err?.message || err) });
    }
  };

  const handleStatusAction = (targetStatus) => async (req, res) => {
    try {
      const existing = await db.findJobByIdOrSlug(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Job posting not found.' });
      }

      const normalizedTarget = normalizeJobStatus(targetStatus, 'Draft');
      const updated = mergeJobUpdate(
        existing,
        {
          status: normalizedTarget,
          archived_at: normalizedTarget === 'Archived' ? new Date().toISOString() : null
        },
        0
      );

      const savedJob = await db.updateJob(existing, updated);
      res.json(savedJob);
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
      const existing = await db.findJobByIdOrSlug(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Job posting not found.' });
      }

      await db.deleteJob(existing);
      res.json({ deleted: true, id: existing.id, job_id: existing.job_id });
    } catch (err) {
      res.status(500).json({ error: 'Failed to delete job from database: ' + (err?.message || err) });
    }
  };

  server.get('/jobs', requireConfiguredDatabase, handleGetJobs);
  server.get('/api/jobs', requireConfiguredDatabase, handleGetJobs);
  server.get('/jobs/:id', requireConfiguredDatabase, handleGetJobById);
  server.get('/api/jobs/:id', requireConfiguredDatabase, handleGetJobById);

  server.post('/jobs', requireConfiguredDatabase, requireAdmin, handleCreateJob);
  server.post('/api/jobs', requireConfiguredDatabase, requireAdmin, handleCreateJob);
  server.put('/jobs/:id', requireConfiguredDatabase, requireAdmin, handleUpdateJob);
  server.put('/api/jobs/:id', requireConfiguredDatabase, requireAdmin, handleUpdateJob);
  server.patch('/jobs/:id', requireConfiguredDatabase, requireAdmin, handleUpdateJob);
  server.patch('/api/jobs/:id', requireConfiguredDatabase, requireAdmin, handleUpdateJob);
  server.post('/jobs/:id/publish', requireConfiguredDatabase, requireAdmin, handleStatusAction('Published'));
  server.post('/api/jobs/:id/publish', requireConfiguredDatabase, requireAdmin, handleStatusAction('Published'));
  server.post('/jobs/:id/unpublish', requireConfiguredDatabase, requireAdmin, handleStatusAction('Draft'));
  server.post('/api/jobs/:id/unpublish', requireConfiguredDatabase, requireAdmin, handleStatusAction('Draft'));
  server.post('/jobs/:id/close', requireConfiguredDatabase, requireAdmin, handleStatusAction('Closed'));
  server.post('/api/jobs/:id/close', requireConfiguredDatabase, requireAdmin, handleStatusAction('Closed'));
  server.patch('/jobs/:id/status', requireConfiguredDatabase, requireAdmin, handlePatchJobStatus);
  server.patch('/api/jobs/:id/status', requireConfiguredDatabase, requireAdmin, handlePatchJobStatus);
  server.delete('/jobs/:id', requireConfiguredDatabase, requireAdmin, handleDeleteJob);
  server.delete('/api/jobs/:id', requireConfiguredDatabase, requireAdmin, handleDeleteJob);

  // ---------- Applications Routes ----------
  const handleGetApplications = async (req, res) => {
    try {
      const list = await db.listApplications();
      res.json(list);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch applications from database: ' + (err?.message || err) });
    }
  };

  const handleCreateApplication = async (req, res) => {
    try {
      const body = req.body || {};
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const email = typeof body.email === 'string' ? body.email.trim() : '';
      const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
      const role = typeof body.role === 'string' ? body.role.trim() : '';
      const experience = typeof body.experience === 'string' ? body.experience.trim() : '';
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
        matchedJob = await db.findJobByIdOrSlug(body.job_id);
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

      let resumeData = null;
      if (typeof body.resume_data === 'string' && body.resume_data.startsWith('data:')) {
        if (body.resume_data.length > 4_800_000) {
          return res.status(400).json({ error: 'Resume file exceeds maximum allowed upload size.' });
        }
        resumeData = body.resume_data;
      }

      const nowIso = new Date().toISOString();
      const appNumber = body.application_number || `KSHH-${Math.floor(100000 + Math.random() * 900000)}`;

      const savedApp = await db.createApplication({
        name,
        phone,
        email,
        role: matchedJob ? matchedJob.title : role,
        job_id: matchedJob ? matchedJob.job_id : null,
        experience,
        location,
        currentctc: body.currentctc || body.currentCTC || '',
        expectedctc: body.expectedctc || body.expectedCTC || '',
        noticeperiod,
        message: typeof body.message === 'string' ? body.message.trim() : '',
        status: 'New',
        application_number: appNumber,
        resume_name: body.resume_name || body.resumeName || null,
        resume_url: body.resume_url || null,
        resume_data: resumeData,
        created_at: nowIso,
        updated_at: nowIso
      });

      res.status(201).json({
        id: savedApp.id,
        application_number: savedApp.application_number,
        role: savedApp.role,
        job_id: savedApp.job_id,
        status: savedApp.status,
        created_at: savedApp.created_at
      });
    } catch (err) {
      res.status(500).json({ error: 'Failed to submit application to database: ' + (err?.message || err) });
    }
  };

  const handleUpdateApplication = async (req, res) => {
    try {
      const nextStatus = req.body?.status;
      if (nextStatus && !VALID_APP_STATUSES.includes(nextStatus)) {
        return res.status(400).json({ error: 'Invalid application status.' });
      }
      const updated = await db.updateApplication(req.params.id, req.body || {});
      if (!updated) {
        return res.status(404).json({ error: 'Application not found.' });
      }
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: 'Failed to update application: ' + (err?.message || err) });
    }
  };

  const handleDownloadApplicationResume = async (req, res) => {
    try {
      const app = await db.findApplicationById(req.params.id);
      if (!app) {
        return res.status(404).json({ error: 'Application not found.' });
      }

      const fileObj = await db.downloadResume(app);
      if (fileObj) {
        const safeName = fileObj.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
        res.setHeader('Content-Type', fileObj.mime);
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        return res.send(fileObj.buffer);
      }

      if (app.resume_url && !app.resume_url.startsWith('storage://')) {
        return res.redirect(app.resume_url);
      }
      return res.status(404).json({ error: 'No resume file stored for this application.' });
    } catch (err) {
      res.status(500).json({ error: 'Failed to retrieve resume: ' + (err?.message || err) });
    }
  };

  server.get('/applications', requireConfiguredDatabase, requireAdmin, handleGetApplications);
  server.get('/api/applications', requireConfiguredDatabase, requireAdmin, handleGetApplications);
  server.post('/applications', requireConfiguredDatabase, handleCreateApplication);
  server.post('/api/applications', requireConfiguredDatabase, handleCreateApplication);
  server.patch('/applications/:id', requireConfiguredDatabase, requireAdmin, handleUpdateApplication);
  server.patch('/api/applications/:id', requireConfiguredDatabase, requireAdmin, handleUpdateApplication);
  server.put('/applications/:id', requireConfiguredDatabase, requireAdmin, handleUpdateApplication);
  server.put('/api/applications/:id', requireConfiguredDatabase, requireAdmin, handleUpdateApplication);
  server.get('/applications/:id/resume', requireConfiguredDatabase, requireAdmin, handleDownloadApplicationResume);
  server.get('/api/applications/:id/resume', requireConfiguredDatabase, requireAdmin, handleDownloadApplicationResume);

  // ---------- Protected Recruiters & Interviews ----------
  const handleGetCollection = (tableName) => async (req, res) => {
    try {
      const rows = await db.listCollection(tableName);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: `Failed to fetch ${tableName}: ` + (err?.message || err) });
    }
  };

  server.get('/recruiters', requireConfiguredDatabase, requireAdmin, handleGetCollection('recruiters'));
  server.get('/api/recruiters', requireConfiguredDatabase, requireAdmin, handleGetCollection('recruiters'));
  server.get('/interviews', requireConfiguredDatabase, requireAdmin, handleGetCollection('interviews'));
  server.get('/api/interviews', requireConfiguredDatabase, requireAdmin, handleGetCollection('interviews'));

  return server;
}

const server = createApiServer();
export default server;
