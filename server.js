require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const { Pool, types } = require('pg');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
types.setTypeParser(1082, (v) => v); // keep DATE columns as plain 'YYYY-MM-DD' strings
const fbAdmin = require('firebase-admin');

if (!process.env.FIREBASE_PROJECT_ID) { console.error('Set FIREBASE_PROJECT_ID in the environment.'); process.exit(1); }
fbAdmin.initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID }); // enough to verify ID tokens
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false,
});
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  if (e.status) return res.status(e.status).json({ error: e.message });
  console.error(e);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});
const fail = (status, message) => Object.assign(new Error(message), { status });
const need = (v, name) => { if (!v || !String(v).trim()) throw fail(400, `${name} is required.`); return String(v).trim(); };
async function tx(fn) {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK'); throw e; }
  finally { c.release(); }
}

// ---- auth (Firebase verifies the login; this maps it to a BookBridge user) ----
const adminEmails = () => [process.env.ADMIN_EMAIL, ...(process.env.ADMIN_EMAILS || '').split(',')]
  .filter(Boolean).map((e) => e.trim().toLowerCase());
function okCover(c) { return !c || (c.length < 400000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(c)); }
async function auth(req, res, next) {
  try {
    const d = await fbAdmin.auth().verifyIdToken((req.headers.authorization || '').replace('Bearer ', ''));
    const email = (d.email || '').toLowerCase();
    if (!email) throw new Error('no email');
    const verified = d.email_verified === true, promote = verified && adminEmails().includes(email);
    const { rows } = await pool.query(
      `INSERT INTO users (name,email,password_hash,role,institution_id)
       VALUES ($1,$2,'firebase',$3,(SELECT min(institution_id) FROM institutions))
       ON CONFLICT (email) DO UPDATE SET role = CASE WHEN $4::boolean THEN 'admin' ELSE users.role END
       RETURNING user_id,name,role`, [d.name || email.split('@')[0], email, promote ? 'admin' : 'member', promote]);
    req.user = { id: rows[0].user_id, role: rows[0].role, name: rows[0].name, email, verified };
    next();
  } catch { res.status(401).json({ error: 'Please log in.' }); }
}
const admin = (req, res, next) =>
  req.user.role === 'admin' && req.user.verified ? next() : res.status(403).json({ error: 'Verified librarian access only.' });
app.get('/api/config', (req, res) => res.json({
  mapsKey: process.env.GOOGLE_MAPS_API_KEY || null,
  firebase: { apiKey: process.env.FIREBASE_API_KEY || null, projectId: process.env.FIREBASE_PROJECT_ID,
    authDomain: process.env.FIREBASE_AUTH_DOMAIN || `${process.env.FIREBASE_PROJECT_ID}.firebaseapp.com`, appId: process.env.FIREBASE_APP_ID || null } }));
