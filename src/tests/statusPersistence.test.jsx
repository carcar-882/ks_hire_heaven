import React from 'react';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '@testing-library/jest-dom';
import apiServer from '../../api/index.js';
import { AdminProvider } from '../admin/context/AdminContext';
import Jobs from '../admin/pages/Jobs';
import Careers from '../pages/Careers';
import { normalizeJobRecord, mergeJobUpdate, normalizeJobStatus } from '../utils/jobUtils';

const DB_PATH = path.resolve(process.cwd(), 'db.json');

let server;
let baseUrl;
let originalDbSnapshot;
let adminToken;
const realFetch = globalThis.fetch;

const startTestServer = async () => {
  const srv = http.createServer(apiServer);
  await new Promise((resolve) => {
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
  return srv;
};

beforeAll(async () => {
  originalDbSnapshot = fs.readFileSync(DB_PATH, 'utf8');

  global.IntersectionObserver = class {
    constructor() {}
    observe() { return null; }
    unobserve() { return null; }
    disconnect() { return null; }
  };
  window.scrollTo = () => {};

  server = await startTestServer();

  globalThis.fetch = (input, init) => {
    const url = typeof input === 'string' && input.startsWith('/') ? `${baseUrl}${input}` : input;
    return realFetch(url, init);
  };

  const loginRes = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'kshh@kshireheaven.in',
      password: 'Hireheaven@2026##'
    })
  });
  const loginData = await loginRes.json();
  adminToken = loginData.token;
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (originalDbSnapshot !== undefined) {
    fs.writeFileSync(DB_PATH, originalDbSnapshot, 'utf8');
  }
});

