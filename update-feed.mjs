import { writeFile } from 'node:fs/promises';

const endpoint = 'https://remotive.com/api/remote-jobs';
const skillTerms = ['SQL','Python','Excel','Power BI','Tableau','AWS','Azure','GCP','Java','JavaScript','React','Node.js','Kubernetes','Machine Learning','Generative AI','Data Analysis','Statistics','Communication','Product Analytics','Cybersecurity'];
const response = await fetch(endpoint, { signal: AbortSignal.timeout(25000) });
if (!response.ok) throw new Error(`Remotive feed returned HTTP ${response.status}`);
const payload = await response.json();
const sourceJobs = Array.isArray(payload.jobs) ? payload.jobs : [];
const clean = value => String(value || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const jobs = sourceJobs.map((job, index) => {
  const description = clean(job.description);
  const tags = Array.isArray(job.tags) ? job.tags.map(String) : [];
  const haystack = `${job.title || ''} ${tags.join(' ')} ${description}`.toLowerCase();
  const skills = [...new Set([...tags, ...skillTerms.filter(skill => haystack.includes(skill.toLowerCase()))])].slice(0, 12);
  return {
    id: String(job.id || `remotive-${index}`), title: job.title || 'Untitled role',
    company: job.company_name || 'Employer not listed',
    loc: job.candidate_required_location || 'Worldwide', exp: job.seniority || 'Not specified',
    salary: job.salary || 'Salary not listed', mode: 'Remote', industry: job.category || 'Remote role',
    logo: (job.company_name || 'R').slice(0, 1).toUpperCase(), color: '', skills,
    description: description.slice(0, 1600), applyUrl: job.url || '',
    postedAt: job.publication_date || '', source: 'Remotive'
  };
});
const counts = new Map();
for (const job of jobs) for (const skill of job.skills) counts.set(skill, (counts.get(skill) || 0) + 1);
const skillDemand = [...counts].sort((a,b) => b[1] - a[1]).slice(0, 30).map(([name,count]) => ({ name, count, score: count }));
const monthly = new Map();
for (const job of jobs) {
  const date = new Date(job.postedAt);
  if (Number.isNaN(date.valueOf())) continue;
  const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}`;
  monthly.set(key, (monthly.get(key) || 0) + 1);
}
const monthlyCounts = [...monthly].sort(([a],[b]) => a.localeCompare(b)).slice(-6).map(([month,count]) => ({ month, count }));
const recentCount = jobs.filter(job => {
  const date = new Date(job.postedAt);
  const age = Date.now() - date.valueOf();
  return !Number.isNaN(date.valueOf()) && age >= 0 && age <= 30 * 24 * 60 * 60 * 1000;
}).length;
const feed = {
  source: 'Remotive', sourceUrl: 'https://remotive.com/remote-jobs', totalCount: jobs.length,
  count: jobs.length, recentCount, uniqueSkillCount: counts.size, jobs, skillDemand, monthlyCounts,
  fetchedAt: new Date().toISOString(), delayNote: 'Listings may be delayed by up to 24 hours.'
};
await writeFile(new URL('./jobs.json', import.meta.url), JSON.stringify(feed));
console.log(`Saved ${jobs.length} listings and ${skillDemand.length} skill tags from Remotive.`);

