import React from 'react';
import http from 'http';
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '@testing-library/jest-dom';
import apiServer from '../../api/index.js';
import { AdminProvider } from '../admin/context/AdminContext';
import JobApplications from '../admin/pages/JobApplications';
import Careers from '../pages/Careers';

const SUPA_URL = 'https://gzspuubdjcllvejfqcmz.supabase.co';
const SUPA_KEY = 'sb_publishable_iIOpVIjwNhrVF4Bdw1LI8A_Ai4LN1Xp';

let server;
let baseUrl;
let adminToken;
const realFetch = globalThis.fetch;
const createdJobIds = [];
const createdAppIds = [];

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

afterEach(() => {
  cleanup();
});

afterAll(async () => {
  for (const appId of createdAppIds) {
    try {
      await fetch(`/api/applications/${encodeURIComponent(appId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
    } catch {}
  }
  for (const jobId of createdJobIds) {
    try {
      await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
    } catch {}
  }

  globalThis.fetch = realFetch;
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

describe('Direct Supabase Project (gzspuubdjcllvejfqcmz) Verification Tests 1-9', () => {
  let jobId;
  let jobSlug;

  it('TEST 1 & 2: Create job via Admin and Publish directly into Supabase public.jobs', async () => {
    const createRes = await fetch('/api/jobs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        title: 'Supabase Direct Architect Test',
        department: 'Cloud Architecture',
        description: 'Direct Supabase persistence verification role.',
        responsibilities: ['Architect multi-region Azure cloud'],
        required_skills: ['Azure', 'PostgreSQL', 'Terraform'],
        location: 'Hyderabad',
        salary_min: '15',
        salary_max: '22',
        experience: '8–10 Years',
        employment_type: 'Full Time',
        status: 'Draft'
      })
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    jobId = created.id;
    jobSlug = created.job_id;
    createdJobIds.push(jobId);

    // Publish
    const pubRes = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    expect(pubRes.status).toBe(200);
    expect((await pubRes.json()).status).toBe('Published');

    // Verify directly against Supabase REST API
    const directJob = await realFetch(`${SUPA_URL}/rest/v1/jobs?id=eq.${jobId}&select=*`, {
      headers: { apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` }
    }).then((r) => r.json());
    expect(directJob.length).toBe(1);
    expect(directJob[0].status).toBe('Published');
  });

  it('TEST 3 & 4: Submit 5 independent applications -> all 5 exist in Supabase public.applications', async () => {
    for (let i = 1; i <= 5; i++) {
      const appRes = await fetch('/api/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Supa Candidate ${i}`,
          email: `supa.cand.${i}@example.com`,
          phone: `990000000${i}`,
          role: 'Supabase Direct Architect Test',
          job_id: jobSlug,
          experience: `${4 + i} Years`,
          location: 'Hyderabad',
          noticeperiod: '30 Days',
          resume_name: `supa_${i}.pdf`
        })
      });
      expect(appRes.status).toBe(201);
      const saved = await appRes.json();
      createdAppIds.push(saved.id);
    }

    const directApps = await realFetch(
      `${SUPA_URL}/rest/v1/applications?job_id=eq.${encodeURIComponent(jobSlug)}&select=*`,
      { headers: { apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` } }
    ).then((r) => r.json());
    expect(directApps.length).toBe(5);
  });

  it('TEST 5 & 6: Admin Applications renders all 5 candidates across 10 consecutive refreshes', async () => {
    localStorage.setItem('hireheaven_admin_auth', 'true');
    localStorage.setItem('hireheaven_admin_token', adminToken);

    for (let refresh = 1; refresh <= 10; refresh++) {
      render(
        <MemoryRouter initialEntries={['/admin/applications']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <AdminProvider>
            <Routes>
              <Route path="/admin/applications" element={<JobApplications title="All Job Applications" statusFilters={null} />} />
            </Routes>
          </AdminProvider>
        </MemoryRouter>
      );
      await waitFor(() => {
        for (let i = 1; i <= 5; i++) {
          expect(screen.getByText(`Supa Candidate ${i}`)).toBeInTheDocument();
        }
      });
      cleanup();
    }
  }, 30000);

  it('TEST 7: Refresh User Careers page keeps published job visible from Supabase', async () => {
    for (let i = 0; i < 2; i++) {
      render(
        <MemoryRouter initialEntries={['/careers']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <Routes>
            <Route path="/careers" element={<Careers />} />
          </Routes>
        </MemoryRouter>
      );
      await waitFor(() => {
        expect(screen.getByText('Supabase Direct Architect Test')).toBeInTheDocument();
      });
      cleanup();
    }
  }, 30000);

  it('TEST 8 & 9: Serverless restart preserves all Supabase records; updating 1 applicant status leaves other 4 untouched', async () => {
    await new Promise((resolve) => server.close(resolve));
    server = await startTestServer();

    const targetAppId = createdAppIds[0];
    const patchRes = await fetch(`/api/applications/${encodeURIComponent(targetAppId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ status: 'Shortlisted' })
    });
    expect(patchRes.status).toBe(200);

    const directApps = await realFetch(
      `${SUPA_URL}/rest/v1/applications?job_id=eq.${encodeURIComponent(jobSlug)}&select=id,status`,
      { headers: { apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` } }
    ).then((r) => r.json());

    expect(directApps.length).toBe(5);
    const updatedRow = directApps.find((a) => a.id === targetAppId);
    const otherRows = directApps.filter((a) => a.id !== targetAppId);
    expect(updatedRow.status).toBe('Shortlisted');
    expect(otherRows.every((r) => r.status === 'New')).toBe(true);
  });
});
