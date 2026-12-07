import React from 'react';
import { useAdmin } from '../context/AdminContext';
import { BarChart2, PieChart, TrendingUp, CheckCircle, Clock } from 'lucide-react';

const Analytics = () => {
  const { applications, jobs } = useAdmin();

  const publishedJobs = jobs.filter(j => j.status === 'Published' && !j.archived_at).length;
  const totalApps = applications.length;
  const shortlistedCount = applications.filter(a => a.status === 'Shortlisted').length;
  const interviewCount = applications.filter(a => a.status === 'Interview').length;
  const hiredApps = applications.filter(a => a.status === 'Selected' || a.status === 'Hired').length;
  const conversionRate = totalApps > 0 ? ((hiredApps / totalApps) * 100).toFixed(1) : '0.0';

  const maxBar = Math.max(totalApps, shortlistedCount, interviewCount, hiredApps, 1);
  const pct = (count) => `${Math.max(12, Math.round((count / maxBar) * 100))}%`;

  return (
    <div className="analytics-module">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
        <div>
          <h2 style={{ margin: 0, marginBottom: '8px' }}>Analytics &amp; Reports</h2>
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.875rem' }}>Visualize your recruitment pipeline and performance metrics.</p>
        </div>
      </div>

      <div className="kpi-grid" style={{ marginBottom: '24px' }}>
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Conversion Rate</span>
            <div className="kpi-icon">
              <TrendingUp size={20} />
            </div>
          </div>
          <div className="kpi-value">{conversionRate}%</div>
          <div className="kpi-trend positive">Selected / Total Applications</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Total Applications</span>
            <div className="kpi-icon">
              <Clock size={20} />
            </div>
          </div>
          <div className="kpi-value">{totalApps}</div>
          <div className="kpi-trend positive">Across active postings</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Active Jobs</span>
            <div className="kpi-icon">
              <BarChart2 size={20} />
            </div>
          </div>
          <div className="kpi-value">{publishedJobs}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Selected Candidates</span>
            <div className="kpi-icon">
              <CheckCircle size={20} />
            </div>
          </div>
          <div className="kpi-value">{hiredApps}</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '24px' }}>
        <div className="admin-card" style={{ padding: '24px' }}>
          <div className="admin-card-header" style={{ borderBottom: '1px solid var(--border-color)', padding: '0 0 16px 0', marginBottom: '16px' }}>
            <h3 style={{ margin: 0 }}>Applications Pipeline</h3>
          </div>
          <div style={{ height: '260px', display: 'flex', alignItems: 'flex-end', gap: '16px', padding: '24px 0', borderBottom: '1px solid var(--border-color)' }}>
            <div style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>{totalApps}</span>
              <div style={{ width: '100%', height: pct(totalApps), background: 'var(--primary-purple)', borderRadius: '4px 4px 0 0', opacity: 0.85 }}></div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Applied</span>
            </div>
            <div style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>{shortlistedCount}</span>
              <div style={{ width: '100%', height: pct(shortlistedCount), background: 'var(--primary-purple)', borderRadius: '4px 4px 0 0', opacity: 0.75 }}></div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Shortlisted</span>
            </div>
            <div style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>{interviewCount}</span>
              <div style={{ width: '100%', height: pct(interviewCount), background: 'var(--primary-purple)', borderRadius: '4px 4px 0 0', opacity: 0.65 }}></div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Interview</span>
            </div>
            <div style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>{hiredApps}</span>
              <div style={{ width: '100%', height: pct(hiredApps), background: 'var(--success)', borderRadius: '4px 4px 0 0', opacity: 0.85 }}></div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Selected</span>
            </div>
          </div>
        </div>

        <div className="admin-card" style={{ padding: '24px' }}>
          <div className="admin-card-header" style={{ borderBottom: '1px solid var(--border-color)', padding: '0 0 16px 0', marginBottom: '16px' }}>
            <h3 style={{ margin: 0 }}>Sources</h3>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div style={{ width: '12px', height: '12px', borderRadius: '50%', background: 'var(--primary-purple)' }}></div>
                <span style={{ fontSize: '0.875rem', color: 'var(--text-main)' }}>Careers Page</span>
              </div>
              <span style={{ fontWeight: 600, fontSize: '0.875rem' }}>100%</span>
            </div>
          </div>
          <div style={{ marginTop: '32px', display: 'flex', justifyContent: 'center' }}>
            <PieChart size={120} color="var(--primary-purple)" strokeWidth={1} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default Analytics;
