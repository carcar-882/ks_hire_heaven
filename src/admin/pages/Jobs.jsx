import React, { useState } from 'react';
import { useAdmin } from '../context/AdminContext';
import {
  Search,
  Download,
  Plus,
  Briefcase,
  CheckCircle,
  FileEdit,
  Archive,
  Eye,
  Trash2,
  Edit2,
  X,
  PlusCircle,
  Globe,
  EyeOff,
  Lock,
  ExternalLink,
  RefreshCw,
  AlertTriangle
} from 'lucide-react';
import { formatJobSalary, validateJobPayload, normalizeJobStatus } from '../../utils/jobUtils';
import '../styles/admin.css';

const DEFAULT_JOB = {
  title: '',
  description: '',
  responsibilities: [''],
  required_skills: [''],
  location: 'Hyderabad',
  salary_min: '',
  salary_max: '',
  salary_currency: 'INR',
  salary_period: 'LPA',
  experience: '',
  employment_type: 'Full Time',
  openings: 1,
  application_deadline: '',
  department: 'Engineering',
  status: 'Draft'
};

const Jobs = () => {
  const { jobs, addJob, updateJob, setJobStatus, deleteJob, loading, refreshData, storageHealth } = useAdmin();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [feedback, setFeedback] = useState(null);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Modals state: 'list', 'create', 'edit', 'view'
  const [viewState, setViewState] = useState('list');
  const [currentJob, setCurrentJob] = useState(DEFAULT_JOB);
  const [showArchived, setShowArchived] = useState(false);

  const handleArrayChange = (field, index, value) => {
    const newArray = Array.isArray(currentJob[field]) ? [...currentJob[field]] : [];
    newArray[index] = value;
    setCurrentJob({ ...currentJob, [field]: newArray });
  };

  const addArrayItem = (field) => {
    const currentArray = Array.isArray(currentJob[field]) ? currentJob[field] : [];
    setCurrentJob({ ...currentJob, [field]: [...currentArray, ''] });
  };

  const removeArrayItem = (field, index) => {
    const currentArray = Array.isArray(currentJob[field]) ? currentJob[field] : [];
    const newArray = currentArray.filter((_, i) => i !== index);
    setCurrentJob({ ...currentJob, [field]: newArray.length > 0 ? newArray : [''] });
  };

  const moveArrayItem = (field, index, dir) => {
    const currentArray = Array.isArray(currentJob[field]) ? currentJob[field] : [];
    if ((dir === -1 && index === 0) || (dir === 1 && index === currentArray.length - 1)) return;
    const newArray = [...currentArray];
    const temp = newArray[index];
    newArray[index] = newArray[index + dir];
    newArray[index + dir] = temp;
    setCurrentJob({ ...currentJob, [field]: newArray });
  };

  const handleInputChange = (e) => {
    setFormError('');
    setCurrentJob({ ...currentJob, [e.target.name]: e.target.value });
  };

  const openEditForm = (job) => {
    setFormError('');
    setCurrentJob({
      ...DEFAULT_JOB,
      ...job,
      description: job.description || job.shortDescription || '',
      responsibilities:
        Array.isArray(job.responsibilities) && job.responsibilities.length > 0
          ? job.responsibilities
          : [''],
      required_skills:
        Array.isArray(job.required_skills) && job.required_skills.length > 0
          ? job.required_skills
          : Array.isArray(job.requiredSkills) && job.requiredSkills.length > 0
            ? job.requiredSkills
            : [''],
      openings: job.openings || 1,
      application_deadline: job.application_deadline || '',
      experience: job.experience || '',
      department: job.department || job.category || 'Engineering',
      status: normalizeJobStatus(job.status, 'Draft')
    });
    setViewState('edit');
  };

  const handleSaveJob = async (targetStatus) => {
    setFormError('');
    setFeedback(null);

    const cleanResponsibilities = Array.isArray(currentJob.responsibilities)
      ? currentJob.responsibilities.map((r) => (typeof r === 'string' ? r.trim() : '')).filter(Boolean)
      : [];
    const cleanSkills = Array.isArray(currentJob.required_skills)
      ? currentJob.required_skills.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)
      : [];

    const jobData = {
      ...currentJob,
      responsibilities: cleanResponsibilities,
      required_skills: cleanSkills,
      requiredSkills: cleanSkills,
      openings: Number.parseInt(currentJob.openings, 10) || 1,
      status: targetStatus || currentJob.status || 'Draft',
      updated_at: new Date().toISOString()
    };

    const validation = validateJobPayload(jobData);
    if (!validation.valid) {
      setFormError(Object.values(validation.errors)[0]);
      return;
    }

    setSubmitting(true);
    try {
      let result;
      if (viewState === 'create') {
        jobData.created_at = new Date().toISOString();
        result = await addJob(jobData);
      } else {
        result = await updateJob(currentJob.id, jobData);
      }

      if (!result || !result.success) {
        setFormError(result?.error || 'Failed to save job to the database. Please try again.');
        return;
      }

      const actionLabel =
        jobData.status === 'Published'
          ? 'published and synchronized globally to the Careers page'
          : jobData.status === 'Closed'
            ? 'marked as Closed and removed from active applications'
            : 'saved as Draft (hidden from public Careers page)';

      setFeedback({
        type: 'success',
        message: `Job "${jobData.title}" ${actionLabel}.`
      });
      setViewState('list');
      setCurrentJob(DEFAULT_JOB);
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickStatusChange = async (job, nextStatus) => {
    setFeedback(null);
    const result = await setJobStatus(job, nextStatus);
    if (!result || !result.success) {
      setFeedback({
        type: 'error',
        message: result?.error || `Failed to update status for "${job.title}".`
      });
      return;
    }

    const msgMap = {
      Published: `"${job.title}" is now Published and visible globally on the Careers page.`,
      Draft: `"${job.title}" has been Unpublished (moved to Draft) and hidden from public listings.`,
      Closed: `"${job.title}" has been Closed and is no longer accepting applications.`
    };
    setFeedback({ type: 'success', message: msgMap[nextStatus] || `Updated "${job.title}" status.` });
  };

  const handleDeleteJob = async (job) => {
    if (
      window.confirm(
        `Are you sure you want to permanently delete "${job.title}"? Existing candidate applications will be preserved.`
      )
    ) {
      const result = await deleteJob(job.id);
      if (!result || !result.success) {
        setFeedback({
          type: 'error',
          message: result?.error || 'Failed to delete job from database.'
        });
        return;
      }
      setFeedback({
        type: 'info',
        message: `Job "${job.title}" permanently removed from database and public website.`
      });
    }
  };

  const handleArchiveJob = async (job) => {
    const result = await updateJob(job.id, {
      ...job,
      archived_at: new Date().toISOString(),
      status: 'Archived'
    });
    if (!result || !result.success) {
      setFeedback({ type: 'error', message: result?.error || 'Failed to archive job.' });
      return;
    }
    setFeedback({
      type: 'info',
      message: `"${job.title}" archived. It will no longer appear on the public Careers page.`
    });
  };

  const handleUnarchiveJob = async (job) => {
    const { archived_at, ...restJob } = job;
    const result = await updateJob(job.id, { ...restJob, archived_at: null, status: 'Draft' });
    if (!result || !result.success) {
      setFeedback({ type: 'error', message: result?.error || 'Failed to restore job.' });
      return;
    }
    setFeedback({ type: 'info', message: `"${job.title}" restored to Drafts.` });
  };

  const handleExportJobsCSV = () => {
    const headers = [
      'Job ID',
      'Title',
      'Category',
      'Location',
      'Experience',
      'Type',
      'Package',
      'Openings',
      'Deadline',
      'Status'
    ];
    const rows = filteredJobs.map((j) => [
      j.job_id || j.id,
      j.title,
      j.department,
      j.location,
      j.experience,
      j.employment_type,
      formatJobSalary(j),
      j.openings || 1,
      j.application_deadline || 'Open',
      j.status
    ]);
    const csvContent =
      [headers, ...rows]
        .map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
        .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `KS_Hire_Heaven_Jobs_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Stats
  const activeJobs = jobs.filter((j) => !j.archived_at && j.status !== 'Archived');
  const archivedJobs = jobs.filter((j) => j.archived_at || j.status === 'Archived');
  const displayedJobsList = showArchived ? archivedJobs : activeJobs;

  const totalJobs = activeJobs.length;
  const published = activeJobs.filter((j) => j.status === 'Published').length;
  const drafts = activeJobs.filter((j) => j.status === 'Draft').length;
  const closed = activeJobs.filter((j) => j.status === 'Closed').length;

  const filteredJobs = displayedJobsList.filter((job) => {
    const matchesStatus = showArchived || statusFilter === 'All' || job.status === statusFilter;
    const q = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !q ||
      job.title?.toLowerCase().includes(q) ||
      String(job.job_id || '').toLowerCase().includes(q) ||
      job.department?.toLowerCase().includes(q) ||
      job.location?.toLowerCase().includes(q) ||
      (Array.isArray(job.required_skills) ? job.required_skills : []).some((s) =>
        s.toLowerCase().includes(q)
      );
    return matchesStatus && matchesSearch;
  });

  if (viewState === 'create' || viewState === 'edit') {
    return (
      <div className="jobs-module">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '12px' }}>
          <h2 style={{ margin: 0 }}>{viewState === 'create' ? 'Create New Job' : `Edit ${currentJob.title}`}</h2>
          <button className="btn-secondary" onClick={() => setViewState('list')} disabled={submitting}>
            <X size={16} /> Close
          </button>
        </div>

        <div className="admin-card" style={{ padding: '32px', maxWidth: '860px' }}>
          {formError && (
            <div style={{ padding: '12px 16px', marginBottom: '24px', borderRadius: '8px', backgroundColor: '#fef2f2', color: '#991b1b', border: '1px solid #fecaca', fontWeight: 500 }}>
              {formError}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginBottom: '24px' }}>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600 }}>1. Job Title *</label>
              <input type="text" name="title" value={currentJob.title} onChange={handleInputChange} placeholder="e.g. Azure Cloud Architect" style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)', boxSizing: 'border-box' }} required />
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600 }}>2. Job Category / Department *</label>
              <input type="text" name="department" value={currentJob.department} onChange={handleInputChange} placeholder="e.g. Azure Cloud / Engineering" style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)', boxSizing: 'border-box' }} required />
            </div>
          </div>

          <div style={{ marginBottom: '24px' }}>
            <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600 }}>3. Job Description *</label>
            <textarea
              name="description"
              rows={4}
              value={currentJob.description}
              onChange={handleInputChange}
              placeholder="Provide a clear summary of the role, team, and impact..."
              style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)', boxSizing: 'border-box', resize: 'vertical', fontFamily: 'inherit' }}
              required
            />
          </div>

          <div style={{ marginBottom: '24px' }}>
            <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600 }}>4. Responsibilities *</label>
            {(Array.isArray(currentJob.responsibilities) ? currentJob.responsibilities : []).map((resp, idx) => (
              <div key={idx} style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                <input type="text" value={resp} onChange={(e) => handleArrayChange('responsibilities', idx, e.target.value)} placeholder="e.g. Design enterprise-grade Azure cloud architecture." style={{ flex: 1, padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }} />
                <button type="button" onClick={() => moveArrayItem('responsibilities', idx, -1)} className="btn-secondary" style={{ padding: '0 12px' }} title="Move up">↑</button>
                <button type="button" onClick={() => moveArrayItem('responsibilities', idx, 1)} className="btn-secondary" style={{ padding: '0 12px' }} title="Move down">↓</button>
                <button type="button" onClick={() => removeArrayItem('responsibilities', idx)} className="btn-secondary" style={{ padding: '0 12px', color: 'var(--danger)' }} title="Remove"><Trash2 size={16} /></button>
              </div>
            ))}
            <button type="button" className="btn-outline" onClick={() => addArrayItem('responsibilities')} style={{ marginTop: '8px', display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer' }}>
              <PlusCircle size={16} /> Add Responsibility
            </button>
          </div>

          <div style={{ marginBottom: '24px' }}>
            <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600 }}>5. Required Skills *</label>
            {(Array.isArray(currentJob.required_skills) ? currentJob.required_skills : []).map((skill, idx) => (
              <div key={idx} style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                <input type="text" value={skill} onChange={(e) => handleArrayChange('required_skills', idx, e.target.value)} placeholder="e.g. Azure Architecture" style={{ flex: 1, padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }} />
                <button type="button" onClick={() => removeArrayItem('required_skills', idx)} className="btn-secondary" style={{ padding: '0 12px', color: 'var(--danger)' }} title="Remove"><Trash2 size={16} /></button>
              </div>
            ))}
            <button type="button" className="btn-outline" onClick={() => addArrayItem('required_skills')} style={{ marginTop: '8px', display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer' }}>
              <PlusCircle size={16} /> Add Skill
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '24px' }}>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600 }}>6. Job Location *</label>
              <input type="text" name="location" value={currentJob.location} onChange={handleInputChange} placeholder="e.g. Hyderabad" style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)', boxSizing: 'border-box' }} required />
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600 }}>7. Experience Required *</label>
              <input type="text" name="experience" value={currentJob.experience} onChange={handleInputChange} placeholder="e.g. Freshers or 3–5 Years" style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)', boxSizing: 'border-box' }} required />
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600 }}>8. Employment Type *</label>
              <select name="employment_type" value={currentJob.employment_type} onChange={handleInputChange} style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)', boxSizing: 'border-box' }}>
                <option value="Full Time">Full Time</option>
                <option value="Part Time">Part Time</option>
                <option value="Contract">Contract</option>
                <option value="Internship">Internship</option>
              </select>
            </div>
          </div>

          <div style={{ marginBottom: '24px' }}>
            <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600 }}>9. Salary / Package *</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '12px' }}>
              <input type="number" step="0.1" min="0" name="salary_min" value={currentJob.salary_min} onChange={handleInputChange} placeholder="Min (e.g. 10)" style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }} required />
              <input type="number" step="0.1" min="0" name="salary_max" value={currentJob.salary_max} onChange={handleInputChange} placeholder="Max (e.g. 15)" style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }} required />
              <select name="salary_currency" value={currentJob.salary_currency} onChange={handleInputChange} style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
              </select>
              <select name="salary_period" value={currentJob.salary_period} onChange={handleInputChange} style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                <option value="LPA">LPA</option>
                <option value="Per Month">Per Month</option>
                <option value="Per Annum">Per Annum</option>
              </select>
            </div>
            <div style={{ marginTop: '8px', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
              Preview: {formatJobSalary(currentJob)}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '24px' }}>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600 }}>10. Number of Openings *</label>
              <input type="number" min="1" name="openings" value={currentJob.openings} onChange={handleInputChange} style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)', boxSizing: 'border-box' }} required />
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600 }}>11. Application Deadline</label>
              <input type="date" name="application_deadline" value={currentJob.application_deadline || ''} onChange={handleInputChange} style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600 }}>12. Job Status</label>
              <select name="status" value={currentJob.status || 'Draft'} onChange={handleInputChange} style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)', boxSizing: 'border-box' }}>
                <option value="Draft">Draft (Private)</option>
                <option value="Published">Published (Live Globally)</option>
                <option value="Closed">Closed (No Applications)</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '12px', marginTop: '32px', borderTop: '1px solid var(--border-color)', paddingTop: '20px' }}>
            <button type="button" className="btn-secondary" onClick={() => setViewState('list')} disabled={submitting}>Cancel</button>
            {viewState === 'create' ? (
              <>
                <button type="button" className="btn-secondary" onClick={() => handleSaveJob('Draft')} disabled={submitting}>
                  {submitting ? 'Saving...' : 'Save as Draft'}
                </button>
                <button type="button" className="btn-primary" onClick={() => handleSaveJob('Published')} disabled={submitting}>
                  {submitting ? 'Publishing...' : 'Publish Job'}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn-secondary" onClick={() => handleSaveJob('Draft')} disabled={submitting}>
                  {submitting ? 'Saving...' : 'Move to Draft'}
                </button>
                <button type="button" className="btn-secondary" style={{ color: 'var(--danger)' }} onClick={() => handleSaveJob('Closed')} disabled={submitting}>
                  {submitting ? 'Saving...' : 'Close Job'}
                </button>
                <button type="button" className="btn-primary" onClick={() => handleSaveJob(currentJob.status || 'Published')} disabled={submitting}>
                  {submitting ? 'Saving...' : `Save Changes (${currentJob.status || 'Published'})`}
                </button>
                {currentJob.status !== 'Published' && (
                  <button type="button" className="btn-primary" style={{ backgroundColor: 'var(--success)' }} onClick={() => handleSaveJob('Published')} disabled={submitting}>
                    {submitting ? 'Publishing...' : 'Save & Publish'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (viewState === 'view' && currentJob) {
    return (
      <div className="jobs-module">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2 style={{ margin: 0 }}>{currentJob.title}</h2>
            <div style={{ marginTop: '8px', color: 'var(--text-muted)', display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
              <span>{currentJob.job_id}</span> •
              <span>{currentJob.department}</span> •
              <span>{formatJobSalary(currentJob)}</span> •
              <span>{currentJob.location}</span> •
              <span className={`status-badge status-${(currentJob.status || 'Draft').toLowerCase()}`}>{currentJob.status}</span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            {currentJob.status === 'Published' && (
              <a
                href={`/careers/${currentJob.job_id || currentJob.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary"
                style={{ textDecoration: 'none' }}
              >
                <ExternalLink size={16} /> View Public Page
              </a>
            )}
            <button className="btn-secondary" onClick={() => openEditForm(currentJob)}><Edit2 size={16} /> Edit Job</button>
            <button className="btn-secondary" onClick={() => setViewState('list')}><X size={16} /> Close</button>
          </div>
        </div>

        <div className="admin-card" style={{ padding: '32px' }}>
          <h3 style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '8px', marginBottom: '12px' }}>Description</h3>
          <p style={{ marginBottom: '28px', lineHeight: 1.6 }}>{currentJob.description || 'No description provided.'}</p>

          <h3 style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '8px', marginBottom: '16px' }}>Responsibilities</h3>
          <ul style={{ marginBottom: '28px', paddingLeft: '20px' }}>
            {(Array.isArray(currentJob.responsibilities) ? currentJob.responsibilities : []).map((r, i) => <li key={i} style={{ marginBottom: '8px' }}>{r}</li>)}
          </ul>

          <h3 style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '8px', marginBottom: '16px' }}>Required Skills</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '28px' }}>
            {(Array.isArray(currentJob.required_skills) ? currentJob.required_skills : []).map((s, i) => (
              <span key={i} style={{ backgroundColor: 'var(--bg-color)', border: '1px solid var(--border-color)', padding: '4px 12px', borderRadius: '16px', fontSize: '0.875rem' }}>
                {s}
              </span>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '20px' }}>
            <div>
              <h4 style={{ margin: '0 0 6px', color: 'var(--text-muted)' }}>Location</h4>
              <p style={{ margin: 0, fontWeight: 600 }}>{currentJob.location}</p>
            </div>
            <div>
              <h4 style={{ margin: '0 0 6px', color: 'var(--text-muted)' }}>Package</h4>
              <p style={{ margin: 0, fontWeight: 600 }}>{formatJobSalary(currentJob)}</p>
            </div>
            <div>
              <h4 style={{ margin: '0 0 6px', color: 'var(--text-muted)' }}>Experience</h4>
              <p style={{ margin: 0, fontWeight: 600 }}>{currentJob.experience || 'N/A'}</p>
            </div>
            <div>
              <h4 style={{ margin: '0 0 6px', color: 'var(--text-muted)' }}>Employment Type</h4>
              <p style={{ margin: 0, fontWeight: 600 }}>{currentJob.employment_type || 'Full Time'}</p>
            </div>
            <div>
              <h4 style={{ margin: '0 0 6px', color: 'var(--text-muted)' }}>Openings</h4>
              <p style={{ margin: 0, fontWeight: 600 }}>{currentJob.openings || 1}</p>
            </div>
            <div>
              <h4 style={{ margin: '0 0 6px', color: 'var(--text-muted)' }}>Application Deadline</h4>
              <p style={{ margin: 0, fontWeight: 600 }}>{currentJob.application_deadline || 'Open until filled'}</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // DEFAULT LIST VIEW
  return (
    <div className="jobs-module">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h2 style={{ margin: 0, marginBottom: '8px' }}>Jobs</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.875rem' }}>Manage, create, publish and track all job openings.</p>
        </div>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <button className="btn-secondary" onClick={refreshData} disabled={loading} title="Refresh from database">
            <RefreshCw size={16} /> Refresh
          </button>
          <button className="btn-secondary" onClick={() => setShowArchived(!showArchived)}>
            {showArchived ? 'View Active Jobs' : `View Archived (${archivedJobs.length})`}
          </button>
          <button className="btn-secondary" onClick={handleExportJobsCSV}>
            <Download size={16} /> Export Jobs
          </button>
          <button className="btn-primary" onClick={() => { setFormError(''); setCurrentJob(DEFAULT_JOB); setViewState('create'); }}>
            <Plus size={16} /> Create Job
          </button>
        </div>
      </div>

      {storageHealth && storageHealth.storageMode === 'vercel-tmp-json' && !storageHealth.persistentRemote && (
        <div style={{
          padding: '12px 16px',
          marginBottom: '20px',
          borderRadius: '8px',
          backgroundColor: '#fffbeb',
          color: '#92400e',
          border: '1px solid #fde68a',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          fontSize: '0.875rem'
        }}>
          <AlertTriangle size={18} style={{ flexShrink: 0 }} />
          <span>
            <strong>Serverless Temporary Storage Active:</strong> Configure Upstash/Vercel KV (<code>KV_REST_API_URL</code> &amp; <code>KV_REST_API_TOKEN</code>) or an active Supabase project in Vercel Environment Variables to persist changes across serverless cold starts and deployments.
          </span>
        </div>
      )}

      {feedback && (
        <div style={{
          padding: '12px 18px',
          marginBottom: '20px',
          borderRadius: '8px',
          backgroundColor: feedback.type === 'success' ? '#e8f5e9' : feedback.type === 'error' ? '#fef2f2' : '#e0f2fe',
          color: feedback.type === 'success' ? '#1b5e20' : feedback.type === 'error' ? '#991b1b' : '#0369a1',
          border: `1px solid ${feedback.type === 'success' ? '#a5d6a7' : feedback.type === 'error' ? '#fecaca' : '#bae6fd'}`,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontWeight: 500
        }}>
          <span>{feedback.message}</span>
          <button
            onClick={() => setFeedback(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.2rem', color: 'inherit', padding: '0 4px' }}
          >
            ×
          </button>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-header">Total Jobs <Briefcase size={20} color="var(--primary-purple)" /></div>
          <div className="kpi-value">{totalJobs}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-header">Published <CheckCircle size={20} color="var(--success)" /></div>
          <div className="kpi-value">{published}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-header">Drafts <FileEdit size={20} color="var(--warning)" /></div>
          <div className="kpi-value">{drafts}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-header">Closed <Archive size={20} color="var(--danger)" /></div>
          <div className="kpi-value">{closed}</div>
        </div>
      </div>

      <div className="admin-card">
        <div className="admin-card-header" style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
          <div className="search-box" style={{ flex: 1, minWidth: '220px', maxWidth: '400px', border: '1px solid var(--border-color)' }}>
            <Search size={18} color="var(--text-muted)" />
            <input
              type="text"
              placeholder="Search jobs by title, ID, location, or skill..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          {!showArchived && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              style={{ padding: '8px 14px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--white)', fontSize: '0.875rem', fontWeight: 500 }}
            >
              <option value="All">All Statuses</option>
              <option value="Published">Published</option>
              <option value="Draft">Draft</option>
              <option value="Closed">Closed</option>
            </select>
          )}
        </div>
        <div className="admin-table-wrapper">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Job</th>
                <th>Location</th>
                <th>Package</th>
                <th>Openings</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && jobs.length === 0 ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '48px', color: 'var(--text-muted)' }}>
                    Loading jobs from database...
                  </td>
                </tr>
              ) : filteredJobs.map((job) => (
                <tr key={job.id}>
                  <td>
                    <div className="candidate-name" style={{ fontWeight: 600 }}>{job.title}</div>
                    <div className="candidate-job" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {job.job_id} • {job.department} • {job.experience || 'Experienced'}
                    </div>
                  </td>
                  <td>{job.location}</td>
                  <td>{formatJobSalary(job)}</td>
                  <td>{job.openings || 1}</td>
                  <td>
                    <span className={`status-badge status-${job.status?.toLowerCase().replace(' ', '_') || 'draft'}`}>
                      {job.status || 'Draft'}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <button className="icon-btn" onClick={() => { setCurrentJob(job); setViewState('view'); }} title="View Details">
                        <Eye size={16} />
                      </button>

                      {!job.archived_at && job.status !== 'Archived' ? (
                        <>
                          <button className="icon-btn" onClick={() => openEditForm(job)} title="Edit Job">
                            <Edit2 size={16} />
                          </button>

                          {job.status !== 'Published' ? (
                            <button
                              className="btn-secondary"
                              style={{ padding: '4px 10px', fontSize: '12px', color: 'var(--success)', borderColor: '#bbf7d0' }}
                              onClick={() => handleQuickStatusChange(job, 'Published')}
                              title="Publish Job Globally"
                            >
                              <Globe size={13} /> Publish
                            </button>
                          ) : (
                            <>
                              <button
                                className="btn-secondary"
                                style={{ padding: '4px 10px', fontSize: '12px', color: '#b45309' }}
                                onClick={() => handleQuickStatusChange(job, 'Draft')}
                                title="Unpublish (Move to Draft)"
                              >
                                <EyeOff size={13} /> Unpublish
                              </button>
                              <button
                                className="btn-secondary"
                                style={{ padding: '4px 10px', fontSize: '12px', color: 'var(--danger)' }}
                                onClick={() => handleQuickStatusChange(job, 'Closed')}
                                title="Close Job Applications"
                              >
                                <Lock size={13} /> Close
                              </button>
                            </>
                          )}

                          <button className="icon-btn" onClick={() => handleArchiveJob(job)} title="Archive Job">
                            <Archive size={16} />
                          </button>
                        </>
                      ) : (
                        <button className="btn-secondary" style={{ padding: '4px 8px', fontSize: '12px' }} onClick={() => handleUnarchiveJob(job)} title="Restore Job">
                          Unarchive
                        </button>
                      )}

                      <button className="icon-btn" style={{ color: 'var(--danger)' }} onClick={() => handleDeleteJob(job)} title="Delete Job">
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && filteredJobs.length === 0 && (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '48px', color: 'var(--text-muted)' }}>
                    No jobs found. Click "Create Job" to get started.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default Jobs;
