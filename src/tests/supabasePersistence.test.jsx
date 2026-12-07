import http from 'http';
import express from 'express';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApiServer } from '../../api/index.js';

/**
 * Simulates an external persistent Supabase PostgREST + Storage service
 * completely independent of serverless Lambda instances so cold starts
 * and redeployments can be tested end-to-end.
 */
function createMockSupabaseService() {
  const remoteDb = {
    jobs: [],
    applications: [],
    settings: [
      {
        id: 1,
        company_name: 'KS HIRE HEAVEN SOFTWARE INDIA PRIVATE LIMITED',
        email: 'kshh@kshireheaven.in',
        phone: '70758364341',
        office_location: 'Alt. F Begumpet'
      }
    ],
    storage: {}
  };
  let nextAppId = 1;

  const app = express();
  app.use(express.json({ limit: '8mb' }));
  app.use(express.raw({ type: '*/*', limit: '8mb' }));

  const applyEqFilters = (rows, query) => {
    let result = [...rows];
    for (const [k, v] of Object.entries(query)) {
      if (typeof v === 'string' && v.startsWith('eq.')) {
        const val = v.slice(3);
        result = result.filter((r) => String(r[k]) === val);
      }
    }
    return result;
  };

  const isSingle = (req) =>
    (req.headers.accept || '').includes('application/vnd.pgrst.object+json');

  // /rest/v1/:table
  app.get('/rest/v1/:table', (req, res) => {
    const table = req.params.table;
    if (!remoteDb[table]) return res.status(404).json({ message: 'Table not found' });
    let rows = applyEqFilters(remoteDb[table], req.query);
    if (req.query.order && req.query.order.includes('.desc')) {
      const col = req.query.order.split('.')[0];
      rows.sort((a, b) => new Date(b[col] || 0) - new Date(a[col] || 0));
    }
    if (isSingle(req)) {
      if (rows.length === 0) return res.status(200).json(null);
      return res.json(rows[0]);
    }
    return res.json(rows);
  });

  app.post('/rest/v1/:table', (req, res) => {
    const table = req.params.table;
    if (!remoteDb[table]) return res.status(404).json({ message: 'Table not found' });
    const incoming = Array.isArray(req.body) ? req.body : [req.body];
    const inserted = incoming.map((row) => {
      const copy = { ...row };
      if (table === 'applications' && !copy.id) {
        copy.id = nextAppId++;
      }
      if (req.query.on_conflict) {
        const key = req.query.on_conflict;
        const existingIdx = remoteDb[table].findIndex((r) => String(r[key]) === String(copy[key]));
        if (existingIdx !== -1) {
          remoteDb[table][existingIdx] = { ...remoteDb[table][existingIdx], ...copy };
          return remoteDb[table][existingIdx];
        }
      }
      remoteDb[table].push(copy);
      return copy;
    });

    if (isSingle(req)) return res.status(201).json(inserted[0]);
    return res.status(201).json(inserted);
  });

  app.patch('/rest/v1/:table', (req, res) => {
    const table = req.params.table;
    if (!remoteDb[table]) return res.status(404).json({ message: 'Table not found' });
    const matches = applyEqFilters(remoteDb[table], req.query);
    const updated = [];
    for (const m of matches) {
      const idx = remoteDb[table].indexOf(m);
      remoteDb[table][idx] = { ...m, ...req.body, updated_at: new Date().toISOString() };
      updated.push(remoteDb[table][idx]);
    }
    if (isSingle(req)) return res.json(updated[0] || null);
    return res.json(updated);
  });

  app.delete('/rest/v1/:table', (req, res) => {
    const table = req.params.table;
    if (!remoteDb[table]) return res.status(404).json({ message: 'Table not found' });
    const matches = applyEqFilters(remoteDb[table], req.query);
    remoteDb[table] = remoteDb[table].filter((r) => !matches.includes(r));
    return res.status(204).end();
  });

  // Supabase Storage mock
  app.post('/storage/v1/object/:bucket/:path', (req, res) => {
    const key = `${req.params.bucket}/${req.params.path}`;
    remoteDb.storage[key] = req.body;
    res.json({ Key: key });
  });

  app.get('/storage/v1/object/:bucket/:path', (req, res) => {
    const key = `${req.params.bucket}/${req.params.path}`;
    if (!remoteDb.storage[key]) return res.status(404).json({ error: 'Not found' });
    res.setHeader('Content-Type', 'application/pdf');
    res.send(remoteDb.storage[key]);
  });

  return { app, remoteDb };
}

const listenApp = (expressApp) =>
  new Promise((resolve) => {
    const srv = http.createServer(expressApp);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      resolve({ srv, url: `http://127.0.0.1:${addr.port}` });
    });
  });

const closeServer = (srv) =>
  new Promise((resolve) => (srv ? srv.close(resolve) : resolve()));

