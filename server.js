require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json({ limit: '1mb' }));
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

async function initDB() {
  if (!pool) {
    console.warn('DATABASE_URL is not set — running without database.');
    return;
  }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS businesses (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        category VARCHAR(100) NOT NULL,
        website VARCHAR(255),
        phone VARCHAR(100),
        facebook VARCHAR(255),
        instagram VARCHAR(255),
        address VARCHAR(255),
        description TEXT,
        verification_level VARCHAR(50) DEFAULT 'unverified',
        verified BOOLEAN DEFAULT FALSE,
        trust_score NUMERIC(3,1) DEFAULT 0.0,
        reviews_count INTEGER DEFAULT 0,
        complaints_count INTEGER DEFAULT 0,
        is_demo BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    const colsToAdd = [
      "ADD COLUMN IF NOT EXISTS facebook VARCHAR(255)",
      "ADD COLUMN IF NOT EXISTS instagram VARCHAR(255)",
      "ADD COLUMN IF NOT EXISTS address VARCHAR(255)",
      "ADD COLUMN IF NOT EXISTS complaints_count INTEGER DEFAULT 0",
      "ADD COLUMN IF NOT EXISTS is_demo BOOLEAN DEFAULT FALSE",
    ];
    for (const col of colsToAdd) {
      await pool.query(`ALTER TABLE businesses ${col}`);
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS reviews (
        id SERIAL PRIMARY KEY,
        business_id INTEGER REFERENCES businesses(id) ON DELETE CASCADE,
        author_name VARCHAR(150) NOT NULL,
        experience_type VARCHAR(50) DEFAULT 'purchase',
        rating INTEGER CHECK (rating >= 1 AND rating <= 5),
        comment TEXT,
        company_reply TEXT,
        is_demo BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await pool.query(`ALTER TABLE reviews ADD COLUMN IF NOT EXISTS is_demo BOOLEAN DEFAULT FALSE`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS verification_requests (
        id SERIAL PRIMARY KEY,
        business_id INTEGER REFERENCES businesses(id) ON DELETE CASCADE,
        contact_name VARCHAR(150) NOT NULL,
        contact_email VARCHAR(200) NOT NULL,
        tax_or_reg_info VARCHAR(200),
        notes TEXT,
        status VARCHAR(40) DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS complaints (
        id SERIAL PRIMARY KEY,
        business_id INTEGER REFERENCES businesses(id) ON DELETE CASCADE,
        business_name VARCHAR(255),
        complaint_type VARCHAR(100) NOT NULL,
        order_date DATE,
        payment_method VARCHAR(100),
        amount NUMERIC(10,2),
        description TEXT NOT NULL,
        evidence_note TEXT,
        contact_name VARCHAR(150) NOT NULL,
        contact_email VARCHAR(200) NOT NULL,
        contact_phone VARCHAR(100),
        status VARCHAR(40) DEFAULT 'received',
        admin_notes TEXT,
        company_response TEXT,
        is_demo BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    console.log('SHOPCHECK PostgreSQL tables ready.');
  } catch (err) {
    console.error('DB init error:', err.message);
  }
}

async function seedDemoData() {
  if (!pool) return;
  try {
    const { rows } = await pool.query('SELECT COUNT(*)::int AS cnt FROM businesses');
    if (rows[0].cnt > 0) return;
    console.log('Seeding demo data...');

    const companies = [
      { name: 'ტექნოპლუსი (სადემო)', category: 'ტექნიკა და ელექტრონიკა', website: 'technoplus-demo.ge', phone: '+995 555 100 100', facebook: 'facebook.com/technoplus.demo', address: 'თბილისი, რუსთაველის გამზ. 12 (სადემო)', description: 'სადემონსტრაციო — ონლაინ ტექნიკის მაღაზია. ტელეფონები, ლეპტოპები, აქსესუარები. სწრაფი მიწოდება თბილისში.', verified: true, trust_score: 4.5, reviews_count: 5 },
      { name: 'გემოს სახლი (სადემო)', category: 'რესტორნები და კვება', website: 'gemossakhli-demo.ge', phone: '+995 555 200 200', address: 'თბილისი, აღმაშენებლის ხეივანი 15 (სადემო)', description: 'სადემონსტრაციო — ქართული სამზარეულო. ხინკალი, ხაჭაპური, მწვადი. მიტანის სერვისი.', verified: true, trust_score: 4.2, reviews_count: 4 },
      { name: 'სტილ ჰაბი (სადემო)', category: 'ტანსაცმელი და ფეხსაცმელი', website: 'stylehub-demo.ge', facebook: 'facebook.com/stylehub.demo', instagram: 'instagram.com/stylehub.demo', description: 'სადემონსტრაციო — ონლაინ ტანსაცმლის მაღაზია. ბრენდული ტანსაცმელი Facebook-ით.', verified: false, trust_score: 3.8, reviews_count: 3 },
      { name: 'ავტოპროფი (სადემო)', category: 'ავტომობილები და ავტოსერვისები', phone: '+995 555 400 400', address: 'თბილისი, ვაჟა-ფშაველას გამზ. 71 (სადემო)', description: 'სადემონსტრაციო — ავტოსერვისი და ტექნიკური მომსახურება. ძრავი, საბურავები, ზეთის შეცვლა.', verified: true, trust_score: 4.7, reviews_count: 4 },
      { name: 'კომფორტ ჰაუსი (სადემო)', category: 'ავეჯი და სახლის ნივთები', website: 'comforthouse-demo.ge', description: 'სადემონსტრაციო — ავეჯის ონლაინ მაღაზია. რბილი ავეჯი, საძინებელი, სამზარეულო.', verified: false, trust_score: 2.1, reviews_count: 3 },
      { name: 'სმაილ კლინიკი (სადემო)', category: 'კლინიკები', website: 'smileclinic-demo.ge', phone: '+995 555 600 600', address: 'თბილისი, ჭავჭავაძის გამზ. 22 (სადემო)', description: 'სადემონსტრაციო — სტომატოლოგიური კლინიკა. იმპლანტაცია, ორთოდონტია, ესთეტიკური სტომატოლოგია.', verified: true, trust_score: 4.9, reviews_count: 5 },
      { name: 'ბიუთი ლაბ (სადემო)', category: 'სილამაზის სალონები', instagram: 'instagram.com/beautylab.demo', phone: '+995 555 700 700', description: 'სადემონსტრაციო — სილამაზის სალონი. თმის შეჭრა, მანიკური, მაკიაჟი.', verified: false, trust_score: 3.5, reviews_count: 2 },
      { name: 'მასტერ ბილდ (სადემო)', category: 'სამშენებლო და სარემონტო', phone: '+995 555 800 800', description: 'სადემონსტრაციო — სამშენებლო კომპანია. ბინების რემონტი, მშენებლობა.', verified: false, trust_score: 1.8, reviews_count: 3 },
      { name: 'კოსმო შოპი (სადემო)', category: 'კოსმეტიკა', website: 'cosmoshop-demo.ge', facebook: 'facebook.com/cosmoshop.demo', description: 'სადემონსტრაციო — კოსმეტიკის ონლაინ მაღაზია. ბრენდული პარფიუმერია და კანის მოვლა.', verified: true, trust_score: 4.0, reviews_count: 3 },
      { name: 'სმარტ დილი (სადემო)', category: 'ონლაინ მაღაზიები', website: 'smartdeal-demo.ge', facebook: 'facebook.com/smartdeal.demo', description: 'სადემონსტრაციო — მულტიკატეგორიული ონლაინ მაღაზია. ტექნიკა, ტანსაცმელი, აქსესუარები.', verified: false, trust_score: 2.5, reviews_count: 3 },
      { name: 'ფარმა პლუსი (სადემო)', category: 'სხვა', website: 'farmaplus-demo.ge', phone: '+995 555 110 110', description: 'სადემონსტრაციო — ონლაინ აფთიაქი. მედიკამენტები, ვიტამინები, ჰიგიენის საშუალებები.', verified: true, trust_score: 4.3, reviews_count: 3 },
      { name: 'ტურისტ ჰაბი (სადემო)', category: 'სასტუმროები და ტურიზმი', website: 'touristhub-demo.ge', phone: '+995 555 120 120', address: 'ბათუმი, მელიქიშვილის 5 (სადემო)', description: 'სადემონსტრაციო — სასტუმრო და ტურისტული მომსახურება ბათუმში.', verified: false, trust_score: 3.2, reviews_count: 2 },
    ];

    for (const c of companies) {
      await pool.query(
        `INSERT INTO businesses (name,category,website,phone,facebook,instagram,address,description,verified,verification_level,trust_score,reviews_count,is_demo)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,TRUE)`,
        [c.name, c.category, c.website||null, c.phone||null, c.facebook||null, c.instagram||null, c.address||null, c.description, c.verified, c.verified?'verified':'unverified', c.trust_score, c.reviews_count]
      );
    }

    const reviews = [
      { bid:1, author:'გიორგი მ.', rating:5, exp:'purchase', comment:'შევუკვეთე ტელეფონი, მეორე დღეს მივიღე. შეფუთვა იდეალური იყო.' },
      { bid:1, author:'ანა კ.', rating:4, exp:'delivery', comment:'მიწოდება ცოტა დაგვიანდა, მაგრამ პროდუქტი ხარისხიანი იყო.' },
      { bid:1, author:'ნიკა ბ.', rating:5, exp:'purchase', comment:'ფასები კონკურენტუნარიანია. უკვე მესამედ ვყიდულობ.' },
      { bid:1, author:'მარიამ ლ.', rating:4, exp:'support', comment:'გარანტიით დაბრუნება უპრობლემოდ მოხდა.' },
      { bid:1, author:'დავით შ.', rating:5, exp:'purchase', comment:'ლეპტოპი შევიძინე, ძალიან კმაყოფილი ვარ.' },
      { bid:2, author:'თამარ ჯ.', rating:5, exp:'service', comment:'ხინკალი საუკეთესოა! მომსახურებაც შესანიშნავი.' },
      { bid:2, author:'ლევან გ.', rating:4, exp:'delivery', comment:'მიტანა სწრაფი იყო, ხაჭაპური ცხელი მოვიდა.' },
      { bid:2, author:'ნინო წ.', rating:3, exp:'service', comment:'საჭმელი კარგია, მაგრამ მომსახურება ნელია.' },
      { bid:2, author:'ზურა ხ.', rating:5, exp:'service', comment:'ოჯახით ვსადილობთ ხოლმე, ყოველთვის კმაყოფილი ვრჩებით.' },
      { bid:3, author:'ეკა რ.', rating:4, exp:'purchase', comment:'ტანსაცმელი კარგი ხარისხის იყო, ზომა ზუსტი.' },
      { bid:3, author:'სალომე დ.', rating:4, exp:'delivery', comment:'Facebook-ით შევუკვეთე, 3 დღეში მივიღე.' },
      { bid:3, author:'ირაკლი ფ.', rating:3, exp:'purchase', comment:'ფერი ცოტა განსხვავდებოდა ფოტოსგან.' },
      { bid:4, author:'ბექა ზ.', rating:5, exp:'service', comment:'ძრავის რემონტი პროფესიონალურად გაკეთდა. რეკომენდაციას ვუწევ.' },
      { bid:4, author:'გიგა ნ.', rating:5, exp:'service', comment:'საბურავების შეცვლა 20 წუთში. სწრაფი და ხარისხიანი.' },
      { bid:4, author:'ვახო თ.', rating:4, exp:'service', comment:'ზეთის შეცვლა + დიაგნოსტიკა. ფასი ადეკვატური.' },
      { bid:4, author:'ლაშა ჩ.', rating:5, exp:'service', comment:'უკვე 3 წელია აქ ვემსახურები მანქანას.' },
      { bid:5, author:'ნატო ს.', rating:1, exp:'delivery', comment:'ავეჯი დაზიანებული მოვიდა და დაბრუნებაზე უარი მითხრეს.' },
      { bid:5, author:'რატი მ.', rating:2, exp:'purchase', comment:'ხარისხი არ შეესაბამება ფასს. სურათზე სხვანაირად გამოიყურებოდა.' },
      { bid:5, author:'მაია კ.', rating:3, exp:'delivery', comment:'მიწოდება 2 კვირა დაგვიანდა.' },
      { bid:6, author:'თინა ბ.', rating:5, exp:'service', comment:'საუკეთესო სტომატოლოგი! უმტკივნეულო მკურნალობა.' },
      { bid:6, author:'ლია გ.', rating:5, exp:'service', comment:'იმპლანტაცია გავიკეთე, შედეგით აბსოლუტურად კმაყოფილი ვარ.' },
      { bid:6, author:'ზაზა დ.', rating:5, exp:'service', comment:'პროფესიონალური მიდგომა, სტერილური გარემო.' },
      { bid:6, author:'ანი ჟ.', rating:4, exp:'service', comment:'კარგი კლინიკაა, ცოტა ძვირია მაგრამ ღირს.' },
      { bid:6, author:'გელა წ.', rating:5, exp:'service', comment:'ბავშვების სტომატოლოგიაც აქვთ, შვილიც კმაყოფილია.' },
      { bid:7, author:'სოფო მ.', rating:4, exp:'service', comment:'თმის შეღებვა კარგად გაკეთდა.' },
      { bid:7, author:'ქეთი ლ.', rating:3, exp:'service', comment:'მანიკური კარგი იყო, მაგრამ ლოდინის დრო გრძელი.' },
      { bid:8, author:'ოთარ კ.', rating:1, exp:'service', comment:'რემონტის ვადა 2 თვით გადაცილდა. მუშაობის ხარისხი დაბალი.' },
      { bid:8, author:'ნუგზარ ი.', rating:2, exp:'service', comment:'ხელშეკრულებაში ერთი ფასი ეწერა, ბოლოს გაცილებით მეტი გადავიხადე.' },
      { bid:8, author:'ირინა პ.', rating:2, exp:'service', comment:'სამუშაოები ნახევრად დაასრულეს და წავიდნენ.' },
      { bid:9, author:'ნანა ხ.', rating:4, exp:'purchase', comment:'ორიგინალი პარფიუმერია, კარგი ფასები.' },
      { bid:9, author:'მანანა ჟ.', rating:4, exp:'delivery', comment:'სწრაფი მიწოდება და ლამაზი შეფუთვა.' },
      { bid:9, author:'ელენე ც.', rating:4, exp:'purchase', comment:'კანის მოვლის საშუალებები ხარისხიანია.' },
      { bid:10, author:'თორნიკე მ.', rating:2, exp:'purchase', comment:'პროდუქტი არ შეესაბამებოდა აღწერას.' },
      { bid:10, author:'გოჩა ლ.', rating:3, exp:'delivery', comment:'მიწოდება დაგვიანდა, მაგრამ პროდუქტი ნორმალური იყო.' },
      { bid:10, author:'ხატია ფ.', rating:2, exp:'support', comment:'თანხის დაბრუნებას 3 კვირა ველოდი.' },
      { bid:11, author:'ნინო კ.', rating:5, exp:'delivery', comment:'წამალი სწრაფად მოიტანეს, ფასიც კარგი იყო.' },
      { bid:11, author:'ვანო მ.', rating:4, exp:'purchase', comment:'ვიტამინები ორიგინალია, კარგი არჩევანი.' },
      { bid:11, author:'თეა ბ.', rating:4, exp:'delivery', comment:'მოტანის სერვისი ძალიან მოსახერხებელია.' },
      { bid:12, author:'ალექსი გ.', rating:3, exp:'service', comment:'ნომერი სუფთა იყო, მაგრამ საუზმე ცოტა მწირი.' },
      { bid:12, author:'ნათია რ.', rating:3, exp:'service', comment:'ლოკაცია კარგია, მაგრამ ფასი ცოტა მაღალი.' },
    ];

    for (const r of reviews) {
      await pool.query(
        `INSERT INTO reviews (business_id,author_name,rating,experience_type,comment,is_demo) VALUES ($1,$2,$3,$4,$5,TRUE)`,
        [r.bid, r.author, r.rating, r.exp, r.comment]
      );
    }

    const complaints = [
      { bid:5, bname:'კომფორტ ჰაუსი (სადემო)', type:'დაზიანებული პროდუქტი', desc:'მივიღე დაზიანებული დივანი, გვერდი ჩატეხილი იყო. დაბრუნებაზე უარს მეუბნებიან.', contact:'ნატო ს.', email:'demo@shopcheck.ge', status:'in_review', amount:1200 },
      { bid:8, bname:'მასტერ ბილდ (სადემო)', type:'მომსახურება არ შესრულდა', desc:'ბინის რემონტი დაიწყეს, ნახევარი გააკეთეს და მეტი არ მოვიდნენ. თანხა წინასწარ ჰქონდათ აღებული.', contact:'ოთარ კ.', email:'demo2@shopcheck.ge', status:'sent_to_company', amount:3500 },
      { bid:10, bname:'სმარტ დილი (სადემო)', type:'არასწორი პროდუქტი', desc:'შევუკვეთე Samsung Galaxy, მაგრამ სხვა მოდელი გამომიგზავნეს. თანხის დაბრუნებას ვერ ვახერხებ.', contact:'თორნიკე მ.', email:'demo3@shopcheck.ge', status:'received', amount:850 },
    ];

    for (const c of complaints) {
      await pool.query(
        `INSERT INTO complaints (business_id,business_name,complaint_type,description,contact_name,contact_email,status,amount,is_demo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,TRUE)`,
        [c.bid, c.bname, c.type, c.desc, c.contact, c.email, c.status, c.amount]
      );
    }

    await pool.query(`UPDATE businesses b SET complaints_count = (SELECT COUNT(*) FROM complaints c WHERE c.business_id = b.id)`);
    console.log('Demo data seeded successfully.');
  } catch (err) {
    console.error('Seed error:', err.message);
  }
}

function normalizeUrl(url) {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

async function recalculateBusinessStats(client, businessId) {
  const stats = await client.query(
    `SELECT COUNT(*)::int AS cnt, COALESCE(ROUND(AVG(rating)::numeric,1),0.0) AS avg_score FROM reviews WHERE business_id=$1`,
    [businessId]
  );
  await client.query(`UPDATE businesses SET trust_score=$1, reviews_count=$2 WHERE id=$3`,
    [stats.rows[0].avg_score, stats.rows[0].cnt, businessId]);
}

// ─── ROUTES ──────────────────────────────────

app.get('/health', async (req, res) => {
  try {
    if (pool) await pool.query('SELECT 1');
    res.json({ status: 'ok', database: pool ? 'connected' : 'not_configured' });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

app.get('/api/businesses', async (req, res) => {
  const { q, category, verifiedOnly } = req.query;
  if (!pool) return res.json({ data: [] });
  try {
    let query = 'SELECT * FROM businesses WHERE 1=1';
    const params = [];
    if (q && q.trim()) {
      params.push(`%${q.trim()}%`);
      query += ` AND (name ILIKE $${params.length} OR COALESCE(website,'') ILIKE $${params.length} OR COALESCE(description,'') ILIKE $${params.length} OR COALESCE(facebook,'') ILIKE $${params.length} OR COALESCE(instagram,'') ILIKE $${params.length})`;
    }
    if (category && category.trim()) {
      params.push(category.trim());
      query += ` AND category = $${params.length}`;
    }
    if (verifiedOnly === 'true') query += ` AND verified = TRUE`;
    query += ` ORDER BY verified DESC, trust_score DESC, reviews_count DESC, created_at DESC`;
    const result = await pool.query(query, params);
    res.json({ data: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch businesses' });
  }
});

app.get('/api/businesses/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid business id' });
  if (!pool) return res.status(503).json({ error: 'Database not connected' });
  try {
    const businessRes = await pool.query('SELECT * FROM businesses WHERE id=$1', [id]);
    if (businessRes.rows.length === 0) return res.status(404).json({ error: 'Business not found' });
    const reviewsRes = await pool.query('SELECT * FROM reviews WHERE business_id=$1 ORDER BY created_at DESC', [id]);
    const complaintsRes = await pool.query('SELECT id,complaint_type,status,created_at FROM complaints WHERE business_id=$1 ORDER BY created_at DESC', [id]);
    res.json({ business: businessRes.rows[0], reviews: reviewsRes.rows, complaints: complaintsRes.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch business details' });
  }
});

app.post('/api/businesses', async (req, res) => {
  const { name, category, website, phone, facebook, instagram, address, description } = req.body;
  if (!name || !String(name).trim() || !category || !String(category).trim()) return res.status(400).json({ error: 'Name and category are required' });
  if (!pool) return res.status(503).json({ error: 'Database is not connected.' });
  try {
    const cleanName = String(name).trim();
    const existing = await pool.query('SELECT * FROM businesses WHERE LOWER(name)=LOWER($1) LIMIT 1', [cleanName]);
    if (existing.rows.length > 0) return res.status(409).json({ error: 'ეს კომპანია უკვე დამატებულია ბაზაში.', existingId: existing.rows[0].id });
    const result = await pool.query(
      `INSERT INTO businesses (name,category,website,phone,facebook,instagram,address,description,verification_level,verified)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'unverified',FALSE) RETURNING *`,
      [cleanName, String(category).trim(), normalizeUrl(website), phone?.trim()||null, facebook?.trim()||null, instagram?.trim()||null, address?.trim()||null, description?.trim()||null]
    );
    res.status(201).json({ data: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create business' });
  }
});

app.post('/api/businesses/:id/reviews', async (req, res) => {
  const id = Number(req.params.id);
  const { author_name, experience_type, rating, comment } = req.body;
  const numRating = Number(rating);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid business id' });
  if (!author_name || !String(author_name).trim()) return res.status(400).json({ error: 'Author name is required' });
  if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) return res.status(400).json({ error: 'Rating must be between 1 and 5' });
  if (!pool) return res.status(503).json({ error: 'Database is not connected' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const bizCheck = await client.query('SELECT id FROM businesses WHERE id=$1 FOR UPDATE', [id]);
    if (bizCheck.rows.length === 0) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Business not found' }); }
    const allowedExp = ['purchase','service','delivery','support','other'];
    const exp = allowedExp.includes(experience_type) ? experience_type : 'purchase';
    const reviewRes = await client.query(
      `INSERT INTO reviews (business_id,author_name,experience_type,rating,comment) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [id, String(author_name).trim(), exp, numRating, comment?.trim()||null]
    );
    await recalculateBusinessStats(client, id);
    const updatedBiz = await client.query('SELECT * FROM businesses WHERE id=$1', [id]);
    await client.query('COMMIT');
    res.status(201).json({ data: reviewRes.rows[0], business: updatedBiz.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Failed to add review' });
  } finally {
    client.release();
  }
});

app.post('/api/complaints', async (req, res) => {
  const { business_id, business_name, complaint_type, order_date, payment_method, amount, description, evidence_note, contact_name, contact_email, contact_phone } = req.body;
  if (!complaint_type || !description?.trim() || !contact_name?.trim() || !contact_email?.trim()) return res.status(400).json({ error: 'Required fields missing' });
  if (!pool) return res.status(503).json({ error: 'Database is not connected' });
  try {
    const result = await pool.query(
      `INSERT INTO complaints (business_id,business_name,complaint_type,order_date,payment_method,amount,description,evidence_note,contact_name,contact_email,contact_phone)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [business_id||null, business_name?.trim()||null, complaint_type, order_date||null, payment_method?.trim()||null, amount||null, description.trim(), evidence_note?.trim()||null, contact_name.trim(), contact_email.trim(), contact_phone?.trim()||null]
    );
    if (business_id) await pool.query('UPDATE businesses SET complaints_count=(SELECT COUNT(*) FROM complaints WHERE business_id=$1) WHERE id=$1', [business_id]);
    res.status(201).json({ data: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to submit complaint' });
  }
});

app.post('/api/businesses/:id/verify-request', async (req, res) => {
  const id = Number(req.params.id);
  const { contact_name, contact_email, tax_or_reg_info, notes } = req.body;
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid business id' });
  if (!contact_name?.trim() || !contact_email?.trim()) return res.status(400).json({ error: 'Contact name and email are required' });
  if (!pool) return res.status(503).json({ error: 'Database is not connected' });
  try {
    const bizRes = await pool.query('SELECT id FROM businesses WHERE id=$1', [id]);
    if (bizRes.rows.length === 0) return res.status(404).json({ error: 'Business not found' });
    const reqRes = await pool.query(
      `INSERT INTO verification_requests (business_id,contact_name,contact_email,tax_or_reg_info,notes) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [id, contact_name.trim(), contact_email.trim(), tax_or_reg_info?.trim()||null, notes?.trim()||null]
    );
    res.status(201).json({ data: reqRes.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to submit verification request' });
  }
});

app.get('/api/complaints', async (req, res) => {
  if (!pool) return res.json({ data: [] });
  try {
    const result = await pool.query('SELECT * FROM complaints ORDER BY created_at DESC');
    res.json({ data: result.rows });
  } catch (err) { res.status(500).json({ error: 'Failed to fetch complaints' }); }
});

app.get('/api/stats', async (req, res) => {
  if (!pool) return res.json({ total:0, verified:0, reviews:0, complaints:0 });
  try {
    const t = await pool.query('SELECT COUNT(*)::int AS c FROM businesses');
    const v = await pool.query('SELECT COUNT(*)::int AS c FROM businesses WHERE verified=TRUE');
    const r = await pool.query('SELECT COUNT(*)::int AS c FROM reviews');
    const co = await pool.query('SELECT COUNT(*)::int AS c FROM complaints');
    res.json({ total:t.rows[0].c, verified:v.rows[0].c, reviews:r.rows[0].c, complaints:co.rows[0].c });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/categories', async (req, res) => {
  if (!pool) return res.json({ data: [] });
  try {
    const result = await pool.query('SELECT category, COUNT(*)::int AS cnt FROM businesses GROUP BY category ORDER BY cnt DESC');
    res.json({ data: result.rows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', async () => {
  console.log(`SHOPCHECK.GE server running on port ${PORT}`);
  await initDB();
  await seedDemoData();
});
