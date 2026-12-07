import React from 'react';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '@testing-library/jest-dom';
import apiServer from '../../api/index.js';
import Careers from '../pages/Careers';
import JobDetails from '../pages/JobDetails';
import { matchesExperienceFilter } from '../utils/jobUtils';

const DB_PATH = path.resolve(process.cwd(), 'db.json');

let server;
let baseUrl;
let originalDbSnapshot;
let adminToken;
const realFetch = globalThis.fetch;

beforeAll(async () => {
  originalDbSnapshot = fs.readFileSync(DB_PATH, 'utf8');

  global.IntersectionObserver = class {
    constructor() {}
    observe() { return null; }
    unobserve() { return null; }
    disconnect() { return null; }
  };
  window.scrollTo = () => {};

  server = http.createServer(apiServer);
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  // Route relative /api calls to our live test Express server
  globalThis.fetch = (input, init) => {
    const url = typeof input === 'string' && input.startsWith('/') ? `${baseUrl}${input}` : input;
    return realFetch(url, init);
  };

  // Authenticate admin via real login endpoint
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

beforeEach(() => {
  localStorage.clear();
});

const renderCareers = () =>
  render(
    <MemoryRouter initialEntries={['/careers']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/careers" element={<Careers />} />
        <Route path="/careers/:jobId" element={<JobDetails />} />
      </Routes>
    </MemoryRouter>
  );

const renderJobDetails = (jobId) =>
  render(
    <MemoryRouter initialEntries={[`/careers/${jobId}`]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/careers" element={<Careers />} />
        <Route path="/careers/:jobId" element={<JobDetails />} />
      </Routes>
    </MemoryRouter>
  );

describe('End-to-End Job Creation, Publishing, Visibility & Security Suite', () => {
  let testJobId;
  let testJobSlug;

  it('Security Check: Rejects unauthenticated admin mutations and application reads', async () => {
    const postRes = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Unauthorized Job' })
    });
    expect(postRes.status).toBe(401);

    const appsRes = await fetch('/api/applications');
    expect(appsRes.status).toBe(401);

    const healthRes = await fetch('/api/health');
    expect(healthRes.status).toBe(200);
    const health = await healthRes.json();
    expect(health.status).toBe('ok');
  });

  it('TEST 1: Admin creates and publishes a new job; job appears on public API and Careers page', async () => {
    expect(adminToken).toBeTruthy();

    const newJobPayload = {
      title: 'Principal Kubernetes Platform Architect',
      department: 'Cloud Platform',
      description: 'Lead multi-region AKS and Kubernetes platform engineering across enterprise cloud environments.',
      responsibilities: [
        'Architect production AKS clusters',
        'Implement GitOps workflows with ArgoCD'
      ],
      required_skills: ['Kubernetes', 'AKS', 'Terraform', 'Go'],
      location: 'Hyderabad',
      salary_min: '18',
      salary_max: '25',
      salary_currency: 'INR',
      salary_period: 'LPA',
      experience: '8–10 Years',
      employment_type: 'Full Time',
      openings: 3,
      application_deadline: '2027-12-31',
      status: 'Published'
    };

    const createRes = await fetch('/api/jobs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify(newJobPayload)
    });

    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    testJobId = created.id;
    testJobSlug = created.job_id;
    expect(created.status).toBe('Published');
    expect(created.openings).toBe(3);

    // Public API retrieves the published job
    const publicRes = await fetch('/api/jobs');
    expect(publicRes.status).toBe(200);
    const publicJobs = await publicRes.json();
    expect(publicJobs.some((j) => j.job_id === testJobSlug)).toBe(true);

    // Public Careers page renders the published job
    renderCareers();
    await waitFor(() => {
      expect(screen.getByText('Principal Kubernetes Platform Architect')).toBeInTheDocument();
    });
    expect(screen.getByText(/₹18–25 LPA/)).toBeInTheDocument();
    expect(screen.getByText(/3 Openings/)).toBeInTheDocument();
  });

  it('TEST 2: Admin edits an existing published job and updates appear on User Panel', async () => {
    const updateRes = await fetch(`/api/jobs/${encodeURIComponent(testJobId)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        title: 'Principal Kubernetes & AI Platform Architect',
        salary_min: '20',
        salary_max: '28',
        openings: 4
      })
    });

    expect(updateRes.status).toBe(200);
    const updated = await updateRes.json();
    expect(updated.title).toBe('Principal Kubernetes & AI Platform Architect');

    renderJobDetails(testJobSlug);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Principal Kubernetes & AI Platform Architect' })).toBeInTheDocument();
    });
    expect(screen.getByText(/₹20–28 LPA/)).toBeInTheDocument();
    expect(screen.getByText(/4 Openings/)).toBeInTheDocument();
  });

  it('TEST 5: User searches by skill/title and filters experience accurately without false positives', async () => {
    // Regression check for experience range overlap bug ('10–15 Years' must NOT match '3–5 Years')
    expect(matchesExperienceFilter('10–15 Years', '3–5 Years')).toBe(false);
    expect(matchesExperienceFilter('10–15 Years', '10+ Years')).toBe(true);
    expect(matchesExperienceFilter('Freshers', 'Freshers')).toBe(true);

    renderCareers();
    await waitFor(() => {
      expect(screen.getByText('Principal Kubernetes & AI Platform Architect')).toBeInTheDocument();
    });

    const searchInput = screen.getByLabelText('Search open positions');
    fireEvent.change(searchInput, { target: { value: 'ArgoCD' } });
    // Title/skills match Terraform as well
    fireEvent.change(searchInput, { target: { value: 'Kubernetes' } });
    expect(screen.getByText('Principal Kubernetes & AI Platform Architect')).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: 'NonExistentSkillXYZ' } });
    expect(screen.getByText(/No open positions match your current search or filters/i)).toBeInTheDocument();
  });

  it('TEST 7: User applies for a published job and application is persisted in Admin Panel', async () => {
    const beforeAppsRes = await fetch('/api/applications', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const beforeApps = await beforeAppsRes.json();
    const initialCount = beforeApps.length;

    const applyRes = await fetch('/api/applications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Aarav Sharma',
        phone: '9876543210',
        email: 'aarav.sharma@example.com',
        role: 'Principal Kubernetes & AI Platform Architect',
        job_id: testJobSlug,
        experience: '9 Years',
        location: 'Hyderabad',
        currentctc: '18 LPA',
        expectedctc: '24 LPA',
        noticeperiod: '30 Days',
        resume_name: 'aarav_resume.pdf'
      })
    });

    expect(applyRes.status).toBe(201);
    const createdApp = await applyRes.json();
    expect(createdApp.application_number).toMatch(/^KSHH-\d{6}$/);

    const afterAppsRes = await fetch('/api/applications', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const afterApps = await afterAppsRes.json();
    expect(afterApps.length).toBe(initialCount + 1);
    expect(afterApps[0].name).toBe('Aarav Sharma');
    expect(afterApps[0].job_id).toBe(testJobSlug);
  });

  it('TEST 3 & TEST 8: Admin unpublishes a job -> disappears publicly, blocks direct URL & applications', async () => {
    const unpubRes = await fetch(`/api/jobs/${encodeURIComponent(testJobId)}/unpublish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    expect(unpubRes.status).toBe(200);
    const unpubData = await unpubRes.json();
    expect(unpubData.status).toBe('Draft');

    // Public list excludes unpublished job
    const publicRes = await fetch('/api/jobs');
    const publicJobs = await publicRes.json();
    expect(publicJobs.some((j) => j.job_id === testJobSlug)).toBe(false);

    // Direct job details API rejects unpublished job
    const directRes = await fetch(`/api/jobs/${encodeURIComponent(testJobSlug)}`);
    expect(directRes.status).toBe(404);

    // JobDetails page shows Position Unavailable with no Apply Now button
    renderJobDetails(testJobSlug);
    await waitFor(() => {
      expect(screen.getByText('Position Unavailable')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Apply Now/i })).not.toBeInTheDocument();

    // Direct application submission to unpublished job is rejected with 403
    const blockedApplyRes = await fetch('/api/applications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Blocked Applicant',
        phone: '9876543210',
        email: 'blocked@example.com',
        role: 'Principal Kubernetes & AI Platform Architect',
        job_id: testJobSlug,
        experience: '9 Years',
        location: 'Hyderabad',
        noticeperiod: '30 Days'
      })
    });
    expect(blockedApplyRes.status).toBe(403);
  });

  it('TEST 4: Admin deletes a job without deleting existing applications', async () => {
    const appsBeforeRes = await fetch('/api/applications', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const appsBefore = await appsBeforeRes.json();

    const delRes = await fetch(`/api/jobs/${encodeURIComponent(testJobId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    expect(delRes.status).toBe(200);

    const adminJobsRes = await fetch('/api/jobs?scope=admin', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const adminJobs = await adminJobsRes.json();
    expect(adminJobs.some((j) => j.id === testJobId)).toBe(false);

    // Existing applications remain preserved
    const appsAfterRes = await fetch('/api/applications', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const appsAfter = await appsAfterRes.json();
    expect(appsAfter.length).toBe(appsBefore.length);
  });

  it('TEST 6 & TEST 9: Pagination & mobile viewport render multiple published jobs cleanly', async () => {
    // Seeded DB has 8 Published jobs (> PAGE_SIZE=6), so pagination renders Page 1 & Page 2
    window.innerWidth = 375;
    window.dispatchEvent(new Event('resize'));

    renderCareers();
    await waitFor(() => {
      expect(screen.getByLabelText('Jobs pagination')).toBeInTheDocument();
    });

    const nextBtn = screen.getByRole('button', { name: /Next/i });
    expect(nextBtn).not.toBeDisabled();
    fireEvent.click(nextBtn);
    expect(screen.getByRole('button', { name: '2' })).toHaveClass('active');
  });
});
