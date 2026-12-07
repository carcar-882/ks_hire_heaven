import { useEffect, useState, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import HeroNavbar from '../components/HeroNavbar';
import Footer from '../components/Footer';
import ApplicationModal from '../components/ApplicationModal';
import { subscribeToJobsUpdates } from '../services/jobsSync';
import { normalizeJobRecord, isJobPubliclyAvailable, formatJobSalary } from '../utils/jobUtils';
import {
  AlertCircle,
  ArrowLeft,
  Briefcase,
  Calendar,
  CheckCircle2,
  Clock,
  LineChart,
  MapPin,
  Users
} from 'lucide-react';
import '../components/Hero.css';
import '../styles/careers/careers.css';

export default function JobDetails() {
  const { jobId } = useParams();
  const [job, setJob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [unavailableReason, setUnavailableReason] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);

  const loadJob = useCallback(async () => {
    if (!jobId) {
      setUnavailableReason('Job posting not found.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setUnavailableReason('');
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache, no-store', 'Pragma': 'no-cache' }
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setJob(null);
        setUnavailableReason(
          errData.error || 'This job posting is no longer available or is not accepting applications.'
        );
        return;
      }

      const data = await res.json();
      const normalized = normalizeJobRecord(data);

      if (!isJobPubliclyAvailable(normalized)) {
        setJob(null);
        setUnavailableReason('This job opening is closed or unpublished and cannot accept applications.');
        return;
      }

      setJob(normalized);
      document.title = `${normalized.title} | Careers at KS Hire Heaven`;
    } catch (err) {
      console.error('Error loading job details:', err);
      setUnavailableReason('Unable to load job details right now. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    window.scrollTo(0, 0);
    loadJob();
    const unsubscribe = subscribeToJobsUpdates(() => {
      loadJob();
    });
    return unsubscribe;
  }, [loadJob]);

  return (
    <div className="careers-page">
      <HeroNavbar />

      <main className="careers-main job-details-main">
        <div className="job-details-container">
          <Link to="/careers" className="job-back-link">
            <ArrowLeft size={16} /> Back to All Open Positions
          </Link>

          {loading ? (
            <div className="job-details-state">
              <p>Loading job details...</p>
            </div>
          ) : unavailableReason || !job ? (
            <div className="job-details-state job-unavailable">
              <AlertCircle size={48} color="#dc2626" />
              <h1>Position Unavailable</h1>
              <p>{unavailableReason || 'This position is closed or no longer accepting applications.'}</p>
              <Link to="/careers" className="btn-primary">
                Browse Open Positions
              </Link>
            </div>
          ) : (
            <article className="job-details-card">
              <header className="job-details-header">
                <div>
                  <div className="jc-header" style={{ justifyContent: 'flex-start', gap: '12px' }}>
                    <span className="jc-category">{job.department}</span>
                    {job.badge && <span className="jc-badge">{job.badge}</span>}
                  </div>
                  <h1>{job.title}</h1>
                  <div className="jc-meta">
                    <span className="jc-meta-item"><MapPin size={16} /> {job.location}</span>
                    <span className="jc-meta-item"><Briefcase size={16} /> {job.employment_type}</span>
                    <span className="jc-meta-item"><LineChart size={16} /> {formatJobSalary(job)}</span>
                    <span className="jc-meta-item"><Clock size={16} /> {job.experience}</span>
                    <span className="jc-meta-item"><Users size={16} /> {job.openings || 1} {Number(job.openings) === 1 ? 'Opening' : 'Openings'}</span>
                    {job.application_deadline && (
                      <span className="jc-meta-item"><Calendar size={16} /> Apply by {job.application_deadline}</span>
                    )}
                  </div>
                </div>
                <button
                  className="btn-primary job-details-apply-btn"
                  onClick={() => setIsModalOpen(true)}
                >
                  Apply Now
                </button>
              </header>

              <section className="job-details-section">
                <h2>About the Role</h2>
                <p>{job.description}</p>
              </section>

              <section className="job-details-section">
                <h2>Key Responsibilities</h2>
                <ul className="job-resp-list">
                  {(job.responsibilities || []).map((item, idx) => (
                    <li key={idx}>
                      <CheckCircle2 size={16} className="resp-icon" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="job-details-section">
                <h2>Required Skills</h2>
                <div className="skill-tags">
                  {(job.required_skills || []).map((skill) => (
                    <span key={skill} className="skill-tag">{skill}</span>
                  ))}
                </div>
              </section>

              <div className="job-details-footer-cta">
                <div>
                  <h3>Interested in this position?</h3>
                  <p>Submit your application and latest resume directly to our recruitment team.</p>
                </div>
                <button className="btn-primary" onClick={() => setIsModalOpen(true)}>
                  Apply for {job.title}
                </button>
              </div>
            </article>
          )}
        </div>
      </main>

      <Footer />

      {job && (
        <ApplicationModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          initialRole={job.title}
          jobId={job.job_id || job.id}
        />
      )}
    </div>
  );
}
