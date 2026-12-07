import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { normalizeJobRecord } from './src/utils/jobUtils.js';

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('Error: Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY environment variables before seeding.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false }
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const dbPath = join(__dirname, 'db.json');
const db = JSON.parse(fs.readFileSync(dbPath, 'utf8'));

async function seed() {
  console.log('Seeding Supabase database...');

  const jobRows = (db.jobs || []).map((j, idx) => {
    const n = normalizeJobRecord(j, idx);
    return {
      id: String(n.id),
      job_id: n.job_id,
      title: n.title,
      department: n.department,
      category: n.category,
      description: n.description,
      short_description: n.shortDescription || n.description,
      responsibilities: n.responsibilities,
      required_skills: n.required_skills,
      location: n.location,
      experience: n.experience,
      employment_type: n.employment_type,
      salary: n.salary,
      package: n.package,
      salary_min: n.salary_min,
      salary_max: n.salary_max,
      salary_currency: n.salary_currency,
      salary_period: n.salary_period,
      openings: n.openings,
      application_deadline: n.application_deadline,
      badge: n.badge || null,
      project: n.project || null,
      project_tenure: n.projectTenure || null,
      status: n.status,
      archived_at: n.archived_at || null
    };
  });

  if (jobRows.length > 0) {
    const { error: jobsError } = await supabase
      .from('jobs')
      .upsert(jobRows, { onConflict: 'id', ignoreDuplicates: true });
    if (jobsError) {
      console.error('Error seeding jobs:', jobsError.message);
      process.exit(1);
    }
    console.log(`Seeded ${jobRows.length} jobs (existing records preserved).`);
  }

  if (db.websiteSettings) {
    const s = db.websiteSettings;
    const { error: settingsError } = await supabase
      .from('settings')
      .upsert(
        {
          id: 1,
          company_name: s.company_name,
          tagline: s.tagline,
          description: s.description,
          email: s.email,
          phone: s.phone,
          whatsapp: s.whatsapp,
          address: s.address || s.office_location,
          office_location: s.office_location,
          maps_link: s.maps_link,
          cin: s.cin,
          incorporation_date: s.incorporation_date,
          linkedin: s.linkedin,
          instagram: s.instagram,
          x: s.x
        },
        { onConflict: 'id', ignoreDuplicates: true }
      );
    if (settingsError) {
      console.error('Error seeding settings:', settingsError.message);
      process.exit(1);
    }
    console.log('Seeded website CMS settings.');
  }
}

seed();
