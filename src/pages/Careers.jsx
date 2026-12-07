import { useEffect, useState, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { subscribeToJobsUpdates } from '../services/jobsSync';
import { motion, useReducedMotion } from 'framer-motion';
import HeroNavbar from '../components/HeroNavbar';
import Footer from '../components/Footer';
import ApplicationModal from '../components/ApplicationModal';
import { careersEmail } from '../data/jobs';
import {
  normalizeJobRecord,
  isJobPubliclyAvailable,
  formatJobSalary,
  matchesExperienceFilter
} from '../utils/jobUtils';
import '../components/Hero.css';
import '../styles/careers/careers.css';
import {
  Briefcase,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Cloud,
  ExternalLink,
  LineChart,
  MapPin,
  Rocket,
  Search,
  Server,
  Users
} from 'lucide-react';

const PAGE_SIZE = 6;

const Reveal = ({ children, className = '', delay = 0 }) => {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: reduceMotion ? 0 : 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px' }}
      transition={{ duration: 0.4, delay, ease: 'easeOut' }}
    >
      {children}
    </motion.div>
  );
};

export default function Careers() {
  const reduceMotion = useReducedMotion();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('All Roles');
  const [activeLocation, setActiveLocation] = useState('All Locations');
  const [activeType, setActiveType] = useState('All Types');
  const [activeExperience, setActiveExperience] = useState('All Experience');
  const [sortBy, setSortBy] = useState('newest');
  const [currentPage, setCurrentPage] = useState(1);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedRole, setSelectedRole] = useState('');
  const [selectedJobId, setSelectedJobId] = useState('');
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/jobs?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache, no-store', 'Pragma': 'no-cache' }
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Server returned status ${res.status}`);
      }

      const apiData = await res.json();
      const rawList = Array.isArray(apiData) ? apiData : (Array.isArray(apiData?.items) ? apiData.items : []);
      const formattedJobs = rawList
        .map((job, idx) => normalizeJobRecord(job, idx))
        .filter((job) => isJobPubliclyAvailable(job));

      setJobs(formattedJobs);
    } catch (err) {
      console.error('Error fetching jobs from database API:', err);
      setError(err?.message || 'Unable to load jobs. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchJobs();

    const unsubscribe = subscribeToJobsUpdates(() => {
      fetchJobs();
    });

    return unsubscribe;
  }, [fetchJobs]);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Careers at KS Hire Heaven | Cloud Jobs Hyderabad';
    window.scrollTo(0, 0);
    return () => { document.title = previousTitle; };
  }, []);

  // Derive filter options dynamically from actual published jobs
  const categories = useMemo(() => {
    if (!Array.isArray(jobs)) return ['All Roles'];
    const deps = jobs.map(j => j?.department).filter(Boolean);
    return ['All Roles', ...new Set(deps)];
  }, [jobs]);

  const locations = useMemo(() => {
    if (!Array.isArray(jobs)) return ['All Locations'];
    const locs = jobs.map(j => j?.location).filter(Boolean);
    return ['All Locations', ...new Set(locs)];
  }, [jobs]);

  const employmentTypes = useMemo(() => {
    if (!Array.isArray(jobs)) return ['All Types'];
    const types = jobs.map(j => j?.employment_type).filter(Boolean);
    return ['All Types', ...new Set(types)];
  }, [jobs]);

  const experienceLevels = [
    'All Experience',
    'Freshers',
    '3–5 Years',
    '5–8 Years',
    '8–10 Years',
    '10+ Years'
  ];

  // Reset pagination when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, activeCategory, activeLocation, activeType, activeExperience, sortBy]);

  const filteredJobs = useMemo(() => {
    if (!Array.isArray(jobs)) return [];
    const q = searchQuery.trim().toLowerCase();

    const matched = jobs.filter((job) => {
      if (!job || !isJobPubliclyAvailable(job)) return false;

      const skills = Array.isArray(job.required_skills) ? job.required_skills : [];
      const techs = Array.isArray(job.technologies) ? job.technologies : [];

      const matchSearch =
        !q ||
        (job.title || '').toLowerCase().includes(q) ||
        (job.description || '').toLowerCase().includes(q) ||
        (job.department || '').toLowerCase().includes(q) ||
        (job.location || '').toLowerCase().includes(q) ||
        (job.experience || '').toLowerCase().includes(q) ||
        (job.employment_type || '').toLowerCase().includes(q) ||
        skills.some(s => String(s).toLowerCase().includes(q)) ||
        techs.some(t => String(t).toLowerCase().includes(q));

      const matchCategory = activeCategory === 'All Roles' || job.department === activeCategory;
      const matchLocation = activeLocation === 'All Locations' || (job.location || '').toLowerCase() === activeLocation.toLowerCase();
      const matchType = activeType === 'All Types' || job.employment_type === activeType;
      const matchExp = matchesExperienceFilter(job.experience, activeExperience);

      return matchSearch && matchCategory && matchLocation && matchType && matchExp;
    });

    const sorted = [...matched];
    if (sortBy === 'newest') {
      sorted.sort((a, b) => {
        const ta = new Date(a.updated_at || a.created_at || 0).getTime();
        const tb = new Date(b.updated_at || b.created_at || 0).getTime();
        return tb - ta;
      });
    } else if (sortBy === 'salary_desc') {
      sorted.sort((a, b) => (Number(b.salary_max) || 0) - (Number(a.salary_max) || 0));
    } else if (sortBy === 'salary_asc') {
      sorted.sort((a, b) => (Number(a.salary_min) || 0) - (Number(b.salary_min) || 0));
    } else if (sortBy === 'title_asc') {
      sorted.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    }

    return sorted;
  }, [searchQuery, activeCategory, activeLocation, activeType, activeExperience, sortBy, jobs]);

  const totalPages = Math.max(1, Math.ceil(filteredJobs.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedJobs = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredJobs.slice(start, start + PAGE_SIZE);
  }, [filteredJobs, safePage]);

  const handleApply = (jobTitle, jobId) => {
    setSelectedRole(jobTitle);
    setSelectedJobId(jobId);
    setIsModalOpen(true);
  };

  const handleGeneralApply = () => {
    const subject = encodeURIComponent('General Application – KS Hire Heaven Software India Private Limited');
    window.location.href = `mailto:${careersEmail}?subject=${subject}`;
  };

  const clearAllFilters = () => {
    setSearchQuery('');
    setActiveCategory('All Roles');
    setActiveLocation('All Locations');
    setActiveType('All Types');
    setActiveExperience('All Experience');
    setSortBy('newest');
    setCurrentPage(1);
  };

  return (
    <div className="careers-page">
      <HeroNavbar />

      <main className="careers-main">
        {/* Hero Section */}
        <section className="careers-hero">
          <div className="careers-hero-content">
            <motion.div
              initial={{ opacity: 0, y: reduceMotion ? 0 : 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: 'easeOut' }}
            >
              <div className="careers-badge">WE ARE HIRING</div>
              <h1>Build Your Career in Cloud &amp; Digital Transformation</h1>
              <p className="careers-hero-lead">
                Join KS Hire Heaven Software India Private Limited and work on an enterprise-scale Azure Cloud IaaS Migration project using Azure Site Recovery and Azure Migrate.
              </p>

              <div className="careers-stats">
                <div className="stat-item">
                  <span className="stat-value">Freshers – 15 Yrs</span>
                  <span className="stat-label">Experience</span>
                </div>
                <div className="stat-item">
                  <span className="stat-value">₹3.5–15 LPA</span>
                  <span className="stat-label">Package Range</span>
                </div>
                <div className="stat-item">
                  <span className="stat-value">Hyderabad</span>
                  <span className="stat-label">Location</span>
                </div>
                <div className="stat-item">
                  <span className="stat-value">2 Years</span>
                  <span className="stat-label">Project Tenure</span>
                </div>
              </div>

              <div className="careers-hero-actions">
                <a href="#open-positions" className="btn-primary">Explore Open Positions</a>
                <button onClick={handleGeneralApply} className="btn-secondary">Apply via Email</button>
              </div>
            </motion.div>
          </div>

          <div className="careers-hero-visual">
            <div className="cloud-graphic">
              <div className="cg-node on-prem">
                <Server size={32} />
                <span>On-Premises</span>
              </div>
              <div className="cg-arrow">
                <div className="cg-line"></div>
                <ChevronRight className="cg-icon" />
              </div>
              <div className="cg-node migrate">
                <Rocket size={32} />
                <span>Azure Migration</span>
              </div>
              <div className="cg-arrow">
                <div className="cg-line"></div>
                <ChevronRight className="cg-icon" />
              </div>
              <div className="cg-node azure">
                <Cloud size={32} />
                <span>Azure Cloud</span>
              </div>
            </div>
          </div>
        </section>

        {/* Project Highlight Section */}
        <section className="project-highlight-section">
          <Reveal className="project-highlight-card">
            <h2>Work on a Large-Scale Azure Cloud Transformation Project</h2>
            <p>Join a technology team working on an enterprise Azure Infrastructure-as-a-Service migration initiative focused on moving and modernizing infrastructure workloads using Microsoft Azure migration and disaster recovery technologies.</p>

            <div className="project-details-grid">
              <div className="pd-item">
                <span className="pd-label">Project</span>
                <span className="pd-value">Azure Cloud IaaS Migration</span>
              </div>
              <div className="pd-item">
                <span className="pd-label">Migration Tools</span>
                <span className="pd-value">Azure Migrate + Azure Site Recovery (ASR)</span>
              </div>
              <div className="pd-item">
                <span className="pd-label">Project Tenure</span>
                <span className="pd-value">2 Years</span>
              </div>
              <div className="pd-item">
                <span className="pd-label">Location</span>
                <span className="pd-value">Hyderabad</span>
              </div>
              <div className="pd-item">
                <span className="pd-label">Technology</span>
                <span className="pd-value">Microsoft Azure</span>
              </div>
            </div>
          </Reveal>
        </section>

        {/* Open Positions Section */}
        <section id="open-positions" className="open-positions-section">
          <Reveal>
            <div className="section-header">
              <h2>Explore Our Open Positions</h2>
              <p>Join our technology team and contribute to enterprise-scale Azure cloud transformation.</p>
            </div>
          </Reveal>

          <div className="jobs-filter-container">
            <div className="search-bar">
              <Search size={20} className="search-icon" />
              <input
                type="text"
                placeholder="Search jobs by title, skill, location, or category..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search open positions"
              />
            </div>

            <div className="filter-selects-row">
              <select
                className="filter-select"
                value={activeLocation}
                onChange={(e) => setActiveLocation(e.target.value)}
                aria-label="Filter by location"
              >
                {locations.map(loc => (
                  <option key={loc} value={loc}>{loc}</option>
                ))}
              </select>

              <select
                className="filter-select"
                value={activeType}
                onChange={(e) => setActiveType(e.target.value)}
                aria-label="Filter by employment type"
              >
                {employmentTypes.map(type => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>

              <select
                className="filter-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                aria-label="Sort jobs"
              >
                <option value="newest">Sort: Latest First</option>
                <option value="salary_desc">Sort: Highest Package</option>
                <option value="salary_asc">Sort: Lowest Package</option>
                <option value="title_asc">Sort: Title (A–Z)</option>
              </select>
            </div>

            <div className="filter-groups">
              <div className="filter-group">
                {categories.map(cat => (
                  <button
                    key={cat}
                    className={`filter-btn ${activeCategory === cat ? 'active' : ''}`}
                    onClick={() => setActiveCategory(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <div className="filter-group exp-group">
                {experienceLevels.map(exp => (
                  <button
                    key={exp}
                    className={`filter-btn ${activeExperience === exp ? 'active' : ''}`}
                    onClick={() => setActiveExperience(exp)}
                  >
                    {exp}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="jobs-grid">
            {loading ? (
              <div style={{ gridColumn: '1 / -1', padding: '48px', textAlign: 'center', color: 'var(--muted-text)' }}>
                Loading open positions...
              </div>
            ) : error ? (
              <div style={{ gridColumn: '1 / -1', padding: '48px', textAlign: 'center', backgroundColor: '#fef2f2', borderRadius: '12px', color: '#ef4444' }}>
                <p style={{ marginBottom: '16px', fontWeight: 600 }}>{error}</p>
                <button className="btn-primary" onClick={fetchJobs}>Retry</button>
              </div>
            ) : paginatedJobs.length > 0 ? (
              paginatedJobs.map((job) => (
                <motion.div
                  key={job.id}
                  className="job-card"
                  initial={{ opacity: 0, y: reduceMotion ? 0 : 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25, ease: 'easeOut' }}
                >
                  <div className="jc-header">
                    <span className="jc-category">{job.department}</span>
                    {job.badge && <span className="jc-badge">{job.badge}</span>}
                  </div>
                  <h3 className="jc-title">
                    <Link to={`/careers/${encodeURIComponent(job.job_id || job.id)}`} className="jc-title-link">
                      {job.title}
                    </Link>
                  </h3>

                  <div className="jc-meta">
                    <span className="jc-meta-item"><Briefcase size={16} /> {job.employment_type || 'Full Time'}</span>
                    <span className="jc-meta-item"><LineChart size={16} /> {formatJobSalary(job)}</span>
                    <span className="jc-meta-item"><MapPin size={16} /> {job.location || 'Hyderabad'}</span>
                    <span className="jc-meta-item"><Users size={16} /> {job.openings || 1} {Number(job.openings) === 1 ? 'Opening' : 'Openings'}</span>
                    {job.application_deadline && (
                      <span className="jc-meta-item"><Calendar size={16} /> Apply by {job.application_deadline}</span>
                    )}
                  </div>

                  {job.project && (
                    <div className="jc-project">
                      <strong>Project:</strong> {job.project} ({job.projectTenure})
                    </div>
                  )}

                  <p className="jc-desc">{job.description || job.shortDescription}</p>

                  <div className="jc-tags">
                    {(Array.isArray(job.required_skills) ? job.required_skills : []).slice(0, 6).map(tech => (
                      <span key={tech} className="jc-tag">{tech}</span>
                    ))}
                  </div>

                  <div className="jc-actions">
                    <Link
                      to={`/careers/${encodeURIComponent(job.job_id || job.id)}`}
                      className="btn-outline jc-details-link"
                    >
                      <span>View Job Details</span>
                      <ExternalLink size={14} />
                    </Link>
                    <details className="jc-details-accordion">
                      <summary className="btn-outline">Quick Overview</summary>
                      <div className="jc-details-content">
                        <h4>Responsibilities</h4>
                        <ul style={{ paddingLeft: '20px', marginBottom: '16px' }}>
                          {(Array.isArray(job.responsibilities) ? job.responsibilities : []).map((r, i) => <li key={i} style={{ marginBottom: '4px' }}>{r}</li>)}
                        </ul>
                        <h4>Required Skills</h4>
                        <div className="skill-tags">
                          {(Array.isArray(job.required_skills) ? job.required_skills : []).map(s => <span key={s} className="skill-tag">{s}</span>)}
                        </div>
                      </div>
                    </details>
                    <button className="btn-primary apply-btn" onClick={() => handleApply(job.title, job.job_id || job.id)}>
                      Apply Now
                    </button>
                  </div>
                  <p className="jc-instruction">Please attach your latest resume before sending your application.</p>
                </motion.div>
              ))
            ) : (
              <div className="no-jobs-found" style={{ gridColumn: '1 / -1' }}>
                {jobs.length === 0 ? (
                  <>
                    <p style={{ fontWeight: 600, marginBottom: '8px' }}>No open positions available right now.</p>
                    <p style={{ color: 'var(--muted-text)' }}>Please check back soon or send us a general application below.</p>
                  </>
                ) : (
                  <>
                    <p style={{ marginBottom: '16px' }}>No open positions match your current search or filters.</p>
                    <button className="btn-outline" onClick={clearAllFilters}>
                      Clear Filters
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Pagination Controls */}
          {!loading && !error && totalPages > 1 && (
            <div className="jobs-pagination" aria-label="Jobs pagination">
              <button
                className="page-btn"
                disabled={safePage === 1}
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              >
                <ChevronLeft size={16} /> Prev
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map(pageNum => (
                <button
                  key={pageNum}
                  className={`page-btn ${safePage === pageNum ? 'active' : ''}`}
                  onClick={() => setCurrentPage(pageNum)}
                >
                  {pageNum}
                </button>
              ))}
              <button
                className="page-btn"
                disabled={safePage === totalPages}
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              >
                Next <ChevronRight size={16} />
              </button>
            </div>
          )}
        </section>

        {/* General Application */}
        <section className="general-app-section">
          <Reveal className="general-app-card">
            <div className="ga-content">
              <h3>Don't See Your Exact Role?</h3>
              <p>If your experience is relevant to cloud, Azure, infrastructure, DevOps, data, analytics, recruitment, or business analysis, you can still share your profile with our recruitment team.</p>
            </div>
            <button className="btn-primary" onClick={handleGeneralApply}>Send Your Resume</button>
          </Reveal>
        </section>

        {/* CTA Section */}
        <section className="careers-cta-section">
          <Reveal className="careers-cta-content">
            <h2>Your Next Opportunity Starts Here.</h2>
            <p>Bring your expertise. Build your cloud career. Be part of a team delivering enterprise Azure cloud transformation.</p>
            <div className="cta-actions">
              <a href="#open-positions" className="btn-primary">Explore Open Positions</a>
              <button onClick={handleGeneralApply} className="btn-secondary">Send Your Resume</button>
            </div>
          </Reveal>
        </section>
      </main>

      <Footer />
      <ApplicationModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        initialRole={selectedRole}
        jobId={selectedJobId}
      />
    </div>
  );
}