describe('Supabase Production Persistence & Serverless Cold-Start Suite', () => {
  let supaServer;
  let supaUrl;
  let mockRemoteDb;
  let apiSrv;
  let apiUrl;
  let adminToken;

  beforeAll(async () => {
    const mock = createMockSupabaseService();
    mockRemoteDb = mock.remoteDb;
    const started = await listenApp(mock.app);
    supaServer = started.srv;
    supaUrl = started.url;
  });

  afterAll(async () => {
    await closeServer(apiSrv);
    await closeServer(supaServer);
  });

  it('Enforces explicit 503 configuration error in serverless production when Supabase env vars are missing', async () => {
    const unconfiguredApp = createApiServer({
      isServerless: true,
      env: {}
    });
    const { srv, url } = await listenApp(unconfiguredApp);
    try {
      const health = await fetch(`${url}/api/health`).then((r) => r.json());
      expect(health.status).toBe('misconfigured');
      expect(health.storageMode).toBe('unconfigured');
      expect(health.persistentRemote).toBe(false);

      const jobsRes = await fetch(`${url}/api/jobs`);
      expect(jobsRes.status).toBe(503);
      const jobsErr = await jobsRes.json();
      expect(jobsErr.code).toBe('SUPABASE_NOT_CONFIGURED');

      const loginRes = await fetch(`${url}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'kshh@kshireheaven.in', password: 'Hireheaven@2026##' })
      });
      const { token } = await loginRes.json();

      const createRes = await fetch(`${url}/api/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ title: 'Should Fail Without DB' })
      });
      expect(createRes.status).toBe(503);
    } finally {
      await closeServer(srv);
    }
  });

  it('TEST 1-9: Full Supabase persistence across Admin/User panels, cold starts, and redeployments', async () => {
    // Boot Serverless Container #1 connected to Supabase
    const env = {
      SUPABASE_URL: supaUrl,
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key'
    };
    const instance1 = createApiServer({ isServerless: true, env });
    const started1 = await listenApp(instance1);
    apiSrv = started1.srv;
    apiUrl = started1.url;

    const health1 = await fetch(`${apiUrl}/api/health`).then((r) => r.json());
    expect(health1.status).toBe('ok');
    expect(health1.storageMode).toBe('supabase-postgres');
    expect(health1.persistentRemote).toBe(true);

    // Admin login
    const loginRes = await fetch(`${apiUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'kshh@kshireheaven.in', password: 'Hireheaven@2026##' })
    });
    expect(loginRes.status).toBe(200);
    adminToken = (await loginRes.json()).token;

    // TEST 1: Create and Publish a job -> saved permanently in Supabase
    const createRes = await fetch(`${apiUrl}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        title: 'Azure Cloud Database Architect',
        department: 'Cloud Data',
        description: 'Architect production Azure & PostgreSQL platforms.',
        responsibilities: ['Design HA database topologies'],
        required_skills: ['PostgreSQL', 'Supabase', 'Azure'],
        location: 'Hyderabad',
        salary_min: '15',
        salary_max: '22',
        experience: '8–10 Years',
        employment_type: 'Full Time',
        openings: 2,
        status: 'Published'
      })
    });
    expect(createRes.status).toBe(201);
    const createdJob = await createRes.json();
    expect(createdJob.status).toBe('Published');
    expect(mockRemoteDb.jobs).toHaveLength(1);
    expect(mockRemoteDb.jobs[0].status).toBe('Published');

    // TEST 2: Admin refresh retrieves Published job from Supabase
    const adminList1 = await fetch(`${apiUrl}/api/jobs?scope=admin`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    }).then((r) => r.json());
    expect(adminList1).toHaveLength(1);
    expect(adminList1[0].status).toBe('Published');

    // TEST 3: Simulate Serverless Cold Start (destroy Container #1, boot Container #2)
    await closeServer(apiSrv);
    const instance2 = createApiServer({ isServerless: true, env });
    const started2 = await listenApp(instance2);
    apiSrv = started2.srv;
    apiUrl = started2.url;

    // TEST 4 & 5: User Careers API on Container #2 returns the Published job across refreshes
    const publicList = await fetch(`${apiUrl}/api/jobs`).then((r) => r.json());
    expect(publicList).toHaveLength(1);
    expect(publicList[0].title).toBe('Azure Cloud Database Architect');
    expect(publicList[0].status).toBe('Published');

    // TEST 6: User submits an application with resume -> saved in Supabase + Storage
    const applyRes = await fetch(`${apiUrl}/api/applications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Priya Nair',
        phone: '9876543210',
        email: 'priya@example.com',
        role: createdJob.title,
        job_id: createdJob.job_id,
        experience: '8 Years',
        location: 'Hyderabad',
        noticeperiod: '30 Days',
        resume_name: 'priya_cv.pdf',
        resume_data: 'data:application/pdf;base64,JVBERi0xLjQ='
      })
    });
    expect(applyRes.status).toBe(201);
    expect(mockRemoteDb.applications).toHaveLength(1);

    // TEST 7: Admin logout & login on fresh Container #3 (Vercel Redeploy simulation)
    await closeServer(apiSrv);
    const instance3 = createApiServer({ isServerless: true, env });
    const started3 = await listenApp(instance3);
    apiSrv = started3.srv;
    apiUrl = started3.url;

    const reloginRes = await fetch(`${apiUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'kshh@kshireheaven.in', password: 'Hireheaven@2026##' })
    });
    const newToken = (await reloginRes.json()).token;

    const [redeployJobs, redeployApps] = await Promise.all([
      fetch(`${apiUrl}/api/jobs?scope=admin`, { headers: { Authorization: `Bearer ${newToken}` } }).then((r) => r.json()),
      fetch(`${apiUrl}/api/applications`, { headers: { Authorization: `Bearer ${newToken}` } }).then((r) => r.json())
    ]);
    expect(redeployJobs).toHaveLength(1);
    expect(redeployJobs[0].status).toBe('Published');
    expect(redeployApps).toHaveLength(1);
    expect(redeployApps[0].name).toBe('Priya Nair');

    // TEST 9: Edit job without passing status -> updates existing row without duplicates & stays Published
    const editRes = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(createdJob.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${newToken}` },
      body: JSON.stringify({
        description: 'Updated Supabase + PostgreSQL architecture scope.'
      })
    });
    expect(editRes.status).toBe(200);
    const edited = await editRes.json();
    expect(edited.status).toBe('Published');
    expect(mockRemoteDb.jobs).toHaveLength(1);
    expect(mockRemoteDb.jobs[0].description).toBe('Updated Supabase + PostgreSQL architecture scope.');
  });
});
