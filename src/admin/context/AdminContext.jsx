import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { supabase, hasCustomSupabase } from '../../lib/supabase';
import { notifyJobsUpdated, subscribeToJobsUpdates, subscribeToApplicationsUpdates } from '../../services/jobsSync';
import { normalizeJobRecord, mergeJobUpdate, normalizeJobStatus } from '../../utils/jobUtils';
import { normalizeApplicationRecord, normalizeApplicationStatus } from '../../utils/applicationUtils';

const AdminContext = createContext();

export const useAdmin = () => useContext(AdminContext);

const AUTH_FLAG_KEY = 'hireheaven_admin_auth';
const AUTH_TOKEN_KEY = 'hireheaven_admin_token';
const AUTH_USER_KEY = 'hireheaven_admin_user';

export const AdminProvider = ({ children }) => {
  const [token, setToken] = useState(() => {
    try {
      return localStorage.getItem(AUTH_TOKEN_KEY) || '';
    } catch {
      return '';
    }
  });
  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    try {
      return (
        localStorage.getItem(AUTH_FLAG_KEY) === 'true' &&
        Boolean(localStorage.getItem(AUTH_TOKEN_KEY))
      );
    } catch {
      return false;
    }
  });
  const [adminUser, setAdminUser] = useState(() => {
    try {
      const raw = localStorage.getItem(AUTH_USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const [applications, setApplications] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [recruiters, setRecruiters] = useState([]);
  const [interviews, setInterviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [storageHealth, setStorageHealth] = useState(null);

  const getAuthHeaders = useCallback(
    (extra = {}) => {
      const currentToken = token || (typeof localStorage !== 'undefined' ? localStorage.getItem(AUTH_TOKEN_KEY) : '');
      return {
        ...extra,
        ...(currentToken ? { Authorization: `Bearer ${currentToken}` } : {})
      };
    },
    [token]
  );

  const logout = useCallback(() => {
    try {
      localStorage.removeItem(AUTH_FLAG_KEY);
      localStorage.removeItem(AUTH_TOKEN_KEY);
      localStorage.removeItem(AUTH_USER_KEY);
    } catch {}
    setToken('');
    setAdminUser(null);
    setIsAuthenticated(false);
  }, []);

  const login = async (email, password) => {
    // Support legacy parameterless call only if token already exists; otherwise authenticate via backend
    if (!email && !password) {
      return { success: false, error: 'Email and password are required.' };
    }

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        return { success: false, error: data.error || 'Invalid email or password.' };
      }

      try {
        localStorage.setItem(AUTH_FLAG_KEY, 'true');
        localStorage.setItem(AUTH_TOKEN_KEY, data.token);
        if (data.user) {
          localStorage.setItem(AUTH_USER_KEY, JSON.stringify(data.user));
        }
      } catch {}

      setToken(data.token);
      setAdminUser(data.user || { email });
      setIsAuthenticated(true);
      return { success: true, user: data.user };
    } catch (err) {
      return { success: false, error: err?.message || 'Unable to reach authentication server.' };
    }
  };

  const fetchData = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      setLoading(true);
      let loadedJobs = [];
      let loadedApps = [];
      let jobsApiSucceeded = false;

      // 1. Fetch ALL jobs (Published, Draft, Closed, Archived) from unified /api/jobs?scope=admin
      const jobsRes = await fetch(`/api/jobs?scope=admin&t=${Date.now()}`, {
        cache: 'no-store',
        headers: getAuthHeaders({ 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' })
      });

      if (jobsRes.status === 401) {
        logout();
        return;
      }

      if (!jobsRes.ok) {
        throw new Error(`Failed to fetch jobs (status ${jobsRes.status})`);
      }

      const apiJobs = await jobsRes.json();
      if (Array.isArray(apiJobs)) {
        loadedJobs = apiJobs.map(normalizeJobRecord);
        jobsApiSucceeded = true;
      }

      // 2. Fetch Applications from /api/applications
      const appsRes = await fetch(`/api/applications?t=${Date.now()}`, {
        cache: 'no-store',
        headers: getAuthHeaders({ 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' })
      });

      if (appsRes.status === 401) {
        logout();
        return;
      }

      if (appsRes.ok) {
        const apiApps = await appsRes.json();
        if (Array.isArray(apiApps)) {
          loadedApps = apiApps;
        }
      }

      if (loadedApps.length === 0 && hasCustomSupabase()) {
        try {
          const { data: appsData, error: appsError } = await supabase
            .from('applications')
            .select('*');
          if (!appsError && appsData) {
            loadedApps = appsData;
          }
        } catch (e) {
          console.warn('Applications remote fetch error:', e);
        }
      }

      const formattedApps = loadedApps.map((app, idx) => normalizeApplicationRecord(app, idx));

      // 3. Fetch recruiters, interviews, and storage health
      try {
        const [recsRes, intRes, healthRes] = await Promise.all([
          fetch(`/api/recruiters?t=${Date.now()}`, { headers: getAuthHeaders() }).catch(() => null),
          fetch(`/api/interviews?t=${Date.now()}`, { headers: getAuthHeaders() }).catch(() => null),
          fetch(`/api/health?t=${Date.now()}`).catch(() => null)
        ]);
        if (recsRes && recsRes.ok) {
          const recs = await recsRes.json();
          if (Array.isArray(recs)) setRecruiters(recs);
        }
        if (intRes && intRes.ok) {
          const ints = await intRes.json();
          if (Array.isArray(ints)) setInterviews(ints);
        }
        if (healthRes && healthRes.ok) {
          const health = await healthRes.json();
          setStorageHealth(health);
        }
      } catch (e) {}

      if (jobsApiSucceeded) {
        setJobs(loadedJobs);
      }
      setApplications(formattedApps);
      setError(null);
    } catch (err) {
      console.error('Failed to fetch admin data', err);
      setError(err?.message || 'Failed to load dashboard data from database.');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, getAuthHeaders, logout]);

  useEffect(() => {
    if (isAuthenticated) {
      fetchData();
    } else {
      setLoading(false);
    }
  }, [isAuthenticated, fetchData]);

  // Subscribe to real-time sync across tabs and windows
  useEffect(() => {
    if (!isAuthenticated) return;
    const unsubscribeJobs = subscribeToJobsUpdates(() => {
      fetchData();
    });
    const unsubscribeApps = subscribeToApplicationsUpdates(() => {
      fetchData();
    });
    return () => {
      unsubscribeJobs();
      unsubscribeApps();
    };
  }, [isAuthenticated, fetchData]);

  const applicationStats = {
    total: applications.length,
    new: applications.filter((a) => !a.status || a.status === 'New').length,
    underReview: applications.filter((a) => a.status === 'Under Review' || a.status === 'Pipeline').length,
    shortlisted: applications.filter((a) => a.status === 'Shortlisted').length,
    interviewScheduled: applications.filter((a) => a.status === 'Interview Scheduled' || a.status === 'Interview').length,
    selected: applications.filter((a) => a.status === 'Selected' || a.status === 'Hired').length,
    rejected: applications.filter((a) => a.status === 'Rejected').length
  };

  const kpis = [
    { label: 'Total Applications', value: applicationStats.total.toString(), trend: '+5%', trendType: 'positive', icon: 'Users' },
    { label: 'New Applications', value: applicationStats.new.toString(), trend: '+2%', trendType: 'positive', icon: 'FileText' },
    { label: 'Shortlisted', value: applicationStats.shortlisted.toString(), trend: '-1%', trendType: 'neutral', icon: 'UserCheck' },
    { label: 'Active Jobs', value: jobs.filter((j) => j.status === 'Published' && !j.archived_at).length.toString(), trend: '+1', trendType: 'positive', icon: 'Calendar' }
  ];

  const updateApplicationStatus = async (id, newStatus) => {
    const normalizedStatus = normalizeApplicationStatus(newStatus);
    try {
      const res = await fetch(`/api/applications/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status: normalizedStatus })
      });

      if (res.status === 401) {
        logout();
        return { success: false, error: 'Session expired. Please sign in again.' };
      }
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        return { success: false, error: errJson.error || 'Failed to update status.' };
      }

      const updatedFromServer = await res.json().catch(() => ({}));
      const finalStatus = updatedFromServer?.status
        ? normalizeApplicationStatus(updatedFromServer.status)
        : normalizedStatus;

      setApplications((prev) =>
        prev.map((app) =>
          String(app.id) === String(id)
            ? { ...app, status: finalStatus, application_status: finalStatus }
            : app
        )
      );

      if (hasCustomSupabase()) {
        try {
          await supabase.from('applications').update({ status: finalStatus }).eq('id', id);
        } catch (err) {
          console.warn('Failed to update status in Supabase:', err);
        }
      }

      return { success: true };
    } catch (err) {
      return { success: false, error: err?.message || 'Network error updating status.' };
    }
  };

  const deleteApplication = async (id) => {
    try {
      const res = await fetch(`/api/applications/${encodeURIComponent(String(id))}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });

      if (res.status === 401) {
        logout();
        return { success: false, error: 'Session expired. Please sign in again.' };
      }
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        return { success: false, error: errJson.error || 'Failed to delete application.' };
      }

      setApplications((prev) => prev.filter((app) => String(app.id) !== String(id)));
      return { success: true };
    } catch (err) {
      return { success: false, error: err?.message || 'Network error deleting application.' };
    }
  };

  const addJob = async (job) => {
    const requestedStatus = normalizeJobStatus(job.status, 'Draft');
    const payload = normalizeJobRecord(
      {
        ...job,
        status: requestedStatus,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      },
      0,
      { defaultStatus: requestedStatus }
    );

    try {
      const res = await fetch('/api/jobs', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json', 'Cache-Control': 'no-cache, no-store' }),
        body: JSON.stringify(payload)
      });

      if (res.status === 401) {
        logout();
        return { success: false, error: 'Session expired. Please sign in again.' };
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, error: data.error || `Failed to save job (status ${res.status})` };
      }

      const savedJob = normalizeJobRecord(data, 0, { defaultStatus: requestedStatus });

      setJobs((prev) => [
        savedJob,
        ...prev.filter((j) => String(j.id) !== String(savedJob.id) && String(j.job_id) !== String(savedJob.job_id))
      ]);

      notifyJobsUpdated({ action: 'create', id: savedJob.id, status: savedJob.status });
      return { success: true, data: savedJob };
    } catch (err) {
      return { success: false, error: err?.message || 'Network error creating job.' };
    }
  };

  const updateJob = async (id, updatedJob) => {
    const existing = jobs.find((j) => String(j.id) === String(id) || String(j.job_id) === String(id));
    const jobPayload = existing
      ? mergeJobUpdate(existing, updatedJob)
      : { ...updatedJob, id, updated_at: new Date().toISOString() };

    try {
      const targetId = encodeURIComponent(String(id));
      const res = await fetch(`/api/jobs/${targetId}`, {
        method: 'PATCH',
        headers: getAuthHeaders({ 'Content-Type': 'application/json', 'Cache-Control': 'no-cache, no-store' }),
        body: JSON.stringify(jobPayload)
      });

      if (res.status === 401) {
        logout();
        return { success: false, error: 'Session expired. Please sign in again.' };
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, error: data.error || `Failed to update job (status ${res.status})` };
      }

      const savedJob = normalizeJobRecord(data, 0, { defaultStatus: data.status || existing?.status || 'Draft' });

      setJobs((prev) =>
        prev.map((job) =>
          String(job.id) === String(id) || String(job.job_id) === String(id) ? savedJob : job
        )
      );

      notifyJobsUpdated({ action: 'update', id: savedJob.id, status: savedJob.status });
      return { success: true, data: savedJob };
    } catch (err) {
      return { success: false, error: err?.message || 'Network error updating job.' };
    }
  };

  const setJobStatus = async (job, nextStatus) => {
    const targetStatus = normalizeJobStatus(nextStatus, null);
    if (!targetStatus) {
      return { success: false, error: 'Invalid target status.' };
    }

    try {
      const targetId = encodeURIComponent(String(job.id));
      const res = await fetch(`/api/jobs/${targetId}/status`, {
        method: 'PATCH',
        headers: getAuthHeaders({ 'Content-Type': 'application/json', 'Cache-Control': 'no-cache, no-store' }),
        body: JSON.stringify({ status: targetStatus })
      });

      if (res.status === 401) {
        logout();
        return { success: false, error: 'Session expired. Please sign in again.' };
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, error: data.error || `Failed to update job status (status ${res.status})` };
      }

      const savedJob = normalizeJobRecord(data, 0, { defaultStatus: targetStatus });
      if (savedJob.status !== targetStatus) {
        return { success: false, error: `Status verification failed: expected ${targetStatus}, got ${savedJob.status}` };
      }

      setJobs((prev) =>
        prev.map((item) =>
          String(item.id) === String(job.id) || String(item.job_id) === String(job.job_id) ? savedJob : item
        )
      );

      notifyJobsUpdated({ action: 'status', id: savedJob.id, status: savedJob.status });
      return { success: true, data: savedJob };
    } catch (err) {
      return { success: false, error: err?.message || 'Network error changing job status.' };
    }
  };

  const deleteJob = async (id) => {
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(String(id))}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });

      if (res.status === 401) {
        logout();
        return { success: false, error: 'Session expired. Please sign in again.' };
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, error: data.error || `Failed to delete job (status ${res.status})` };
      }

      setJobs((prev) =>
        prev.filter((job) => String(job.id) !== String(id) && String(job.job_id) !== String(id))
      );

      notifyJobsUpdated({ action: 'delete', id });
      return { success: true };
    } catch (err) {
      return { success: false, error: err?.message || 'Network error deleting job.' };
    }
  };

  return (
    <AdminContext.Provider
      value={{
        isAuthenticated,
        adminUser,
        token,
        login,
        logout,
        applications,
        jobs,
        recruiters,
        interviews,
        kpis,
        applicationStats,
        loading,
        error,
        storageHealth,
        updateApplicationStatus,
        deleteApplication,
        addJob,
        updateJob,
        setJobStatus,
        deleteJob,
        getAuthHeaders,
        refreshData: fetchData
      }}
    >
      {children}
    </AdminContext.Provider>
  );
};
