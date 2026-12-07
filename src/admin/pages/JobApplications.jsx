import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAdmin } from '../context/AdminContext';
import {
  Search,
  Download,
  LayoutGrid,
  List,
  Eye,
  X,
  FileText,
  CheckCircle,
  XCircle,
  Trash2,
  RefreshCw,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import {
  APPLICATION_STATUSES,
  normalizeApplicationStatus,
  doesApplicationMatchJob
} from '../../utils/applicationUtils';
import '../styles/admin.css';

const PAGE_SIZE = 25;

const JobApplications = ({ title = 'All Job Applications', statusFilters = null }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    applications,
    jobs,
    updateApplicationStatus,
    deleteApplication,
    getAuthHeaders,
    refreshData,
    loading
  } = useAdmin();

  const initialJobParam = searchParams.get('job_id') || searchParams.get('job') || 'All Jobs';
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedJobFilter, setSelectedJobFilter] = useState(initialJobParam);
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('All Statuses');
  const [selectedDateFilter, setSelectedDateFilter] = useState('');
  const [sortOrder, setSortOrder] = useState('newest');
  const [currentPage, setCurrentPage] = useState(1);
  const [viewMode, setViewMode] = useState('table'); // 'table' or 'pipeline'
  const [selectedApp, setSelectedApp] = useState(null);
  const [actionFeedback, setActionFeedback] = useState(null);

  useEffect(() => {
    const paramJob = searchParams.get('job_id') || searchParams.get('job');
    if (paramJob) {
      setSelectedJobFilter(paramJob);
    }
  }, [searchParams]);

  // Unique job options built from both Jobs table and existing Applications
  const jobFilterOptions = useMemo(() => {
    const map = new Map();
    jobs.forEach((j) => {
      const key = String(j.job_id || j.id);
      if (j.title) map.set(key, { value: key, label: j.title });
    });
    applications.forEach((app) => {
      if (app.role) {
        const key = String(app.job_id || app.role);
        if (!map.has(key)) {
          map.set(key, { value: key, label: app.role });
        }
      }
    });
    return Array.from(map.values());
  }, [jobs, applications]);

  const filteredApps = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();

    const matched = applications.filter((app) => {
      const normalizedStatus = normalizeApplicationStatus(app.status || app.application_status);

      // Route-level status filter (if provided, e.g. /admin/shortlisted)
      if (Array.isArray(statusFilters) && statusFilters.length > 0) {
        const normalizedAllowed = statusFilters.map(normalizeApplicationStatus);
        if (!normalizedAllowed.includes(normalizedStatus)) return false;
      }

      // Interactive status filter dropdown
      if (selectedStatusFilter !== 'All Statuses' && normalizedStatus !== selectedStatusFilter) {
        return false;
      }

      // Job filter (by job_id or title)
      if (!doesApplicationMatchJob(app, selectedJobFilter, jobs)) {
        return false;
      }

      // Application Date filter (YYYY-MM-DD)
      if (selectedDateFilter) {
        const appDate = String(app.applied_at || app.created_at || app.dateApplied || '').slice(0, 10);
        if (appDate !== selectedDateFilter) return false;
      }

      // Search by name, email, phone, job title, or application ID
      if (q) {
        const matchSearch =
          (app.name || '').toLowerCase().includes(q) ||
          (app.email || '').toLowerCase().includes(q) ||
          (app.phone || '').toLowerCase().includes(q) ||
          (app.role || '').toLowerCase().includes(q) ||
          (app.application_number || '').toLowerCase().includes(q);
        if (!matchSearch) return false;
      }

      return true;
    });

    const sorted = [...matched];
    sorted.sort((a, b) => {
      const ta = new Date(a.applied_at || a.created_at || a.dateApplied || 0).getTime();
      const tb = new Date(b.applied_at || b.created_at || b.dateApplied || 0).getTime();
      return sortOrder === 'oldest' ? ta - tb : tb - ta;
    });

    return sorted;
  }, [
    applications,
    statusFilters,
    selectedStatusFilter,
    selectedJobFilter,
    selectedDateFilter,
    searchTerm,
    sortOrder,
    jobs
  ]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedJobFilter, selectedStatusFilter, selectedDateFilter, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(filteredApps.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedApps = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredApps.slice(start, start + PAGE_SIZE);
  }, [filteredApps, safePage]);

  const statusBreakdown = useMemo(() => {
    const counts = {
      Total: applications.length,
      New: 0,
      'Under Review': 0,
      Shortlisted: 0,
      'Interview Scheduled': 0,
      Selected: 0,
      Rejected: 0
    };
    applications.forEach((app) => {
      const s = normalizeApplicationStatus(app.status || app.application_status);
      if (counts[s] !== undefined) counts[s] += 1;
    });
    return counts;
  }, [applications]);

  const handleStatusChange = async (appId, newStatus) => {
    setActionFeedback(null);
    const res = await updateApplicationStatus(appId, newStatus);
    if (!res || !res.success) {
      setActionFeedback({ type: 'error', message: res?.error || 'Failed to update candidate status.' });
      return;
    }
    if (selectedApp && String(selectedApp.id) === String(appId)) {
      setSelectedApp((prev) => (prev ? { ...prev, status: newStatus, application_status: newStatus } : null));
    }
    setActionFeedback({ type: 'success', message: `Candidate status updated to "${newStatus}".` });
  };

  const handleDelete = async (app) => {
    if (!window.confirm(`Are you sure you want to permanently delete application ${app.application_number} for "${app.name}"?`)) {
      return;
    }
    setActionFeedback(null);
    const res = await deleteApplication(app.id);
    if (!res || !res.success) {
      setActionFeedback({ type: 'error', message: res?.error || 'Failed to delete application.' });
      return;
    }
    if (selectedApp && String(selectedApp.id) === String(app.id)) {
      setSelectedApp(null);
    }
    setActionFeedback({ type: 'info', message: `Application for "${app.name}" removed.` });
  };

  const handleExportAllCSV = () => {
    const headers = ['Application ID', 'Name', 'Email', 'Phone', 'Role', 'Experience', 'Location', 'Resume', 'Status', 'Applied Date'];
    const rows = filteredApps.map((app) => [
      app.application_number || 'Pending',
      app.name || '',
      app.email || '',
      app.phone || '',
      app.role || '',
      app.experience || '',
      app.location || '',
      app.resumeName || app.resume_name || '',
      app.status || 'New',
      app.dateApplied ? new Date(app.dateApplied).toISOString().slice(0, 10) : ''
    ]);
    const csvContent = [headers, ...rows]
      .map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${title.replace(/\s+/g, '_')}_Applications.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportCSV = () => {
    if (!selectedApp) return;
    const headers = ['Field', 'Value'];
    const rows = [
      ['Application ID', selectedApp.application_number || 'Pending'],
      ['Name', selectedApp.name || ''],
      ['Email', selectedApp.email || ''],
      ['Phone', selectedApp.phone || ''],
      ['Role', selectedApp.role || ''],
      ['Experience', selectedApp.experience || ''],
      ['Location', selectedApp.location || ''],
      ['Current CTC', selectedApp.currentCTC || ''],
      ['Expected CTC', selectedApp.expectedCTC || ''],
      ['Notice Period', selectedApp.noticePeriod || ''],
      ['Status', selectedApp.status || 'New'],
      ['Message', (selectedApp.message || '').replace(/\n/g, ' ')]
    ];

    const csvContent = [headers, ...rows]
      .map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(selectedApp.name || 'Candidate').replace(/\s+/g, '_')}_Application.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadResume = async (app) => {
    if (app.resume_url) {
      window.open(app.resume_url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (app.resume_data && app.resume_data.startsWith('data:')) {
      const link = document.createElement('a');
      link.href = app.resume_data;
      link.download = app.resume_name || app.resumeName || 'resume.pdf';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }
    try {
      const res = await fetch(`/api/applications/${encodeURIComponent(app.id)}/resume`, {
        headers: getAuthHeaders()
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = app.resume_name || app.resumeName || 'resume.pdf';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        return;
      }
    } catch {}
    alert(`Resume "${app.resumeName || app.resume_name || 'N/A'}" metadata recorded, but no binary file was attached.`);
  };

  const handleExportPDF = () => {
    window.print();
  };

  const clearFilters = () => {
    setSearchTerm('');
    setSelectedJobFilter('All Jobs');
    setSelectedStatusFilter('All Statuses');
    setSelectedDateFilter('');
    setSortOrder('newest');
    if (searchParams.has('job_id') || searchParams.has('job')) {
      setSearchParams({});
    }
  };

  return (
    <div className="job-applications">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }} className="no-print">
        <div>
          <h2 style={{ margin: 0, marginBottom: '6px' }}>{title} ({filteredApps.length})</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.875rem' }}>
            Manage and review all candidate applications across every job opening.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button className="btn-secondary" onClick={refreshData} disabled={loading} title="Refresh from database">
            <RefreshCw size={16} /> Refresh
          </button>
          <div style={{ display: 'flex', background: 'var(--bg-color)', borderRadius: '8px', border: '1px solid var(--border-color)', overflow: 'hidden' }}>
            <button
              className="icon-btn"
              style={{ borderRadius: 0, border: 'none', background: viewMode === 'table' ? 'var(--primary-purple)' : 'transparent', color: viewMode === 'table' ? 'white' : 'var(--text-muted)' }}
              onClick={() => setViewMode('table')}
              title="Table View"
            >
              <List size={18} />
            </button>
            <button
              className="icon-btn"
              style={{ borderRadius: 0, border: 'none', background: viewMode === 'pipeline' ? 'var(--primary-purple)' : 'transparent', color: viewMode === 'pipeline' ? 'white' : 'var(--text-muted)' }}
              onClick={() => setViewMode('pipeline')}
              title="Pipeline View"
            >
              <LayoutGrid size={18} />
            </button>
          </div>
          <button className="btn-secondary" onClick={handleExportAllCSV}>
            <Download size={16} /> Export All
          </button>
        </div>
      </div>

      {/* Live Status Summary Strip */}
      {!selectedApp && !statusFilters && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '12px', marginBottom: '20px' }} className="no-print">
          {[
            { label: 'Total', value: statusBreakdown.Total, filter: 'All Statuses' },
            { label: 'New', value: statusBreakdown.New, filter: 'New' },
            { label: 'Under Review', value: statusBreakdown['Under Review'], filter: 'Under Review' },
            { label: 'Shortlisted', value: statusBreakdown.Shortlisted, filter: 'Shortlisted' },
            { label: 'Interview Scheduled', value: statusBreakdown['Interview Scheduled'], filter: 'Interview Scheduled' },
            { label: 'Selected', value: statusBreakdown.Selected, filter: 'Selected' },
            { label: 'Rejected', value: statusBreakdown.Rejected, filter: 'Rejected' }
          ].map((stat) => (
            <button
              key={stat.label}
              type="button"
              onClick={() => setSelectedStatusFilter(stat.filter)}
              style={{
                textAlign: 'left',
                padding: '12px 14px',
                borderRadius: '10px',
                border: selectedStatusFilter === stat.filter ? '1.5px solid var(--primary-purple)' : '1px solid var(--border-color)',
                background: selectedStatusFilter === stat.filter ? '#f3f0ff' : 'var(--white)',
                cursor: 'pointer'
              }}
            >
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '4px' }}>{stat.label}</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)' }}>{stat.value}</div>
            </button>
          ))}
        </div>
      )}

      {actionFeedback && (
        <div
          className="no-print"
          style={{
            padding: '12px 16px',
            marginBottom: '18px',
            borderRadius: '8px',
            backgroundColor: actionFeedback.type === 'success' ? '#e8f5e9' : actionFeedback.type === 'error' ? '#fef2f2' : '#e0f2fe',
            color: actionFeedback.type === 'success' ? '#1b5e20' : actionFeedback.type === 'error' ? '#991b1b' : '#0369a1',
            border: `1px solid ${actionFeedback.type === 'success' ? '#a5d6a7' : actionFeedback.type === 'error' ? '#fecaca' : '#bae6fd'}`,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          <span>{actionFeedback.message}</span>
          <button onClick={() => setActionFeedback(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.1rem', color: 'inherit' }}>×</button>
        </div>
      )}

      {viewMode === 'table' && !selectedApp && (
        <div className="admin-card">
          <div className="admin-card-header" style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="search-box" style={{ flex: 1, minWidth: '220px', maxWidth: '340px', border: '1px solid var(--border-color)' }}>
              <Search size={18} color="var(--text-muted)" />
              <input
                type="text"
                placeholder="Search by name, email, phone, job, or ID..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                aria-label="Search applications"
              />
            </div>

            <select
              value={selectedJobFilter}
              onChange={(e) => setSelectedJobFilter(e.target.value)}
              aria-label="Filter by job title"
              style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--white)', fontSize: '0.875rem' }}
            >
              <option value="All Jobs">All Jobs</option>
              {jobFilterOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>

            {!statusFilters && (
              <select
                value={selectedStatusFilter}
                onChange={(e) => setSelectedStatusFilter(e.target.value)}
                aria-label="Filter by application status"
                style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--white)', fontSize: '0.875rem' }}
              >
                <option value="All Statuses">All Statuses</option>
                {APPLICATION_STATUSES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            )}

            <input
              type="date"
              value={selectedDateFilter}
              onChange={(e) => setSelectedDateFilter(e.target.value)}
              aria-label="Filter by application date"
              style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--white)', fontSize: '0.875rem' }}
            />

            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              aria-label="Sort applications"
              style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--white)', fontSize: '0.875rem' }}
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
            </select>

            {(searchTerm || selectedJobFilter !== 'All Jobs' || selectedStatusFilter !== 'All Statuses' || selectedDateFilter) && (
              <button className="btn-secondary" style={{ padding: '8px 12px' }} onClick={clearFilters}>
                Clear
              </button>
            )}
          </div>

          <div className="admin-table-wrapper">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Application ID</th>
                  <th>Applicant Name</th>
                  <th>Email Address</th>
                  <th>Phone Number</th>
                  <th>Applied Job Title</th>
                  <th>Experience</th>
                  <th>Resume</th>
                  <th>Application Date</th>
                  <th>Application Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedApps.map((app) => {
                  const currentStatus = normalizeApplicationStatus(app.status || app.application_status);
                  const resumeLabel = app.resumeName || app.resume_name || 'N/A';
                  return (
                    <tr key={app.id}>
                      <td style={{ fontWeight: 600, whiteSpace: 'nowrap', color: 'var(--primary-purple)' }}>
                        {app.application_number || `KSHH-${app.id}`}
                      </td>
                      <td>
                        <div className="candidate-name">{app.name}</div>
                        <div className="candidate-job">{app.location}</div>
                      </td>
                      <td>{app.email}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{app.phone}</td>
                      <td>{app.role}</td>
                      <td>{app.experience || 'N/A'}</td>
                      <td>
                        {resumeLabel !== 'N/A' ? (
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                            onClick={() => handleDownloadResume(app)}
                            title={`Download ${resumeLabel}`}
                          >
                            <Download size={13} /> {resumeLabel}
                          </button>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>None</span>
                        )}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {app.dateApplied ? new Date(app.dateApplied).toLocaleDateString() : 'N/A'}
                      </td>
                      <td>
                        <select
                          aria-label={`Status for ${app.name}`}
                          className={`status-badge status-${currentStatus.toLowerCase().replace(/\s+/g, '_')}`}
                          style={{ border: '1px solid var(--border-color)', cursor: 'pointer' }}
                          value={currentStatus}
                          onChange={(e) => handleStatusChange(app.id, e.target.value)}
                        >
                          {APPLICATION_STATUSES.map((st) => (
                            <option key={st} value={st} style={{ background: '#fff', color: '#222' }}>{st}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                          <button
                            className="icon-btn"
                            onClick={() => setSelectedApp(app)}
                            title="View Complete Details"
                          >
                            <Eye size={16} />
                          </button>
                          <button
                            className="btn-secondary"
                            style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                            onClick={() => handleStatusChange(app.id, 'Shortlisted')}
                          >
                            Shortlist
                          </button>
                          <button
                            className="btn-secondary"
                            style={{ padding: '4px 8px', fontSize: '0.75rem', color: 'var(--danger)' }}
                            onClick={() => handleStatusChange(app.id, 'Rejected')}
                          >
                            Reject
                          </button>
                          <button
                            className="icon-btn"
                            style={{ color: 'var(--danger)' }}
                            onClick={() => handleDelete(app)}
                            title="Delete Application"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {paginatedApps.length === 0 && (
                  <tr>
                    <td colSpan="10" style={{ textAlign: 'center', padding: '48px', color: 'var(--text-muted)' }}>
                      No applications found matching your criteria.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 24px', borderTop: '1px solid var(--border-color)' }}>
              <span style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>
                Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredApps.length)} of {filteredApps.length} applications
              </span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button className="btn-secondary" style={{ padding: '6px 12px' }} disabled={safePage === 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}>
                  <ChevronLeft size={15} /> Prev
                </button>
                <button className="btn-secondary" style={{ padding: '6px 12px' }} disabled={safePage === totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}>
                  Next <ChevronRight size={15} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {viewMode === 'pipeline' && !selectedApp && (
        <div style={{ display: 'flex', gap: '20px', overflowX: 'auto', paddingBottom: '24px' }}>
          {APPLICATION_STATUSES.map((stage) => {
            const stageApps = filteredApps.filter(
              (app) => normalizeApplicationStatus(app.status || app.application_status) === stage
            );
            return (
              <div key={stage} style={{ flex: '0 0 280px', backgroundColor: 'var(--bg-color)', borderRadius: '12px', padding: '16px', border: '1px solid var(--border-color)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                  <h3 style={{ margin: 0, fontSize: '0.95rem' }}>{stage}</h3>
                  <span style={{ backgroundColor: '#e0e0e0', color: '#555', padding: '2px 8px', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600 }}>
                    {stageApps.length}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {stageApps.map((app) => (
                    <div key={app.id} className="admin-card" style={{ padding: '14px', border: '1px solid var(--border-color)', marginBottom: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div style={{ fontWeight: 600, color: 'var(--text-main)', marginBottom: '4px' }}>{app.name}</div>
                        <button className="icon-btn" onClick={() => setSelectedApp(app)} style={{ padding: '2px' }}><Eye size={16} /></button>
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '10px' }}>
                        {app.role} • {app.application_number}
                      </div>

                      <select
                        style={{ fontSize: '0.75rem', padding: '6px 8px', borderRadius: '4px', border: '1px solid var(--border-color)', width: '100%' }}
                        value={stage}
                        onChange={(e) => handleStatusChange(app.id, e.target.value)}
                      >
                        {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>Move to {s}</option>)}
                      </select>
                    </div>
                  ))}
                  {stageApps.length === 0 && (
                    <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-muted)', fontSize: '0.875rem', border: '2px dashed var(--border-color)', borderRadius: '8px' }}>
                      No candidates
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedApp && (
        <div className="application-details">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '12px' }} className="no-print">
            <div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0 }}>{selectedApp.name}</h2>
                <span style={{ fontSize: '0.875rem', padding: '4px 8px', backgroundColor: 'var(--bg-color)', borderRadius: '4px', border: '1px solid var(--border-color)', fontWeight: 600, color: 'var(--primary-purple)' }}>
                  {selectedApp.application_number || 'Pending'}
                </span>
              </div>
              <div style={{ marginTop: '8px', color: 'var(--text-muted)', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                <span>{selectedApp.email}</span> •
                <span>{selectedApp.phone}</span> •
                <span>{selectedApp.location}</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button className="btn-secondary" onClick={handleExportCSV}><Download size={16} /> Export Excel</button>
              <button className="btn-secondary" onClick={handleExportPDF}><FileText size={16} /> Export PDF</button>
              <button className="btn-secondary" style={{ color: 'var(--danger)' }} onClick={() => handleDelete(selectedApp)}><Trash2 size={16} /> Delete</button>
              <button className="btn-secondary" onClick={() => setSelectedApp(null)}><X size={16} /> Close</button>
            </div>
          </div>

          <div className="admin-card print-area" style={{ padding: '32px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '24px', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
              <div>
                <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>Applied Role</p>
                <h3 style={{ margin: '4px 0 0 0', fontSize: '1.25rem' }}>{selectedApp.role}</h3>
              </div>
              <div style={{ textAlign: 'right' }}>
                <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>Current Status</p>
                <select
                  className="no-print"
                  style={{ marginTop: '4px', fontSize: '1rem', padding: '6px 12px', borderRadius: '4px', border: '1px solid var(--border-color)', fontWeight: 600 }}
                  value={normalizeApplicationStatus(selectedApp.status || selectedApp.application_status)}
                  onChange={(e) => handleStatusChange(selectedApp.id, e.target.value)}
                >
                  {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <h3 className="only-print" style={{ margin: '4px 0 0 0', fontSize: '1.25rem', display: 'none' }}>{selectedApp.status || 'New'}</h3>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '32px', marginBottom: '32px' }}>
              <div>
                <h4 style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '8px', marginBottom: '16px' }}>Professional Details</h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  <div>
                    <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>Experience</p>
                    <p style={{ margin: '4px 0 0 0', fontWeight: 500 }}>{selectedApp.experience || 'N/A'}</p>
                  </div>
                  <div>
                    <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>Notice Period</p>
                    <p style={{ margin: '4px 0 0 0', fontWeight: 500 }}>{selectedApp.noticePeriod || 'N/A'}</p>
                  </div>
                  <div>
                    <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>Current CTC</p>
                    <p style={{ margin: '4px 0 0 0', fontWeight: 500 }}>{selectedApp.currentCTC || 'N/A'}</p>
                  </div>
                  <div>
                    <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>Expected CTC</p>
                    <p style={{ margin: '4px 0 0 0', fontWeight: 500 }}>{selectedApp.expectedCTC || 'N/A'}</p>
                  </div>
                </div>
              </div>

              <div>
                <h4 style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '8px', marginBottom: '16px' }}>Message / Cover Letter</h4>
                <div style={{ backgroundColor: 'var(--bg-color)', padding: '16px', borderRadius: '8px', minHeight: '100px' }}>
                  {selectedApp.message ? (
                    <p style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: '0.875rem', lineHeight: 1.6 }}>{selectedApp.message}</p>
                  ) : (
                    <p style={{ margin: 0, color: 'var(--text-muted)', fontStyle: 'italic' }}>No message provided.</p>
                  )}
                </div>
              </div>
            </div>

            <div>
              <h4 style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '8px', marginBottom: '16px' }}>Resume Attached</h4>
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px', backgroundColor: 'var(--bg-color)', padding: '16px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                <FileText size={32} color="var(--primary-purple)" />
                <div style={{ flex: 1 }}>
                  <p style={{ margin: 0, fontWeight: 600 }}>
                    {selectedApp.resume?.name || selectedApp.resumeName || selectedApp.resume_name || 'Resume.pdf'}
                  </p>
                  <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}>Uploaded with application</p>
                </div>
                <div className="no-print">
                  <button className="btn-secondary" onClick={() => handleDownloadResume(selectedApp)}>
                    <Download size={16} /> Download
                  </button>
                </div>
              </div>
            </div>

            <div className="no-print" style={{ marginTop: '40px', display: 'flex', gap: '12px', borderTop: '1px solid var(--border-color)', paddingTop: '24px', flexWrap: 'wrap' }}>
              <button className="btn-primary" onClick={() => handleStatusChange(selectedApp.id, 'Shortlisted')}><CheckCircle size={16} /> Shortlist Candidate</button>
              <button className="btn-secondary" onClick={() => handleStatusChange(selectedApp.id, 'Interview Scheduled')}>Schedule Interview</button>
              <button className="btn-secondary" style={{ color: 'var(--success)' }} onClick={() => handleStatusChange(selectedApp.id, 'Selected')}>Select Candidate</button>
              <button className="btn-secondary" style={{ color: 'var(--danger)' }} onClick={() => handleStatusChange(selectedApp.id, 'Rejected')}><XCircle size={16} /> Reject</button>
            </div>
          </div>

          <style>{`
            @media print {
              body * { visibility: hidden; }
              .print-area, .print-area * { visibility: visible; }
              .print-area { position: absolute; left: 0; top: 0; width: 100%; }
              .no-print { display: none !important; }
              .only-print { display: block !important; }
            }
          `}</style>
        </div>
      )}
    </div>
  );
};

export default JobApplications;
