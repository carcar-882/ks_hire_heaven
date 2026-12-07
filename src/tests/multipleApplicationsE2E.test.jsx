import React from 'react';
import http from 'http';
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '@testing-library/jest-dom';
import apiServer from '../../api/index.js';
import { AdminProvider } from '../admin/context/AdminContext';
import JobApplications from '../admin/pages/JobApplications';
import Dashboard from '../admin/pages/Dashboard';

let server;
let baseUrl;
let adminToken;
const realFetch = globalThis.fetch;
const createdJobIds = [];
const createdAppIds = [];

beforeAll(async () => {
  global.IntersectionObserver = class {
    constructor() {}
    observe() { return null; }
    unobserve() { return null; }
    disconnect() { return null; }
  };
  window.scrollTo = () => {};
  window.confirm = () => true;

  server = http.createServer(apiServer);
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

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

const renderAdminApplications = (initialRoute = '/admin/applications') =>
  render(
    <MemoryRouter initialEntries={[initialRoute]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AdminProvider>
        <Routes>
          <Route path="/admin/applications" element={<JobApplications title="All Job Applications" statusFilters={null} />} />
          <Route path="/admin/dashboard" element={<Dashboard />} />
        </Routes>
      </AdminProvider>
    </MemoryRouter>
  );

describe('Multi-Candidate Job Applications End-to-End Suite against Supabase (Tests 1-10)', () => {
  let job1Slug;
  let job1Id;
  let job2Slug;
  let initialAppsCount = 0;

  const submitCandidate = async (jobSlug, jobTitle, index) => {
    const res = await fetch('/api/applications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `Candidate ${jobTitle.split(' ')[0]} ${index}`,
        email: `candidate.${jobSlug}.${index}@example.com`,
        phone: `98765432${String(index).padStart(2, '0')}`,
        role: jobTitle,
        job_id: jobSlug,
        experience: `${3 + (index % 5)} Years`,
        location: 'Hyderabad',
        currentctc: '10 LPA',
        expectedctc: '14 LPA',
        noticeperiod: '30 Days',
        message: `Cover letter for ${jobTitle} from Candidate ${index}`,
        resume_name: `resume_${jobSlug}_${index}.pdf`,
        resume_data: 'data:application/pdf;base64,JVBERi0xLjQK'
      })
    });
    expect(res.status).toBe(201);
    const saved = await res.json();
    createdAppIds.push(saved.id);
    return saved;
  };

  it('TEST 1 & Existing Preservation: Preserves existing Supabase applications and creates Azure Architect test job', async () => {
    const existingRes = await fetch('/api/applications', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    expect(existingRes.status).toBe(200);
    const existingApps = await existingRes.json();
    initialAppsCount = existingApps.length;
    expect(initialAppsCount).toBeGreaterThanOrEqual(2); // Existing KSHH0005 & KSHH0006

    const createJobRes = await fetch('/api/jobs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        title: 'Azure Architect Test Role',
        department: 'Cloud Architecture',
        description: 'Architect enterprise Azure cloud migrations.',
        responsibilities: ['Design cloud landing zones'],
        required_skills: ['Azure', 'Terraform'],
        location: 'Hyderabad',
        salary_min: '14',
        salary_max: '20',
        experience: '8–10 Years',
        employment_type: 'Full Time',
        status: 'Published'
      })
    });
    expect(createJobRes.status).toBe(201);
    const job1 = await createJobRes.json();
    job1Id = job1.id;
    job1Slug = job1.job_id;
    createdJobIds.push(job1Id);
  });

  it('TEST 2, 3, 4 & 5: 5+5 candidates apply to the same job -> all 10 stored in Supabase & survive refresh', async () => {
    localStorage.setItem('hireheaven_admin_auth', 'true');
    localStorage.setItem('hireheaven_admin_token', adminToken);

    for (let i = 1; i <= 5; i++) {
      const saved = await submitCandidate(job1Slug, 'Azure Architect Test Role', i);
      expect(saved.resume_url).toContain('gzspuubdjcllvejfqcmz.supabase.co/storage/v1/object/public/resumes/');
    }

    renderAdminApplications();
    await waitFor(() => {
      for (let i = 1; i <= 5; i++) {
        expect(screen.getByText(`Candidate Azure ${i}`)).toBeInTheDocument();
      }
    });
    cleanup();

    for (let i = 6; i <= 10; i++) {
      await submitCandidate(job1Slug, 'Azure Architect Test Role', i);
    }

    // Multiple consecutive refreshes keep all 10 visible
    for (let r = 0; r < 3; r++) {
      renderAdminApplications();
      await waitFor(() => {
        for (let i = 1; i <= 10; i++) {
          expect(screen.getByText(`Candidate Azure ${i}`)).toBeInTheDocument();
        }
      });
      cleanup();
    }

    const allRes = await fetch('/api/applications', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const allApps = await allRes.json();
    expect(allApps.length).toBe(initialAppsCount + 10);
  }, 30000);

  it('TEST 6: Second job receives 3 applications -> associated properly with respective jobs & Dashboard counts', async () => {
    const createJob2Res = await fetch('/api/jobs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        title: 'DevOps Platform Engineer Test',
        department: 'DevOps',
        description: 'Manage Kubernetes and CI/CD automation.',
        responsibilities: ['Build CI/CD pipelines'],
        required_skills: ['Kubernetes', 'Docker'],
        location: 'Hyderabad',
        salary_min: '10',
        salary_max: '15',
        experience: '3–5 Years',
        employment_type: 'Full Time',
        status: 'Published'
      })
    });
    const job2 = await createJob2Res.json();
    job2Slug = job2.job_id;
    createdJobIds.push(job2.id);

    for (let i = 1; i <= 3; i++) {
      await submitCandidate(job2Slug, 'DevOps Platform Engineer Test', i);
    }

    const job1Apps = await fetch(`/api/jobs/${encodeURIComponent(job1Slug)}/applications`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    }).then((r) => r.json());
    expect(job1Apps.length).toBe(10);

    const job2Apps = await fetch(`/api/jobs/${encodeURIComponent(job2Slug)}/applications`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    }).then((r) => r.json());
    expect(job2Apps.length).toBe(3);

    renderAdminApplications('/admin/dashboard');
    await waitFor(() => {
      expect(screen.getByText('10 Applications')).toBeInTheDocument();
      expect(screen.getByText('3 Applications')).toBeInTheDocument();
    });
    cleanup();
  });

  it('TEST 7: Updating one applicant status updates only that record in Supabase and does not modify job status', async () => {
    renderAdminApplications();
    await waitFor(() => {
      expect(screen.getByText('Candidate Azure 1')).toBeInTheDocument();
    });

    const select1 = screen.getByLabelText('Status for Candidate Azure 1');
    fireEvent.change(select1, { target: { value: 'Interview Scheduled' } });

    await waitFor(() => {
      expect(screen.getByText(/Candidate status updated to "Interview Scheduled"/i)).toBeInTheDocument();
    });

    const select2 = screen.getByLabelText('Status for Candidate Azure 2');
    expect(select2.value).toBe('New');

    const jobCheck = await fetch(`/api/jobs/${encodeURIComponent(job1Id)}?scope=admin`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    }).then((r) => r.json());
    expect(jobCheck.status).toBe('Published');
    cleanup();
  });

  it('TEST 8 & TEST 9: Search by email/name, view full applicant details & Supabase resume link', async () => {
    renderAdminApplications();
    await waitFor(() => {
      expect(screen.getByText('Candidate Azure 7')).toBeInTheDocument();
    });

    const searchInput = screen.getByLabelText('Search applications');
    fireEvent.change(searchInput, { target: { value: `candidate.${job1Slug}.7@example.com` } });
    expect(screen.getByText('Candidate Azure 7')).toBeInTheDocument();
    expect(screen.queryByText('Candidate Azure 8')).not.toBeInTheDocument();

    const viewButtons = screen.getAllByTitle('View Complete Details');
    fireEvent.click(viewButtons[0]);
    expect(screen.getByText('Cover letter for Azure Architect Test Role from Candidate 7')).toBeInTheDocument();
    expect(screen.getByText(`resume_${job1Slug}_7.pdf`)).toBeInTheDocument();
    cleanup();
  });

  it('TEST 10: Logout, re-login, and delete an application without losing other records', async () => {
    localStorage.removeItem('hireheaven_admin_auth');
    localStorage.removeItem('hireheaven_admin_token');

    const relogin = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'kshh@kshireheaven.in', password: 'Hireheaven@2026##' })
    });
    const reloginData = await relogin.json();
    adminToken = reloginData.token;
    localStorage.setItem('hireheaven_admin_auth', 'true');
    localStorage.setItem('hireheaven_admin_token', adminToken);

    renderAdminApplications();
    await waitFor(() => {
      expect(screen.getByText('Candidate Azure 10')).toBeInTheDocument();
    });

    const beforeApps = await fetch('/api/applications', {
      headers: { Authorization: `Bearer ${adminToken}` }
    }).then((r) => r.json());
    const targetApp = beforeApps.find((a) => a.name === 'Candidate Azure 10');
    expect(targetApp).toBeTruthy();

    const delRes = await fetch(`/api/applications/${targetApp.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    expect(delRes.status).toBe(200);

    // Remove deleted id from cleanup list
    const idx = createdAppIds.indexOf(targetApp.id);
    if (idx !== -1) createdAppIds.splice(idx, 1);

    const afterApps = await fetch('/api/applications', {
      headers: { Authorization: `Bearer ${adminToken}` }
    }).then((r) => r.json());
    expect(afterApps.length).toBe(beforeApps.length - 1);
    cleanup();
  });
});
