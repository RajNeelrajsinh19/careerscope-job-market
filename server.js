const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 3000);
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY;
const ROOT = __dirname;
const SKILL_TERMS = ['SQL','Python','Excel','Power BI','Tableau','AWS','Azure','GCP','Java','JavaScript','React','Node.js','Kubernetes','Machine Learning','Generative AI','Data Analysis','Statistics','Communication','Product Analytics','Cybersecurity'];
const cache = new Map();
let remotiveCache;

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

function salaryText(job) {
  const min = Number(job.job_min_salary), max = Number(job.job_max_salary);
  if (!Number.isFinite(min) && !Number.isFinite(max)) return 'Salary not listed';
  const currency = job.job_salary_currency || '';
  const period = job.job_salary_period || '';
  const yearly = period.toLowerCase().includes('year');
  if (currency.toUpperCase() === 'INR' && yearly) {
    const lpa = value => (value / 100000).toFixed(1).replace(/\.0$/, '');
    return `₹${lpa(Number.isFinite(min) ? min : max)}${Number.isFinite(min) && Number.isFinite(max) && max !== min ? `–${lpa(max)}` : ''} LPA`;
  }
  const unit = yearly ? '/year' : period ? `/${period.toLowerCase()}` : '';
  const money = value => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(value);
  return `${currency} ${money(Number.isFinite(min) ? min : max)}${Number.isFinite(min) && Number.isFinite(max) && max !== min ? `–${money(max)}` : ''}${unit}`.trim();
}

function experienceText(job) {
  const months = Number(job.job_required_experience?.required_experience_in_months);
  if (!Number.isFinite(months)) return 'Not specified';
  if (months < 12) return '0–1 years';
  const years = Math.round(months / 12);
  return years < 3 ? '1–2 years' : years < 6 ? '3–5 years' : '5+ years';
}

function safeLink(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.toString() : '';
  } catch { return ''; }
}

function plainText(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
}

function normalize(job, index) {
  const description = String(job.job_description || '');
  const haystack = `${job.job_title || ''} ${description}`.toLowerCase();
  const matchedSkills = SKILL_TERMS.filter(skill => haystack.includes(skill.toLowerCase()));
  return {
    id: job.job_id || `live-${index}`,
    title: job.job_title || 'Untitled role',
    company: job.employer_name || 'Employer not listed',
    loc: job.job_city || job.job_location || job.job_country || 'Location not listed',
    exp: experienceText(job),
    salary: salaryText(job),
    mode: job.job_is_remote ? 'Remote' : 'On-site',
    industry: 'Live listing',
    logo: (job.employer_name || 'J').slice(0, 1).toUpperCase(),
    color: '',
    skills: matchedSkills.slice(0, 5),
    description: description.slice(0, 1200),
    applyUrl: safeLink(job.job_apply_link || job.job_google_link || ''),
    postedAt: job.job_posted_at_datetime_utc || ''
  };
}

function normalizeRemotive(job, index) {
  const description = plainText(job.description);
  const tags = Array.isArray(job.tags) ? job.tags.map(String) : [];
  const haystack = `${job.title || ''} ${tags.join(' ')} ${description}`.toLowerCase();
  const matchedSkills = SKILL_TERMS.filter(skill => haystack.includes(skill.toLowerCase()));
  return {
    id: String(job.id || `remotive-${index}`), title: job.title || 'Untitled role',
    company: job.company_name || 'Employer not listed',
    loc: job.candidate_required_location || 'Worldwide', exp: job.seniority || 'Not specified',
    salary: job.salary || 'Salary not listed', mode: 'Remote', industry: job.category || 'Remote role',
    logo: (job.company_name || 'R').slice(0, 1).toUpperCase(), color: '',
    skills: [...new Set([...tags, ...matchedSkills])].slice(0, 8), description: description.slice(0, 1600),
    applyUrl: safeLink(job.url), postedAt: job.publication_date || '', source: 'Remotive'
  };
}