const renderAdminJobs = () =>
  render(
    <MemoryRouter initialEntries={['/admin/jobs']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AdminProvider>
        <Routes>
          <Route path="/admin/jobs" element={<Jobs />} />
        </Routes>
      </AdminProvider>
    </MemoryRouter>
  );

const renderPublicCareers = () =>
  render(
    <MemoryRouter initialEntries={['/careers']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/careers" element={<Careers />} />
      </Routes>
    </MemoryRouter>
  );

describe('Job Publishing Status Persistence Suite (Tests 1-11)', () => {
  let job1Id;
  let job1Slug;
  let job2Id;

  it('Unit Guards: Case-insensitive normalization and partial updates never revert Published to Draft', () => {
    expect(normalizeJobStatus('published')).toBe('Published');
    expect(normalizeJobStatus('PUBLISHED')).toBe('Published');
    expect(normalizeJobStatus('closed')).toBe('Closed');
    expect(normalizeJobStatus('draft')).toBe('Draft');

    const normalized = normalizeJobRecord({ id: 99, title: 'Test', status: 'published' });
    expect(normalized.status).toBe('Published');

    const existing = normalizeJobRecord({ id: 100, title: 'Cloud Eng', status: 'Published' });
    // Partial update omitting status or passing empty/null status MUST preserve 'Published'
    const partial1 = mergeJobUpdate(existing, { description: 'Updated desc' });
    expect(partial1.status).toBe('Published');

    const partial2 = mergeJobUpdate(existing, { description: 'Updated desc 2', status: null });
    expect(partial2.status).toBe('Published');
  });

  it('TEST 1 & TEST 2: Create & Publish a new job -> persists as Published across Admin refresh', async () => {
    localStorage.setItem('hireheaven_admin_auth', 'true');
    localStorage.setItem('hireheaven_admin_token', adminToken);

    const res = await fetch('/api/jobs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        title: 'Azure Security Architect Persistence Test',
        department: 'Cloud Security',
        description: 'Lead Azure enterprise zero-trust security architecture.',
        responsibilities: ['Design Defender for Cloud posture'],
        required_skills: ['Azure Security', 'Sentinel', 'IAM'],
        location: 'Hyderabad',
        salary_min: '16',
        salary_max: '22',
        experience: '7–10 Years',
        employment_type: 'Full Time',
        openings: 2,
        status: 'Published'
      })
    });

    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created.status).toBe('Published');
    job1Id = created.id;
    job1Slug = created.job_id;

    // Verify directly in disk db.json
    const dbOnDisk = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    const diskJob = dbOnDisk.jobs.find((j) => j.id === job1Id);
    expect(diskJob.status).toBe('Published');

    // Simulate Admin browser refresh (remount AdminProvider + Jobs)
    renderAdminJobs();
    await waitFor(() => {
      expect(screen.getByText('Azure Security Architect Persistence Test')).toBeInTheDocument();
    });
    const row = screen.getByText('Azure Security Architect Persistence Test').closest('tr');
    expect(row).toHaveTextContent('Published');
    cleanup();
  });

  it('TEST 3: Logout and re-login into Admin preserves Published status', async () => {
    localStorage.removeItem('hireheaven_admin_auth');
    localStorage.removeItem('hireheaven_admin_token');

    // Re-authenticate
    const relogin = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'kshh@kshireheaven.in', password: 'Hireheaven@2026##' })
    });
    const reloginData = await relogin.json();
    expect(relogin.status).toBe(200);
    adminToken = reloginData.token;
    localStorage.setItem('hireheaven_admin_auth', 'true');
    localStorage.setItem('hireheaven_admin_token', adminToken);

    renderAdminJobs();
    await waitFor(() => {
      expect(screen.getByText('Azure Security Architect Persistence Test')).toBeInTheDocument();
    });
    const row = screen.getByText('Azure Security Architect Persistence Test').closest('tr');
    expect(row).toHaveTextContent('Published');
    cleanup();
  });

  it('TEST 4 & TEST 5: User Careers page renders newly published job and keeps it visible after refresh', async () => {
    renderPublicCareers();
    await waitFor(() => {
      expect(screen.getByText('Azure Security Architect Persistence Test')).toBeInTheDocument();
    });
    cleanup();

    // Refresh User Careers page
    renderPublicCareers();
    await waitFor(() => {
      expect(screen.getByText('Azure Security Architect Persistence Test')).toBeInTheDocument();
    });
    cleanup();
  });

  it('TEST 6: Partial edit of published job description preserves Published status', async () => {
    const patchRes = await fetch(`/api/jobs/${encodeURIComponent(job1Id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        description: 'Updated enterprise zero-trust security architecture and governance.'
      })
    });

    expect(patchRes.status).toBe(200);
    const updated = await patchRes.json();
    expect(updated.status).toBe('Published');
    expect(updated.description).toContain('Updated enterprise zero-trust');

    const dbOnDisk = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    const diskJob = dbOnDisk.jobs.find((j) => j.id === job1Id);
    expect(diskJob.status).toBe('Published');
  });

  it('TEST 7 & TEST 8: Unpublishing to Draft hides job publicly and keeps Draft after refresh; re-publishing restores it', async () => {
    // TEST 7: Intentionally change status to Draft
    const unpubRes = await fetch(`/api/jobs/${encodeURIComponent(job1Id)}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ status: 'Draft' })
    });
    expect(unpubRes.status).toBe(200);
    expect((await unpubRes.json()).status).toBe('Draft');

    renderPublicCareers();
    await waitFor(() => {
      expect(screen.getByText('Freshers Opportunity')).toBeInTheDocument();
    });
    expect(screen.queryByText('Azure Security Architect Persistence Test')).not.toBeInTheDocument();
    cleanup();

    // Admin refresh shows Draft
    renderAdminJobs();
    await waitFor(() => {
      expect(screen.getByText('Azure Security Architect Persistence Test')).toBeInTheDocument();
    });
    expect(screen.getByText('Azure Security Architect Persistence Test').closest('tr')).toHaveTextContent('Draft');
    cleanup();

    // TEST 8: Publish the same job again
    const pubRes = await fetch(`/api/jobs/${encodeURIComponent(job1Id)}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    expect(pubRes.status).toBe(200);
    expect((await pubRes.json()).status).toBe('Published');

    renderPublicCareers();
    await waitFor(() => {
      expect(screen.getByText('Azure Security Architect Persistence Test')).toBeInTheDocument();
    });
    cleanup();
  });

  it('TEST 9 & TEST 10: Multiple published jobs persist across refresh and match on desktop & mobile', async () => {
    const res2 = await fetch('/api/jobs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        title: 'Multi-Publish Site Reliability Engineer',
        department: 'SRE',
        description: 'Ensure 99.99% uptime across Azure Kubernetes workloads.',
        responsibilities: ['Manage SLAs and observability'],
        required_skills: ['Prometheus', 'Grafana', 'Azure Monitor'],
        location: 'Hyderabad',
        salary_min: '12',
        salary_max: '18',
        experience: '5–8 Years',
        employment_type: 'Full Time',
        openings: 2,
        status: 'Published'
      })
    });
    expect(res2.status).toBe(201);
    job2Id = (await res2.json()).id;

    // Desktop view
    window.innerWidth = 1280;
    window.dispatchEvent(new Event('resize'));
    renderPublicCareers();
    await waitFor(() => {
      expect(screen.getByText('Azure Security Architect Persistence Test')).toBeInTheDocument();
      expect(screen.getByText('Multi-Publish Site Reliability Engineer')).toBeInTheDocument();
    });
    cleanup();

    // Mobile view
    window.innerWidth = 375;
    window.dispatchEvent(new Event('resize'));
    renderPublicCareers();
    await waitFor(() => {
      expect(screen.getByText('Azure Security Architect Persistence Test')).toBeInTheDocument();
      expect(screen.getByText('Multi-Publish Site Reliability Engineer')).toBeInTheDocument();
    });
    cleanup();
  });

  it('TEST 11: Server restart preserves all Published job statuses', async () => {
    // Shut down server and start a fresh server instance
    await new Promise((resolve) => server.close(resolve));
    server = await startTestServer();

    const adminRes = await fetch('/api/jobs?scope=admin', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    expect(adminRes.status).toBe(200);
    const adminJobs = await adminRes.json();

    const j1 = adminJobs.find((j) => j.id === job1Id || j.job_id === job1Slug);
    const j2 = adminJobs.find((j) => j.id === job2Id);
    expect(j1?.status).toBe('Published');
    expect(j2?.status).toBe('Published');

    const pubRes = await fetch('/api/jobs');
    const pubJobs = await pubRes.json();
    expect(pubJobs.some((j) => j.id === job1Id)).toBe(true);
    expect(pubJobs.some((j) => j.id === job2Id)).toBe(true);
  });
});