app.post('/api/auth/sync', auth, wrap(async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 100);
  if (name) await pool.query('UPDATE users SET name=$1 WHERE user_id=$2', [name, req.user.id]);
  if (req.body.wantsAdmin === 'admin' && req.user.role !== 'admin') await requestAdmin(req.user.id);
  res.json({ role: req.user.role });
}));
app.get('/api/me', auth, wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT u.user_id,u.name,u.email,u.phone,u.role,
       (SELECT status FROM admin_requests r WHERE r.user_id=u.user_id ORDER BY request_id DESC LIMIT 1) AS admin_request
     FROM users u WHERE u.user_id=$1`, [req.user.id]);
  res.json({ ...rows[0], email_verified: req.user.verified });
}));
app.patch('/api/me', auth, wrap(async (req, res) => {
  const name = need(req.body.name, 'Name').slice(0, 100), phone = String(req.body.phone || '').trim();
  if (phone && !/^[0-9+() -]{6,20}$/.test(phone)) throw fail(400, 'Enter a valid phone number.');
  await pool.query('UPDATE users SET name=$1, phone=$2 WHERE user_id=$3', [name, phone || null, req.user.id]);
  res.json({ ok: true });
}));

// ---- librarian access requests (decided by one approver by email) ----
async function requestAdmin(userId) {
  if ((await pool.query("SELECT 1 FROM admin_requests WHERE user_id=$1 AND status='Pending'", [userId])).rowCount) return false;
  const tok = crypto.randomBytes(24).toString('hex');
  await pool.query('INSERT INTO admin_requests (user_id,token) VALUES ($1,$2)', [userId, tok]);
  const u = (await pool.query('SELECT name,email FROM users WHERE user_id=$1', [userId])).rows[0];
  const to = process.env.ADMIN_APPROVER_EMAIL || adminEmails()[0];
  const base = process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`;
  if (to) await sendMail(to, `Librarian access request from ${u.name}`,
    `${u.name} (${u.email}) asked to become a librarian on BookBridge.\n\nReview and decide here:\n${base}/admin-request/${tok}\n\nIf you don't recognise this person, reject the request.`);
  return true;
}
app.post('/api/admin-requests', auth, wrap(async (req, res) => {
  const u = (await pool.query('SELECT role FROM users WHERE user_id=$1', [req.user.id])).rows[0];
  if (u.role === 'admin') throw fail(409, 'You are already a librarian.');
  if (!(await requestAdmin(req.user.id))) throw fail(409, 'You already have a request waiting.');
  res.json({ ok: true });
}));
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><body style="font-family:system-ui,sans-serif;max-width:480px;margin:40px auto;padding:0 16px;line-height:1.5"><h2>${esc(title)}</h2>${body}</body></html>`;
const reqSql = `SELECT r.request_id,r.status,r.user_id,u.name,u.email FROM admin_requests r JOIN users u ON u.user_id=r.user_id WHERE r.token=$1`;
app.get('/admin-request/:token', wrap(async (req, res) => {
  const r = (await pool.query(reqSql, [req.params.token])).rows[0];
  if (!r) return res.status(404).send(page('Request not found', '<p>This link is not valid.</p>'));
  if (r.status !== 'Pending') return res.send(page('Already decided', `<p>This request was already <b>${esc(r.status)}</b>.</p>`));
  const f = (d, l, c) => `<form method="post" action="/admin-request/${esc(req.params.token)}/${d}" style="display:inline"><button style="padding:10px 18px;font-size:1rem;border:0;border-radius:6px;background:${c};color:#fff;cursor:pointer">${l}</button></form> `;
  res.send(page('Librarian access request', `<p><b>${esc(r.name)}</b> (${esc(r.email)}) wants to become a librarian on BookBridge.</p><p>Librarians can approve donations, issue loans and manage books.</p>${f('approve', 'Approve', '#1f7a4d')}${f('reject', 'Reject', '#b23a48')}`));
}));
app.post('/admin-request/:token/:decision', wrap(async (req, res) => {
  const ok = req.params.decision === 'approve';
  if (!ok && req.params.decision !== 'reject') throw fail(404, 'Unknown decision.');
  const r = await tx(async (c) => {
    const row = (await c.query(reqSql + ' FOR UPDATE OF r', [req.params.token])).rows[0];
    if (!row || row.status !== 'Pending') return null;
    await c.query('UPDATE admin_requests SET status=$1 WHERE request_id=$2', [ok ? 'Approved' : 'Rejected', row.request_id]);
    if (ok) await c.query("UPDATE users SET role='admin' WHERE user_id=$1", [row.user_id]);
    return row;
  });
  if (!r) return res.send(page('Already decided', '<p>This request was already handled, or the link is not valid.</p>'));
  sendMail(r.email, ok ? 'Your librarian access was approved' : 'Your librarian request was declined',
    ok ? `Hello ${r.name},\n\nYour request was approved. Log out and log back in to BookBridge to see the librarian tools.\n`
       : `Hello ${r.name},\n\nYour request for librarian access was declined. You can keep using BookBridge as a member.\n`).catch(console.error);
  res.send(page(ok ? 'Approved' : 'Rejected', `<p>${esc(r.name)} is ${ok ? 'now a librarian' : 'still a member'}. You can close this page.</p>`));
}));

// ---- donation centers (librarians add them) ----
app.get('/api/centers', wrap(async (req, res) => res.json((await pool.query('SELECT * FROM donation_centers ORDER BY name')).rows)));
app.post('/api/centers', auth, admin, wrap(async (req, res) => {
  const name = need(req.body.name, 'Name'), address = need(req.body.address, 'Address');
  const lat = parseFloat(req.body.lat), lng = parseFloat(req.body.lng);
  if (!(lat >= 12.70 && lat <= 13.25 && lng >= 77.35 && lng <= 77.85)) throw fail(400, 'Centers must be inside Bengaluru. Click the map to place the pin.');
  const r = await pool.query('INSERT INTO donation_centers (name,address,hours,lat,lng,created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING center_id',
    [name, address, String(req.body.hours || '').trim() || null, lat, lng, req.user.id]);
  res.json(r.rows[0]);
}));
app.delete('/api/centers/:id', auth, admin, wrap(async (req, res) => {
  await tx(async (c) => {
    await c.query("UPDATE donations SET center_id=NULL, tracking='none', last_lat=NULL, last_lng=NULL, last_seen=NULL WHERE center_id=$1", [req.params.id]);
    await c.query('DELETE FROM donation_centers WHERE center_id=$1', [req.params.id]);
  });
  res.json({ ok: true });
}));

// ---- live drop-off tracking (the donor chooses to share; only librarians see it) ----
app.post('/api/donations/:id/tracking', auth, wrap(async (req, res) => {
  const { action } = req.body, lat = parseFloat(req.body.lat), lng = parseFloat(req.body.lng);
  const valid = lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  const d = (await pool.query('SELECT * FROM donations WHERE donation_id=$1 AND donor_id=$2', [req.params.id, req.user.id])).rows[0];
  if (!d) throw fail(404, 'Donation not found.');
  if (!['Submitted', 'Approved'].includes(d.status)) throw fail(409, 'This donation is already closed.');
  if (action === 'start' || action === 'update') {
    if (!d.center_id) throw fail(400, 'Choose a drop-off center first.');
    if (!valid) throw fail(400, 'Your location is missing.');
    await pool.query("UPDATE donations SET tracking='on_way', last_lat=$1, last_lng=$2, last_seen=now() WHERE donation_id=$3 AND tracking<>'arrived'", [lat, lng, d.donation_id]);
  } else if (action === 'arrived') {
    await pool.query("UPDATE donations SET tracking='arrived', last_seen=now() WHERE donation_id=$1 AND tracking='on_way'", [d.donation_id]);
  } else if (action === 'stop') {
    await pool.query("UPDATE donations SET tracking='none', last_lat=NULL, last_lng=NULL, last_seen=NULL WHERE donation_id=$1", [d.donation_id]);
  } else throw fail(400, 'Unknown action.');
  res.json({ ok: true });
}));

// ---- catalogue ----
app.get('/api/books', wrap(async (req, res) => {
  const q = `%${(req.query.q || '').toLowerCase()}%`, cat = req.query.category || '';
  const { rows } = await pool.query(
    `SELECT b.*, count(c.copy_id) FILTER (WHERE c.owner_id IS NULL)::int AS total,
            count(c.copy_id) FILTER (WHERE c.owner_id IS NULL AND c.copy_status='available')::int AS available,
            array_remove(array_agg(DISTINCT c.center_id) FILTER (WHERE c.owner_id IS NULL), NULL) AS center_ids
     FROM books b LEFT JOIN book_copies c ON c.book_id=b.book_id
     WHERE (lower(b.title) LIKE $1 OR lower(b.author) LIKE $1) AND ($2='' OR b.category=$2)
     GROUP BY b.book_id HAVING count(c.copy_id) FILTER (WHERE c.owner_id IS NULL) > 0
     ORDER BY b.title`, [q, cat]);
  res.json(rows);
}));

async function findOrCreateBook(c, { title, author, category, language }) {
  const f = await c.query('SELECT book_id FROM books WHERE lower(title)=lower($1) AND lower(author)=lower($2)', [title, author]);
  if (f.rows[0]) return f.rows[0].book_id;
  const r = await c.query('INSERT INTO books (title,author,category,language) VALUES ($1,$2,$3,$4) RETURNING book_id',
    [title, author, category || 'General Knowledge', language || 'English']);
  return r.rows[0].book_id;
}

// ---- admin: add books, categories ----
const DEFAULT_CATS = ['Computer Science', 'Mathematics', 'Science', 'Literature', 'Languages', 'School Textbooks', 'Competitive Exams', 'General Knowledge'];
app.get('/api/categories', wrap(async (req, res) => {
  const { rows } = await pool.query('SELECT DISTINCT category FROM books');
  res.json([...new Set([...DEFAULT_CATS, ...rows.map((r) => r.category)])].sort());
}));
app.post('/api/books', auth, admin, wrap(async (req, res) => {
  const b = req.body, title = need(b.title, 'Title'), author = need(b.author, 'Author'), category = need(b.category, 'Category');
  const copies = Math.min(Math.max(parseInt(b.copies) || 1, 1), 50), cover = b.cover || null;
  if (cover && !(cover.length < 400000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(cover)))
    throw fail(400, 'The photo must be a small JPEG, PNG or WebP image.');
  const id = await tx(async (c) => {
    const bid = await findOrCreateBook(c, { title, author, category, language: b.language });
    if (b.isbn) await c.query('UPDATE books SET isbn=$1 WHERE book_id=$2', [String(b.isbn).trim(), bid]);
    if (cover) await c.query('UPDATE books SET cover_image=$1 WHERE book_id=$2', [cover, bid]);
    for (let k = 0; k < copies; k++)
      await c.query('INSERT INTO book_copies (book_id,condition,center_id) VALUES ($1,$2,(SELECT center_id FROM donation_centers WHERE center_id=$3))', [bid, b.condition || 'Good', parseInt(b.centerId) || null]);
    return bid;
  });
  res.json({ book_id: id });
}));

// ---- donations ----
app.post('/api/donations', auth, wrap(async (req, res) => {
  const b = req.body, title = need(b.title, 'Title'), author = need(b.author, 'Author');
  const qty = Math.min(Math.max(parseInt(b.quantity) || 1, 1), 50);
  if (!okCover(b.cover)) throw fail(400, 'The photo must be a small JPEG, PNG or WebP image.');
  const id = await tx(async (c) => {
    const d = await c.query('INSERT INTO donations (donor_id,center_id) VALUES ($1,(SELECT center_id FROM donation_centers WHERE center_id=$2)) RETURNING donation_id', [req.user.id, parseInt(b.centerId) || null]);
    await c.query('INSERT INTO donation_items (donation_id,title,author,category,quantity,condition,photo) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [d.rows[0].donation_id, title, author, b.category || 'General Knowledge', qty, b.condition || 'Good', b.cover || null]);
    return d.rows[0].donation_id;
  });
  res.json({ donation_id: id });
}));

const donationSql = `SELECT d.donation_id,d.status,d.submitted_at,d.received_at,u.name AS donor,
  i.title,i.author,i.category,i.quantity,i.condition,u.phone AS donor_phone,i.photo,
  d.center_id,d.tracking,d.last_lat,d.last_lng,EXTRACT(EPOCH FROM now()-d.last_seen)::int AS seen_ago,
  c.name AS center,c.lat AS center_lat,c.lng AS center_lng
  FROM donations d JOIN users u ON u.user_id=d.donor_id JOIN donation_items i ON i.donation_id=d.donation_id
  LEFT JOIN donation_centers c ON c.center_id=d.center_id`;
app.get('/api/donations/mine', auth, wrap(async (req, res) =>
  res.json((await pool.query(donationSql + ' WHERE d.donor_id=$1 ORDER BY d.donation_id DESC', [req.user.id])).rows)));
app.get('/api/admin/donations', auth, admin, wrap(async (req, res) =>
  res.json((await pool.query(donationSql + " WHERE d.status IN ('Submitted','Approved') ORDER BY d.donation_id")).rows)));

app.patch('/api/donations/:id/:action', auth, admin, wrap(async (req, res) => {
  const { id, action } = req.params;
  await tx(async (c) => {
    const d = (await c.query('SELECT * FROM donations WHERE donation_id=$1 FOR UPDATE', [id])).rows[0];
    if (!d) throw fail(404, 'Donation not found.');
    if (action === 'approve' && d.status === 'Submitted') await c.query("UPDATE donations SET status='Approved' WHERE donation_id=$1", [id]);
    else if (action === 'reject' && d.status === 'Submitted') await c.query("UPDATE donations SET status='Rejected', tracking='none', last_lat=NULL, last_lng=NULL, last_seen=NULL WHERE donation_id=$1", [id]);
    else if (action === 'receive' && d.status === 'Approved') {
      const items = (await c.query('SELECT * FROM donation_items WHERE donation_id=$1', [id])).rows;
      for (const it of items) {
        const bid = await findOrCreateBook(c, it);
        await c.query('UPDATE donation_items SET book_id=$1 WHERE item_id=$2', [bid, it.item_id]);
        if (it.photo) await c.query('UPDATE books SET cover_image=COALESCE(cover_image,$1) WHERE book_id=$2', [it.photo, bid]);
        for (let k = 0; k < it.quantity; k++)
          await c.query("INSERT INTO book_copies (book_id,condition,center_id) VALUES ($1,$2,$3)", [bid, it.condition, d.center_id]);
      }
      await c.query("UPDATE donations SET status='Added to inventory', received_at=now(), tracking='none', last_lat=NULL, last_lng=NULL, last_seen=NULL WHERE donation_id=$1", [id]);
    } else throw fail(409, `Cannot ${action} a donation that is ${d.status}.`);
  });
  res.json({ ok: true });
}));

// ---- loans ----
app.post('/api/loans', auth, wrap(async (req, res) => {
  const loan = await tx(async (c) => {
    const copy = (await c.query(
      `SELECT copy_id FROM book_copies WHERE book_id=$1 AND copy_status='available' AND owner_id IS NULL
       LIMIT 1 FOR UPDATE SKIP LOCKED`, [req.body.bookId])).rows[0];
    if (!copy) throw fail(409, 'No copy of this book is available right now.');
    await c.query("UPDATE book_copies SET copy_status='reserved' WHERE copy_id=$1", [copy.copy_id]);
    return (await c.query('INSERT INTO loans (copy_id,borrower_id) VALUES ($1,$2) RETURNING loan_id', [copy.copy_id, req.user.id])).rows[0];
  });
  res.json(loan);
}));

const loanSql = `SELECT l.loan_id,l.status,l.issue_date,l.due_date,l.return_date,l.damaged,l.fine_amount,l.fine_status,l.renewals,b.title,b.author,b.cover_image,u.name AS borrower,
  (l.status='Issued' AND l.due_date < CURRENT_DATE) AS overdue
  FROM loans l JOIN book_copies c ON c.copy_id=l.copy_id JOIN books b ON b.book_id=c.book_id JOIN users u ON u.user_id=l.borrower_id`;
app.get('/api/loans/mine', auth, wrap(async (req, res) =>
  res.json((await pool.query(loanSql + ' WHERE l.borrower_id=$1 ORDER BY l.loan_id DESC', [req.user.id])).rows)));
app.get('/api/admin/loans', auth, admin, wrap(async (req, res) =>
  res.json((await pool.query(loanSql + " WHERE l.status IN ('Requested','Issued') OR l.fine_status='due' ORDER BY l.loan_id")).rows)));

app.patch('/api/loans/:id/renew', auth, wrap(async (req, res) => {
  const r = await pool.query("UPDATE loans SET due_date=due_date+7, renewals=renewals+1 WHERE loan_id=$1 AND borrower_id=$2 AND status='Issued' AND renewals<1 AND due_date>=CURRENT_DATE", [req.params.id, req.user.id]);
  if (!r.rowCount) throw fail(409, 'This loan can’t be renewed (one renewal per loan, and not once it is overdue).');
  res.json({ ok: true });
}));
app.patch('/api/loans/:id/fine-paid', auth, admin, wrap(async (req, res) => {
  const r = await pool.query("UPDATE loans SET fine_status='paid' WHERE loan_id=$1 AND fine_status='due'", [req.params.id]);
  if (!r.rowCount) throw fail(409, 'No unpaid fine on this loan.');
  res.json({ ok: true });
}));
const loanRules = {
  approve: { from: 'Requested', to: 'Issued', copy: 'issued', set: ", issue_date=CURRENT_DATE, due_date=CURRENT_DATE+14" },
  reject: { from: 'Requested', to: 'Rejected', copy: 'available', set: '' },
  return: { from: 'Issued', to: 'Returned', copy: 'available', set: ', return_date=CURRENT_DATE' },
  cancel: { from: 'Requested', to: 'Cancelled', copy: 'available', set: '', own: true },
};
app.patch('/api/loans/:id/:action', auth, wrap(async (req, res) => {
  const rule = loanRules[req.params.action];
  if (!rule) throw fail(404, 'Unknown action.');
  if (!rule.own && req.user.role !== 'admin') throw fail(403, 'Librarian access only.');
  const info = await tx(async (c) => {
    const l = (await c.query('SELECT * FROM loans WHERE loan_id=$1 FOR UPDATE', [req.params.id])).rows[0];
    if (!l) throw fail(404, 'Loan not found.');
    if (rule.own && l.borrower_id !== req.user.id && req.user.role !== 'admin') throw fail(403, 'Not your loan.');
    if (l.status !== rule.from) throw fail(409, `Loan is ${l.status}, not ${rule.from}.`);
    const dmg = req.params.action === 'return' && req.body.damaged === true;
    const fine = dmg ? Math.min(Math.max(parseInt(req.body.fine) || 0, 0), 10000) : 0;
    await c.query(`UPDATE loans SET status=$1${rule.set}, damaged=$3, fine_amount=$4, fine_status=$5 WHERE loan_id=$2`,
      [rule.to, l.loan_id, dmg, fine, fine ? 'due' : 'none']);
    // a damaged copy is taken off the shelf until the librarian checks it
    await c.query('UPDATE book_copies SET copy_status=$1 WHERE copy_id=$2', [dmg ? 'maintenance' : rule.copy, l.copy_id]);
    return { id: l.loan_id, fine };
  });
  if (info.fine) sendFineEmail(info.id, info.fine).catch(console.error);
  res.json({ ok: true });
}));

// ---- exchanges ----
async function memberCopy(c, ownerId, b) {
  const bid = await findOrCreateBook(c, { title: need(b.title, 'Title'), author: need(b.author, 'Author') });
  return (await c.query(
    "INSERT INTO book_copies (book_id,copy_status,condition,owner_id,location) VALUES ($1,'member_owned',$2,$3,'With owner') RETURNING copy_id",
    [bid, b.condition || 'Good', ownerId])).rows[0].copy_id;
}
app.post('/api/exchanges', auth, wrap(async (req, res) => {
  const id = await tx(async (c) => {
    const copy = await memberCopy(c, req.user.id, req.body);
    return (await c.query('INSERT INTO exchange_listings (owner_id,copy_id) VALUES ($1,$2) RETURNING listing_id', [req.user.id, copy])).rows[0].listing_id;
  });
  res.json({ listing_id: id });
}));
app.get('/api/exchanges', auth, wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT l.listing_id,l.owner_id,l.status,b.title,b.author,u.name AS owner,
       COALESCE(json_agg(json_build_object('request_id',r.request_id,'requester_id',r.requester_id,
         'requester',ru.name,'status',r.status,'offer',ob.title)) FILTER (WHERE r.request_id IS NOT NULL),'[]') AS requests
     FROM exchange_listings l
     JOIN book_copies c ON c.copy_id=l.copy_id JOIN books b ON b.book_id=c.book_id
     JOIN users u ON u.user_id=l.owner_id
     LEFT JOIN exchange_requests r ON r.listing_id=l.listing_id
     LEFT JOIN users ru ON ru.user_id=r.requester_id
     LEFT JOIN book_copies oc ON oc.copy_id=r.offered_copy_id
     LEFT JOIN books ob ON ob.book_id=oc.book_id
     WHERE l.status<>'Closed' GROUP BY l.listing_id,b.title,b.author,u.name ORDER BY l.listing_id DESC`);
  res.json(rows);
}));
app.post('/api/exchanges/:id/requests', auth, wrap(async (req, res) => {
  await tx(async (c) => {
    const l = (await c.query('SELECT * FROM exchange_listings WHERE listing_id=$1 FOR UPDATE', [req.params.id])).rows[0];
    if (!l || l.status !== 'Open') throw fail(409, 'This listing is not open.');
    if (l.owner_id === req.user.id) throw fail(400, 'You cannot request your own listing.');
    const copy = await memberCopy(c, req.user.id, req.body);
    await c.query('INSERT INTO exchange_requests (listing_id,requester_id,offered_copy_id) VALUES ($1,$2,$3)', [l.listing_id, req.user.id, copy]);
  });
  res.json({ ok: true });
}));
app.patch('/api/exchange-requests/:id', auth, wrap(async (req, res) => {
  const action = req.body.action;
  await tx(async (c) => {
    const r = (await c.query('SELECT * FROM exchange_requests WHERE request_id=$1 FOR UPDATE', [req.params.id])).rows[0];
    if (!r) throw fail(404, 'Request not found.');
    const l = (await c.query('SELECT * FROM exchange_listings WHERE listing_id=$1 FOR UPDATE', [r.listing_id])).rows[0];
    const isOwner = l.owner_id === req.user.id, party = isOwner || r.requester_id === req.user.id;
    if (action === 'accept' && isOwner && r.status === 'Requested') {
      await c.query("UPDATE exchange_requests SET status='Accepted' WHERE request_id=$1", [r.request_id]);
      await c.query("UPDATE exchange_requests SET status='Rejected' WHERE listing_id=$1 AND request_id<>$2 AND status='Requested'", [l.listing_id, r.request_id]);
      await c.query("UPDATE exchange_listings SET status='Pending handover' WHERE listing_id=$1", [l.listing_id]);
    } else if (action === 'reject' && isOwner && r.status === 'Requested') {
      await c.query("UPDATE exchange_requests SET status='Rejected' WHERE request_id=$1", [r.request_id]);
    } else if (action === 'complete' && (party || req.user.role === 'admin') && r.status === 'Accepted') {
      await c.query('UPDATE book_copies SET owner_id=$1 WHERE copy_id=$2', [r.requester_id, l.copy_id]);
      await c.query('UPDATE book_copies SET owner_id=$1 WHERE copy_id=$2', [l.owner_id, r.offered_copy_id]);
      await c.query("UPDATE exchange_requests SET status='Completed' WHERE request_id=$1", [r.request_id]);
      await c.query("UPDATE exchange_listings SET status='Closed' WHERE listing_id=$1", [l.listing_id]);
    } else throw fail(409, 'That action is not allowed right now.');
  });
  res.json({ ok: true });
}));