async function getRemotiveJobs(url) {
  if (!remotiveCache || remotiveCache.expiresAt <= Date.now()) {
    const response = await fetch('https://remotive.com/api/remote-jobs', { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`Remotive returned HTTP ${response.status}.`);
    const payload = await response.json();
    const records = Array.isArray(payload.jobs) ? payload.jobs : [];
    remotiveCache = { jobs: records.map(normalizeRemotive), fetchedAt: new Date().toISOString(), expiresAt: Date.now() + 8 * 60 * 60 * 1000 };
  }
  const query = (url.searchParams.get('query') || '').trim().toLowerCase().slice(0, 120);
  const where = (url.searchParams.get('location') || '').trim().toLowerCase().slice(0, 80);
  let records = remotiveCache.jobs;
  if (query) records = records.filter(j => `${j.title} ${j.company} ${j.industry} ${j.skills.join(' ')} ${j.description}`.toLowerCase().includes(query));
  if (where) records = records.filter(j => {
    const eligible = j.loc.toLowerCase();
    if (where === 'india' || ['bengaluru','hyderabad','mumbai','delhi ncr'].includes(where)) return /india|worldwide|anywhere|asia|apac/i.test(eligible);
    return eligible.includes(where);
  });
  records = records.slice(0, 100);
  const skillCounts = new Map();
  for (const job of records) for (const skill of job.skills) skillCounts.set(skill, (skillCounts.get(skill) || 0) + 1);
  const skillDemand = [...skillCounts].sort((a,b) => b[1] - a[1]).slice(0, 12).map(([name,count]) => ({ name, count, score: count }));
  const monthly = new Map();
  for (const job of remotiveCache.jobs) {
    const date = new Date(job.postedAt);
    if (Number.isNaN(date.valueOf())) continue;
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}`;
    monthly.set(key, (monthly.get(key) || 0) + 1);
  }
  const monthlyCounts = [...monthly].sort(([a],[b]) => a.localeCompare(b)).slice(-6).map(([month,count]) => ({ month, count }));
  const recentCount = remotiveCache.jobs.filter(job => {
    const date = new Date(job.postedAt);
    const age = Date.now() - date.valueOf();
    return !Number.isNaN(date.valueOf()) && age >= 0 && age <= 30 * 24 * 60 * 60 * 1000;
  }).length;
  const value = { source: 'Remotive', sourceUrl: 'https://remotive.com/remote-jobs', count: records.length, totalCount: remotiveCache.jobs.length, recentCount, uniqueSkillCount: skillCounts.size, jobs: records, skillDemand, monthlyCounts, fetchedAt: remotiveCache.fetchedAt, delayNote: 'Listings may be delayed by up to 24 hours.' };
  return value;
}

async function getLiveJobs(url) {
  if (!RAPIDAPI_KEY) return getRemotiveJobs(url);
  const query = (url.searchParams.get('query') || 'data analyst in India').trim().slice(0, 120);
  const where = (url.searchParams.get('location') || '').trim().slice(0, 80);
  const cacheKey = `${query.toLowerCase()}|${where.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const search = new URL('https://jsearch.p.rapidapi.com/search');
  search.searchParams.set('query', where ? `${query} in ${where}` : query);
  search.searchParams.set('country', 'in');
  search.searchParams.set('page', '1');
  search.searchParams.set('num_pages', '1');
  const response = await fetch(search, {
    headers: { 'X-RapidAPI-Key': RAPIDAPI_KEY, 'X-RapidAPI-Host': 'jsearch.p.rapidapi.com' },
    signal: AbortSignal.timeout(15000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) return { error: payload.message || payload.error?.message || `Job provider returned HTTP ${response.status}.` };
  const records = Array.isArray(payload.data) ? payload.data : [];
  const value = { source: 'JSearch', count: records.length, jobs: records.map(normalize), fetchedAt: new Date().toISOString() };
  cache.set(cacheKey, { value, expiresAt: Date.now() + 30 * 60 * 1000 });
  return value;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/api/health') return send(res, 200, { ok: true, liveConfigured: true, source: RAPIDAPI_KEY ? 'JSearch' : 'Remotive' });
  if (url.pathname === '/api/jobs') {
    try {
      const data = await getLiveJobs(url);
      return send(res, data.error ? 502 : 200, data);
    } catch (error) {
      return send(res, 502, { error: error.name === 'TimeoutError' ? 'The live jobs request timed out. Please retry.' : 'Could not reach the live jobs provider.' });
    }
  }
  const requested = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
  const file = path.resolve(ROOT, requested);
  if (!file.startsWith(ROOT + path.sep) && file !== path.join(ROOT, 'index.html')) return send(res, 403, { error: 'Forbidden' });
  fs.readFile(file, (error, content) => {
    if (error) return send(res, 404, { error: 'Not found' });
    const type = file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'application/octet-stream';
    send(res, 200, content, type);
  });
});

server.listen(PORT, () => console.log(`CareerScope listening on http://localhost:${PORT}`));

