require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;

// Admin password — change via ADMIN_PASSWORD env var
const ADMIN_PASS = process.env.ADMIN_PASSWORD || 'shopcheck2024';

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      max: 10,
    })
  : null;

if (pool) {
  pool.on('error', (err) => {
    console.error('Unexpected PostgreSQL pool error:', err.message);
  });
}

// ─── DATABASE INIT ────────────────────────────

async function initDB() {
  if (!pool) {
    console.warn('DATABASE_URL is not set — running without database.');
    return;
  }

  try {
    // Companies table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS companies (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        website VARCHAR(255),
        facebook VARCHAR(255),
        category VARCHAR(100),
        trust_score NUMERIC(3,1) DEFAULT 5.0,
        total_reports INTEGER DEFAULT 0,
        approved_reports INTEGER DEFAULT 0,
        status VARCHAR(40) DEFAULT 'active',
        is_blacklisted BOOLEAN DEFAULT FALSE,
        blacklist_reason TEXT,
        blacklisted_at TIMESTAMP,
        is_registered BOOLEAN DEFAULT FALSE,
        is_verified BOOLEAN DEFAULT FALSE,
        company_email VARCHAR(255),
        company_phone VARCHAR(100),
        company_password VARCHAR(255),
        registered_at TIMESTAMP,
        verified_at TIMESTAMP,
        is_demo BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Add company_password column if missing (for existing DBs)
    await pool.query(`ALTER TABLE companies ADD COLUMN IF NOT EXISTS company_password VARCHAR(255)`);

    // Reports table — the core of the platform
    await pool.query(`
      CREATE TABLE IF NOT EXISTS reports (
        id SERIAL PRIMARY KEY,
        company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
        company_name VARCHAR(255) NOT NULL,
        company_website VARCHAR(255),
        report_type VARCHAR(100) NOT NULL,
        description TEXT NOT NULL,
        order_date DATE,
        payment_method VARCHAR(100),
        amount NUMERIC(10,2),
        screenshots TEXT[],
        evidence_note TEXT,
        reporter_name VARCHAR(150) NOT NULL,
        reporter_email VARCHAR(200) NOT NULL,
        reporter_phone VARCHAR(100),
        status VARCHAR(40) DEFAULT 'pending',
        admin_notes TEXT,
        rejection_reason TEXT,
        severity INTEGER DEFAULT 3,
        is_demo BOOLEAN DEFAULT FALSE,
        published_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Company disputes — companies challenge reports
    await pool.query(`
      CREATE TABLE IF NOT EXISTS disputes (
        id SERIAL PRIMARY KEY,
        report_id INTEGER REFERENCES reports(id) ON DELETE CASCADE,
        company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,
        dispute_text TEXT NOT NULL,
        evidence_note TEXT,
        screenshots TEXT[],
        status VARCHAR(40) DEFAULT 'pending',
        admin_decision TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Add screenshots column to disputes if missing
    await pool.query(`ALTER TABLE disputes ADD COLUMN IF NOT EXISTS screenshots TEXT[]`);

    // Company registration requests
    await pool.query(`
      CREATE TABLE IF NOT EXISTS company_registrations (
        id SERIAL PRIMARY KEY,
        company_name VARCHAR(255) NOT NULL,
        company_website VARCHAR(255),
        contact_name VARCHAR(150) NOT NULL,
        contact_email VARCHAR(200) NOT NULL,
        contact_phone VARCHAR(100),
        contact_password VARCHAR(255),
        tax_id VARCHAR(100),
        description TEXT,
        status VARCHAR(40) DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Add contact_password column if missing
    await pool.query(`ALTER TABLE company_registrations ADD COLUMN IF NOT EXISTS contact_password VARCHAR(255)`);

    console.log('SHOPCHECK PostgreSQL tables ready.');
  } catch (err) {
    console.error('DB init error:', err.message);
  }
}

// ─── SEED DEMO DATA ───────────────────────────

async function seedDemoData() {
  if (!pool) return;
  try {
    const { rows } = await pool.query('SELECT COUNT(*)::int AS cnt FROM companies');
    if (rows[0].cnt > 0) return;
    console.log('Seeding demo data...');

    const companies = [
      { name:'სმარტ დილი (სადემო)', website:'smartdeal-demo.ge', facebook:'facebook.com/smartdeal.demo', category:'ონლაინ მაღაზიები', trust_score:2.1, total_reports:4, approved_reports:3, is_blacklisted:true, blacklist_reason:'3+ დადასტურებული საჩივარი', is_demo:true },
      { name:'ტექნოპლუსი (სადემო)', website:'technoplus-demo.ge', facebook:'facebook.com/technoplus.demo', category:'ტექნიკა და ელექტრონიკა', trust_score:4.5, total_reports:1, approved_reports:0, is_registered:true, is_verified:true, company_email:'info@technoplus-demo.ge', company_password:'demo123', is_demo:true },
      { name:'კომფორტ ჰაუსი (სადემო)', website:'comforthouse-demo.ge', category:'ავეჯი და სახლის ნივთები', trust_score:2.8, total_reports:3, approved_reports:2, is_demo:true },
      { name:'მასტერ ბილდ (სადემო)', category:'სამშენებლო და სარემონტო', trust_score:1.5, total_reports:5, approved_reports:4, is_blacklisted:true, blacklist_reason:'მრავალჯერადი თაღლითობის საჩივრები', is_demo:true },
      { name:'სტილ ჰაბი (სადემო)', website:'stylehub-demo.ge', facebook:'facebook.com/stylehub.demo', category:'ტანსაცმელი და ფეხსაცმელი', trust_score:3.5, total_reports:2, approved_reports:1, is_registered:true, is_demo:true },
      { name:'გემოს სახლი (სადემო)', website:'gemossakhli-demo.ge', category:'რესტორნები და კვება', trust_score:4.8, total_reports:0, approved_reports:0, is_registered:true, is_verified:true, company_email:'info@gemossakhli-demo.ge', company_password:'demo123', is_demo:true },
    ];

    for (const c of companies) {
      await pool.query(
        `INSERT INTO companies (name,website,facebook,category,trust_score,total_reports,approved_reports,is_blacklisted,blacklist_reason,is_registered,is_verified,company_email,company_password,is_demo,blacklisted_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [c.name, c.website||null, c.facebook||null, c.category||null, c.trust_score, c.total_reports, c.approved_reports,
         c.is_blacklisted||false, c.blacklist_reason||null, c.is_registered||false, c.is_verified||false,
         c.company_email||null, c.company_password||null, c.is_demo,
         c.is_blacklisted ? new Date() : null]
      );
    }

    // Demo reports
    const reports = [
      { company_id:1, company_name:'სმარტ დილი (სადემო)', company_website:'smartdeal-demo.ge', report_type:'არასწორი პროდუქტი', description:'შევუკვეთე Samsung Galaxy S24, მაგრამ სულ სხვა ტელეფონი გამომიგზავნეს — რაღაც ჩინური კოპია. თანხის დაბრუნებას 3 კვირაა ვერ ვახერხებ, ტელეფონზე აღარ პასუხობენ.', amount:1200, severity:5, reporter_name:'გიორგი მ.', reporter_email:'demo@shopcheck.ge', status:'approved', published_at:new Date(Date.now() - 86400000*2) },
      { company_id:1, company_name:'სმარტ დილი (სადემო)', company_website:'smartdeal-demo.ge', report_type:'თანხის დაბრუნება', description:'პროდუქტი არ შეესაბამებოდა აღწერას. დავუკავშირდი, დაპირდნენ თანხას დაგიბრუნებთო, მაგრამ უკვე 1 თვეა ვერაფერს ვაკეთებ.', amount:450, severity:4, reporter_name:'ანა კ.', reporter_email:'demo2@shopcheck.ge', status:'approved', published_at:new Date(Date.now() - 86400000*5) },
      { company_id:1, company_name:'სმარტ დილი (სადემო)', company_website:'smartdeal-demo.ge', report_type:'მოტყუება', description:'საიტზე ფასდაკლება ეწერა 70%, მაგრამ რეალური ფასი იგივე იყო რაც ადრე. კლასიკური ფეიკ ფასდაკლება.', severity:3, reporter_name:'ნიკა ბ.', reporter_email:'demo3@shopcheck.ge', status:'approved', published_at:new Date(Date.now() - 86400000*8) },
      { company_id:3, company_name:'კომფორტ ჰაუსი (სადემო)', company_website:'comforthouse-demo.ge', report_type:'დაზიანებული პროდუქტი', description:'ავეჯი დაზიანებული მოვიდა. დივნის ხის ჩარჩო გატეხილი იყო. უკან წაღებაზე ამბობენ რომ ტრანსპორტირების დროს დაზიანდა და ჩვენი პასუხისმგებლობა არ არისო.', amount:2800, severity:4, reporter_name:'ნატო ს.', reporter_email:'demo4@shopcheck.ge', status:'approved', published_at:new Date(Date.now() - 86400000*3) },
      { company_id:3, company_name:'კომფორტ ჰაუსი (სადემო)', company_website:'comforthouse-demo.ge', report_type:'მომსახურება არ შესრულდა', description:'შევუკვეთე საძინებლის კომპლექტი, მიწოდების ვადა 2 კვირა იყო, უკვე 6 კვირაა ველოდები.', amount:3500, severity:3, reporter_name:'მაია კ.', reporter_email:'demo5@shopcheck.ge', status:'approved', published_at:new Date(Date.now() - 86400000*10) },
      { company_id:4, company_name:'მასტერ ბილდ (სადემო)', report_type:'მომსახურება არ შესრულდა', description:'ბინის რემონტი დაიწყეს, წინასწარ აიღეს 3500 ლარი, ნახევარი სამუშაო გააკეთეს და მეტი არ მოვიდნენ. ტელეფონს აღარ პასუხობენ.', amount:3500, severity:5, reporter_name:'ოთარ კ.', reporter_email:'demo6@shopcheck.ge', status:'approved', published_at:new Date(Date.now() - 86400000*1) },
      { company_id:4, company_name:'მასტერ ბილდ (სადემო)', report_type:'მოტყუება', description:'ხელშეკრულებაში ერთი ფასი ეწერა, მუშაობის პროცესში ბევრი "დამატებითი ხარჯი" გამოჩნდა. საბოლოო ფასი თავდაპირველის თითქმის ორმაგი გახდა.', amount:7000, severity:5, reporter_name:'ნუგზარ ი.', reporter_email:'demo7@shopcheck.ge', status:'approved', published_at:new Date(Date.now() - 86400000*4) },
      { company_id:4, company_name:'მასტერ ბილდ (სადემო)', report_type:'მომსახურება არ შესრულდა', description:'სააბაზანოს რემონტი უნდა გაეკეთებინათ 1 კვირაში, 2 თვე გაგრძელდა. ხარისხი საშინელია — ფილები ცვივა.', amount:2000, severity:4, reporter_name:'ირინა პ.', reporter_email:'demo8@shopcheck.ge', status:'approved', published_at:new Date(Date.now() - 86400000*7) },
      { company_id:5, company_name:'სტილ ჰაბი (სადემო)', company_website:'stylehub-demo.ge', report_type:'არასწორი პროდუქტი', description:'ფეხსაცმელი Facebook-ით შევუკვეთე, ფერი სრულიად განსხვავდებოდა ფოტოსგან. უბრუნებენ მაგრამ მიწოდების თანხას არ ანაზღაურებენ.', amount:180, severity:2, reporter_name:'ეკა რ.', reporter_email:'demo9@shopcheck.ge', status:'approved', published_at:new Date(Date.now() - 86400000*12) },
      // Pending reports (not yet approved)
      { company_id:2, company_name:'ტექნოპლუსი (სადემო)', company_website:'technoplus-demo.ge', report_type:'დაზიანებული პროდუქტი', description:'ლეპტოპის ეკრანი გახსნისთანავე დაბზარული იყო.', amount:2200, severity:3, reporter_name:'დავით შ.', reporter_email:'demo10@shopcheck.ge', status:'pending' },
      { company_id:null, company_name:'უცნობი მაღაზია Facebook-ზე', report_type:'მოტყუება', description:'Facebook მაღაზიამ თანხა წინასწარ ჩამირიცხინა და შემდეგ პროფილი წაშალა.', amount:350, severity:5, reporter_name:'სალომე დ.', reporter_email:'demo11@shopcheck.ge', status:'pending' },
    ];

    for (const r of reports) {
      await pool.query(
        `INSERT INTO reports (company_id,company_name,company_website,report_type,description,amount,severity,reporter_name,reporter_email,status,published_at,is_demo)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE)`,
        [r.company_id||null, r.company_name, r.company_website||null, r.report_type, r.description, r.amount||null, r.severity, r.reporter_name, r.reporter_email, r.status, r.published_at||null]
      );
    }

    // Demo dispute
    await pool.query(`ALTER TABLE disputes ADD COLUMN IF NOT EXISTS is_demo BOOLEAN DEFAULT FALSE`);
    await pool.query(
      `INSERT INTO disputes (report_id,company_id,dispute_text,evidence_note,status,is_demo)
       VALUES (9,5,$1,$2,'pending',TRUE)`,
      ['ეს არასწორი ინფორმაციაა. მომხმარებელს შევთავაზეთ პროდუქტის შეცვლა ან თანხის სრულად დაბრუნება. მომხმარებელმა არჩია შეცვლა და ახალი პროდუქტი გავუგზავნეთ.', 'გვაქვს მიმოწერის სკრინშოტები და ახალი მიწოდების ქვითარი.']
    );

    console.log('Demo data seeded successfully.');
  } catch (err) {
    console.error('Seed error:', err.message);
  }
}

// ─── HELPER: recalculate company score ────────

function calculateTrustScore(approvedReports, severity) {
  if (approvedReports === 0) return 5.0;
  const baseDeduction = approvedReports * 0.6;
  const severityPenalty = (severity || 3) * 0.1;
  const score = Math.max(0.5, 5.0 - baseDeduction - severityPenalty);
  return Math.round(score * 10) / 10;
}

async function recalcCompanyScore(companyId) {
  if (!pool || !companyId) return;
  const res = await pool.query(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status='approved')::int AS approved, COALESCE(AVG(severity),3) AS avg_sev FROM reports WHERE company_id=$1`,
    [companyId]
  );
  const { total, approved, avg_sev } = res.rows[0];
  const score = calculateTrustScore(approved, avg_sev);
  const shouldBlacklist = approved >= 3;
  await pool.query(
    `UPDATE companies SET trust_score=$1, total_reports=$2, approved_reports=$3, is_blacklisted=$4, blacklist_reason=$5, blacklisted_at=$6 WHERE id=$7`,
    [score, total, approved,
     shouldBlacklist, shouldBlacklist ? '3+ დადასტურებული საჩივარი — ავტომატური შავი სია' : null,
     shouldBlacklist ? new Date() : null,
     companyId]
  );
}

// ─── SIMPLE ADMIN AUTH MIDDLEWARE ──────────────

function adminAuth(req, res, next) {
  const pass = req.headers['x-admin-password'] || req.query.admin_password;
  if (pass !== ADMIN_PASS) return res.status(401).json({ error: 'ადმინის პაროლი არასწორია' });
  next();
}

// ─── ROUTES ───────────────────────────────────

app.get('/health', async (req, res) => {
  try {
    if (pool) await pool.query('SELECT 1');
    res.json({ status: 'ok', database: pool ? 'connected' : 'not_configured' });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// ── PUBLIC: Get published reports (approved only) ──
app.get('/api/reports', async (req, res) => {
  if (!pool) return res.json({ data: [] });
  try {
    const { company_id, status } = req.query;
    let q = 'SELECT * FROM reports WHERE 1=1';
    const params = [];
    if (status === 'pending' || status === 'rejected') {
      return res.json({ data: [] });
    }
    q += ` AND status='approved'`;
    if (company_id) {
      params.push(Number(company_id));
      q += ` AND company_id=$${params.length}`;
    }
    q += ' ORDER BY published_at DESC, created_at DESC';
    const result = await pool.query(q, params);
    res.json({ data: result.rows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUBLIC: Submit a report (no auth required) ──
app.post('/api/reports', async (req, res) => {
  const { company_name, company_website, report_type, description, order_date, payment_method, amount, screenshots, evidence_note, reporter_name, reporter_email, reporter_phone } = req.body;
  if (!company_name?.trim() || !report_type?.trim() || !description?.trim() || !reporter_name?.trim() || !reporter_email?.trim()) {
    return res.status(400).json({ error: 'სავალდებულო ველები: კომპანიის სახელი, საჩივრის ტიპი, აღწერა, სახელი, ელ-ფოსტა' });
  }
  if (!pool) return res.status(503).json({ error: 'Database not connected' });
  try {
    // Validate screenshots — max 3, each must be a data URL
    let validScreenshots = null;
    if (screenshots && Array.isArray(screenshots) && screenshots.length > 0) {
      validScreenshots = screenshots.slice(0, 3).filter(s => typeof s === 'string' && s.startsWith('data:image/'));
    }

    // Try to find or create the company
    let companyId = null;
    const existing = await pool.query('SELECT id FROM companies WHERE LOWER(name)=LOWER($1) LIMIT 1', [company_name.trim()]);
    if (existing.rows.length > 0) {
      companyId = existing.rows[0].id;
    } else {
      const ins = await pool.query(
        'INSERT INTO companies (name,website,facebook) VALUES ($1,$2,$3) RETURNING id',
        [company_name.trim(), company_website?.trim()||null, null]
      );
      companyId = ins.rows[0].id;
    }

    const result = await pool.query(
      `INSERT INTO reports (company_id,company_name,company_website,report_type,description,order_date,payment_method,amount,screenshots,evidence_note,reporter_name,reporter_email,reporter_phone,status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'pending') RETURNING *`,
      [companyId, company_name.trim(), company_website?.trim()||null, report_type.trim(), description.trim(), order_date||null, payment_method?.trim()||null, amount||null, validScreenshots, evidence_note?.trim()||null, reporter_name.trim(), reporter_email.trim(), reporter_phone?.trim()||null]
    );
    res.status(201).json({ data: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'რეპორტის გაგზავნა ვერ მოხერხდა' });
  }
});

// ── PUBLIC: Get companies ──
app.get('/api/companies', async (req, res) => {
  if (!pool) return res.json({ data: [] });
  try {
    const { q, blacklisted } = req.query;
    let query = 'SELECT * FROM companies WHERE 1=1';
    const params = [];
    if (q?.trim()) {
      params.push(`%${q.trim()}%`);
      query += ` AND (name ILIKE $${params.length} OR COALESCE(website,'') ILIKE $${params.length})`;
    }
    if (blacklisted === 'true') query += ` AND is_blacklisted=TRUE`;
    query += ' ORDER BY is_blacklisted DESC, approved_reports DESC, created_at DESC';
    const result = await pool.query(query, params);
    res.json({ data: result.rows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUBLIC: Get single company + its approved reports ──
app.get('/api/companies/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!pool || !Number.isInteger(id)) return res.status(400).json({ error: 'Invalid id' });
  try {
    const compRes = await pool.query('SELECT * FROM companies WHERE id=$1', [id]);
    if (compRes.rows.length === 0) return res.status(404).json({ error: 'Company not found' });
    const reportsRes = await pool.query("SELECT * FROM reports WHERE company_id=$1 AND status='approved' ORDER BY published_at DESC", [id]);
    const disputesRes = await pool.query('SELECT d.*,r.report_type,r.reporter_name FROM disputes d JOIN reports r ON r.id=d.report_id WHERE d.company_id=$1 ORDER BY d.created_at DESC', [id]);
    res.json({ company: compRes.rows[0], reports: reportsRes.rows, disputes: disputesRes.rows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUBLIC: Stats ──
app.get('/api/stats', async (req, res) => {
  if (!pool) return res.json({ companies:0, reports:0, published:0, blacklisted:0 });
  try {
    const c = await pool.query('SELECT COUNT(*)::int AS n FROM companies');
    const r = await pool.query('SELECT COUNT(*)::int AS n FROM reports');
    const p = await pool.query("SELECT COUNT(*)::int AS n FROM reports WHERE status='approved'");
    const b = await pool.query('SELECT COUNT(*)::int AS n FROM companies WHERE is_blacklisted=TRUE');
    res.json({ companies:c.rows[0].n, reports:r.rows[0].n, published:p.rows[0].n, blacklisted:b.rows[0].n });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUBLIC: Company submits dispute (requires company auth) ──
app.post('/api/disputes', async (req, res) => {
  const { report_id, company_id, dispute_text, evidence_note, screenshots } = req.body;
  if (!report_id || !company_id || !dispute_text?.trim()) return res.status(400).json({ error: 'აუცილებელი ველებია: report_id, company_id, dispute_text' });
  if (!pool) return res.status(503).json({ error: 'Database not connected' });
  try {
    // Company must be registered and verified
    const comp = await pool.query('SELECT is_registered,is_verified FROM companies WHERE id=$1', [company_id]);
    if (comp.rows.length === 0) return res.status(404).json({ error: 'კომპანია ვერ მოიძებნა' });
    if (!comp.rows[0].is_registered) return res.status(403).json({ error: 'გასაჩივრებისთვის საჭიროა კომპანიის რეგისტრაცია და ვერიფიკაცია' });
    if (!comp.rows[0].is_verified) return res.status(403).json({ error: 'გასაჩივრებისთვის საჭიროა კომპანიის ვერიფიკაცია' });

    // Check the report actually belongs to this company
    const reportCheck = await pool.query('SELECT company_id FROM reports WHERE id=$1', [report_id]);
    if (reportCheck.rows.length === 0) return res.status(404).json({ error: 'რეპორტი ვერ მოიძებნა' });
    if (reportCheck.rows[0].company_id !== company_id) return res.status(403).json({ error: 'ეს რეპორტი თქვენს კომპანიას არ ეხება' });

    // Check if already disputed
    const existingDispute = await pool.query('SELECT id FROM disputes WHERE report_id=$1 AND company_id=$2', [report_id, company_id]);
    if (existingDispute.rows.length > 0) return res.status(400).json({ error: 'ეს რეპორტი უკვე გასაჩივრებულია' });

    let validScreenshots = null;
    if (screenshots && Array.isArray(screenshots) && screenshots.length > 0) {
      validScreenshots = screenshots.slice(0, 3).filter(s => typeof s === 'string' && s.startsWith('data:image/'));
    }

    const result = await pool.query(
      `INSERT INTO disputes (report_id,company_id,dispute_text,evidence_note,screenshots,status) VALUES ($1,$2,$3,$4,$5,'pending') RETURNING *`,
      [report_id, company_id, dispute_text.trim(), evidence_note?.trim()||null, validScreenshots]
    );
    res.status(201).json({ data: result.rows[0] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUBLIC: Company registration request ──
app.post('/api/company-register', async (req, res) => {
  const { company_name, company_website, contact_name, contact_email, contact_phone, contact_password, tax_id, description } = req.body;
  if (!company_name?.trim() || !contact_name?.trim() || !contact_email?.trim() || !contact_password?.trim()) {
    return res.status(400).json({ error: 'სავალდებულო ველები: კომპანიის სახელი, საკონტაქტო სახელი, ელ-ფოსტა, პაროლი' });
  }
  if (contact_password.trim().length < 6) {
    return res.status(400).json({ error: 'პაროლი მინიმუმ 6 სიმბოლო უნდა იყოს' });
  }
  if (!pool) return res.status(503).json({ error: 'Database not connected' });
  try {
    const result = await pool.query(
      `INSERT INTO company_registrations (company_name,company_website,contact_name,contact_email,contact_phone,contact_password,tax_id,description) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [company_name.trim(), company_website?.trim()||null, contact_name.trim(), contact_email.trim(), contact_phone?.trim()||null, contact_password.trim(), tax_id?.trim()||null, description?.trim()||null]
    );
    res.status(201).json({ data: result.rows[0] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUBLIC: Company login ──
app.post('/api/company/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email?.trim() || !password?.trim()) return res.status(400).json({ error: 'ელ-ფოსტა და პაროლი სავალდებულოა' });
  if (!pool) return res.status(503).json({ error: 'Database not connected' });
  try {
    const result = await pool.query(
      'SELECT id,name,website,company_email,is_verified,is_blacklisted,trust_score,approved_reports FROM companies WHERE company_email=LOWER($1) AND company_password=$2 AND is_registered=TRUE',
      [email.trim().toLowerCase(), password.trim()]
    );
    if (result.rows.length === 0) return res.status(401).json({ error: 'ელ-ფოსტა ან პაროლი არასწორია, ან კომპანია არ არის რეგისტრირებული' });
    const company = result.rows[0];
    if (!company.is_verified) return res.status(403).json({ error: 'თქვენი კომპანია ჯერ არ არის ვერიფიცირებული. გთხოვთ მოიცადოთ ადმინის დადასტურება.' });
    res.json({ success: true, company });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUBLIC: Company get own reports ──
app.get('/api/company/:id/reports', async (req, res) => {
  const id = Number(req.params.id);
  if (!pool || !Number.isInteger(id)) return res.status(400).json({ error: 'Invalid id' });
  try {
    const reports = await pool.query(
      "SELECT r.*, (SELECT COUNT(*)::int FROM disputes d WHERE d.report_id=r.id AND d.company_id=$1) AS dispute_count FROM reports r WHERE r.company_id=$1 AND r.status='approved' ORDER BY r.published_at DESC",
      [id]
    );
    const disputes = await pool.query(
      'SELECT d.*,r.report_type,r.company_name FROM disputes d JOIN reports r ON r.id=d.report_id WHERE d.company_id=$1 ORDER BY d.created_at DESC',
      [id]
    );
    res.json({ reports: reports.rows, disputes: disputes.rows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ═══ ADMIN ROUTES ═══════════════════════════════

// Admin: get all reports (including pending/rejected)
app.get('/api/admin/reports', adminAuth, async (req, res) => {
  if (!pool) return res.json({ data: [] });
  try {
    const { status } = req.query;
    let q = 'SELECT * FROM reports';
    const params = [];
    if (status) { params.push(status); q += ` WHERE status=$1`; }
    q += ' ORDER BY created_at DESC';
    const result = await pool.query(q, params);
    res.json({ data: result.rows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Admin: approve a report
app.post('/api/admin/reports/:id/approve', adminAuth, async (req, res) => {
  const id = Number(req.params.id);
  const { admin_notes, severity } = req.body;
  if (!pool) return res.status(503).json({ error: 'DB not connected' });
  try {
    const result = await pool.query(
      `UPDATE reports SET status='approved', published_at=NOW(), admin_notes=$2, severity=COALESCE($3,severity) WHERE id=$1 AND status='pending' RETURNING *`,
      [id, admin_notes||null, severity||null]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Report not found or already processed' });
    if (result.rows[0].company_id) await recalcCompanyScore(result.rows[0].company_id);
    res.json({ data: result.rows[0] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Admin: reject a report
app.post('/api/admin/reports/:id/reject', adminAuth, async (req, res) => {
  const id = Number(req.params.id);
  const { rejection_reason } = req.body;
  if (!pool) return res.status(503).json({ error: 'DB not connected' });
  try {
    const result = await pool.query(
      `UPDATE reports SET status='rejected', rejection_reason=$2 WHERE id=$1 AND status='pending' RETURNING *`,
      [id, rejection_reason||null]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Report not found or already processed' });
    res.json({ data: result.rows[0] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Admin: blacklist/unblacklist a company
app.post('/api/admin/companies/:id/blacklist', adminAuth, async (req, res) => {
  const id = Number(req.params.id);
  const { blacklist, reason } = req.body;
  if (!pool) return res.status(503).json({ error: 'DB not connected' });
  try {
    const result = await pool.query(
      `UPDATE companies SET is_blacklisted=$2, blacklist_reason=$3, blacklisted_at=$4 WHERE id=$1 RETURNING *`,
      [id, !!blacklist, reason||null, blacklist ? new Date() : null]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Company not found' });
    res.json({ data: result.rows[0] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Admin: verify login
app.post('/api/admin/login', (req, res) => {
  const { password } = req.body;
  if (password === ADMIN_PASS) return res.json({ success: true });
  res.status(401).json({ error: 'არასწორი პაროლი' });
});

// Admin: get pending disputes
app.get('/api/admin/disputes', adminAuth, async (req, res) => {
  if (!pool) return res.json({ data: [] });
  try {
    const result = await pool.query('SELECT d.*,r.company_name,r.report_type,r.description AS report_desc,c.name AS comp_name FROM disputes d LEFT JOIN reports r ON r.id=d.report_id LEFT JOIN companies c ON c.id=d.company_id ORDER BY d.created_at DESC');
    res.json({ data: result.rows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Admin: get company registrations
app.get('/api/admin/registrations', adminAuth, async (req, res) => {
  if (!pool) return res.json({ data: [] });
  try {
    const result = await pool.query('SELECT * FROM company_registrations ORDER BY created_at DESC');
    res.json({ data: result.rows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Admin: approve company registration — creates/updates company with password
app.post('/api/admin/registrations/:id/approve', adminAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!pool) return res.status(503).json({ error: 'DB not connected' });
  try {
    const reg = await pool.query('SELECT * FROM company_registrations WHERE id=$1', [id]);
    if (reg.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    const r = reg.rows[0];
    // Find or create company
    let comp = await pool.query('SELECT id FROM companies WHERE LOWER(name)=LOWER($1) LIMIT 1', [r.company_name]);
    let compId;
    if (comp.rows.length > 0) {
      compId = comp.rows[0].id;
      await pool.query('UPDATE companies SET is_registered=TRUE, is_verified=TRUE, company_email=LOWER($2), company_phone=$3, company_password=$4, registered_at=NOW(), verified_at=NOW() WHERE id=$1',
        [compId, r.contact_email, r.contact_phone, r.contact_password]);
    } else {
      const ins = await pool.query(
        'INSERT INTO companies (name,website,is_registered,is_verified,company_email,company_phone,company_password,registered_at,verified_at) VALUES ($1,$2,TRUE,TRUE,LOWER($3),$4,$5,NOW(),NOW()) RETURNING id',
        [r.company_name, r.company_website, r.contact_email, r.contact_phone, r.contact_password]);
      compId = ins.rows[0].id;
    }
    await pool.query("UPDATE company_registrations SET status='approved' WHERE id=$1", [id]);
    res.json({ success: true, company_id: compId });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', async () => {
  console.log(`SHOPCHECK.GE server running on port ${PORT}`);
  await initDB();
  await seedDemoData();
});