// ---- analytics ----
app.get('/api/analytics', wrap(async (req, res) => {
  const { rows } = await pool.query(`SELECT
    (SELECT count(*) FROM book_copies WHERE owner_id IS NULL)::int AS books_in_inventory,
    (SELECT count(*) FROM book_copies WHERE owner_id IS NULL AND copy_status='available')::int AS available_now,
    (SELECT count(*) FROM loans WHERE issue_date IS NOT NULL)::int AS loans_issued,
    (SELECT count(*) FROM loans WHERE status='Returned')::int AS returned,
    (SELECT count(*) FROM loans WHERE status='Issued' AND due_date<CURRENT_DATE)::int AS overdue,
    (SELECT count(*) FROM exchange_requests WHERE status='Completed')::int AS exchanges_completed,
    (SELECT count(DISTINCT donor_id) FROM donations WHERE status='Added to inventory')::int AS donors,
    (SELECT count(*) FROM (
       SELECT borrower_id AS u FROM loans WHERE issue_date IS NOT NULL
       UNION SELECT requester_id FROM exchange_requests WHERE status='Completed'
       UNION SELECT l.owner_id FROM exchange_requests r JOIN exchange_listings l USING (listing_id) WHERE r.status='Completed') x)::int AS people_served`);
  res.json(rows[0]);
}));

// ---- email (falls back to printing in the terminal when SMTP is not set) ----
const mailer = process.env.SMTP_HOST ? nodemailer.createTransport({
  host: process.env.SMTP_HOST, port: +process.env.SMTP_PORT || 587, secure: process.env.SMTP_PORT === '465',
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }) : null;
async function sendMail(to, subject, text) {
  if (!mailer) { console.log(`[email not configured] To: ${to}\nSubject: ${subject}\n${text}\n`); return false; }
  try { await mailer.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, text }); return true; }
  catch (e) { console.error('Email failed:', e.message); return false; }
}
const loanMailSql = `SELECT u.name,u.email,b.title,to_char(l.due_date,'DD Mon YYYY') AS due, l.loan_id
  FROM loans l JOIN users u ON u.user_id=l.borrower_id JOIN book_copies c ON c.copy_id=l.copy_id JOIN books b ON b.book_id=c.book_id`;
async function sendOverdueReminders() {
  const { rows } = await pool.query(loanMailSql +
    " WHERE l.status='Issued' AND l.due_date<CURRENT_DATE AND (l.last_reminder IS NULL OR l.last_reminder<CURRENT_DATE)");
  for (const r of rows) {
    await sendMail(r.email, `Overdue book: ${r.title}`,
      `Hello ${r.name},\n\n“${r.title}” was due on ${r.due} and has not been returned yet. Please return it to the library as soon as you can so other readers can borrow it.\n\nThank you,\nBookBridge`);
    await pool.query('UPDATE loans SET last_reminder=CURRENT_DATE WHERE loan_id=$1', [r.loan_id]);
  }
  return rows.length;
}
async function sendFineEmail(loanId, fine) {
  const r = (await pool.query(loanMailSql + ' WHERE l.loan_id=$1', [loanId])).rows[0];
  if (r) await sendMail(r.email, `Fine for a damaged book: ${r.title}`,
    `Hello ${r.name},\n\n“${r.title}” was returned damaged. A small fine of ₹${fine} applies. Please pay it at the library desk.\n\nThank you,\nBookBridge`);
}
app.post('/api/admin/send-reminders', auth, admin, wrap(async (req, res) => res.json({ sent: await sendOverdueReminders() })));

// ---- startup: create tables, make first librarian ----
(async () => {
  await pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  setInterval(() => sendOverdueReminders().catch(console.error), 60 * 60 * 1000);
  sendOverdueReminders().catch(console.error);
  app.listen(process.env.PORT || 3000, () => console.log('BookBridge running'));
})().catch((e) => { console.error('Startup failed:', e); process.exit(1); });
