-- BookBridge schema (PostgreSQL). Safe to run repeatedly.
CREATE TABLE IF NOT EXISTS institutions (
  institution_id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);
INSERT INTO institutions (name) VALUES ('Community Library') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS users (
  user_id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin')),
  institution_id INT REFERENCES institutions(institution_id)
);

CREATE TABLE IF NOT EXISTS books (
  book_id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  isbn TEXT,
  category TEXT NOT NULL DEFAULT 'General Knowledge',
  language TEXT NOT NULL DEFAULT 'English'
);
CREATE UNIQUE INDEX IF NOT EXISTS books_title_author ON books (lower(title), lower(author));

-- owner_id is NULL for library-owned copies, set for member-owned copies used in exchanges.
CREATE TABLE IF NOT EXISTS book_copies (
  copy_id SERIAL PRIMARY KEY,
  book_id INT NOT NULL REFERENCES books(book_id),
  copy_status TEXT NOT NULL DEFAULT 'available'
    CHECK (copy_status IN ('available','reserved','issued','maintenance','member_owned')),
  condition TEXT NOT NULL DEFAULT 'Good',
  location TEXT NOT NULL DEFAULT 'Main shelf',
  owner_id INT REFERENCES users(user_id)
);

CREATE TABLE IF NOT EXISTS donations (
  donation_id SERIAL PRIMARY KEY,
  donor_id INT NOT NULL REFERENCES users(user_id),
  status TEXT NOT NULL DEFAULT 'Submitted'
    CHECK (status IN ('Submitted','Approved','Added to inventory','Rejected','Cancelled')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_at TIMESTAMPTZ
);

-- book_id stays NULL until the physical book is received; the proposed details are kept here.
CREATE TABLE IF NOT EXISTS donation_items (
  item_id SERIAL PRIMARY KEY,
  donation_id INT NOT NULL REFERENCES donations(donation_id) ON DELETE CASCADE,
  book_id INT REFERENCES books(book_id),
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General Knowledge',
  quantity INT NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 50),
  condition TEXT NOT NULL DEFAULT 'Good'
);

CREATE TABLE IF NOT EXISTS loans (
  loan_id SERIAL PRIMARY KEY,
  copy_id INT NOT NULL REFERENCES book_copies(copy_id),
  borrower_id INT NOT NULL REFERENCES users(user_id),
  issue_date DATE,
  due_date DATE,
  return_date DATE,
  status TEXT NOT NULL DEFAULT 'Requested'
    CHECK (status IN ('Requested','Issued','Returned','Rejected','Cancelled'))
);
-- A physical copy can never have two active loans.
CREATE UNIQUE INDEX IF NOT EXISTS one_active_loan_per_copy
  ON loans (copy_id) WHERE status IN ('Requested','Issued');

CREATE TABLE IF NOT EXISTS exchange_listings (
  listing_id SERIAL PRIMARY KEY,
  owner_id INT NOT NULL REFERENCES users(user_id),
  copy_id INT NOT NULL REFERENCES book_copies(copy_id),
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','Pending handover','Closed'))
);

CREATE TABLE IF NOT EXISTS exchange_requests (
  request_id SERIAL PRIMARY KEY,
  listing_id INT NOT NULL REFERENCES exchange_listings(listing_id),
  requester_id INT NOT NULL REFERENCES users(user_id),
  offered_copy_id INT NOT NULL REFERENCES book_copies(copy_id),
  status TEXT NOT NULL DEFAULT 'Requested'
    CHECK (status IN ('Requested','Accepted','Rejected','Completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- v2: cover photos, damage fines, overdue reminders
ALTER TABLE books ADD COLUMN IF NOT EXISTS cover_image TEXT;
ALTER TABLE loans ADD COLUMN IF NOT EXISTS damaged BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE loans ADD COLUMN IF NOT EXISTS fine_amount INT NOT NULL DEFAULT 0;
ALTER TABLE loans ADD COLUMN IF NOT EXISTS fine_status TEXT NOT NULL DEFAULT 'none' CHECK (fine_status IN ('none','due','paid'));
ALTER TABLE loans ADD COLUMN IF NOT EXISTS last_reminder DATE;

-- v3: profiles, donation centers, live drop-off tracking, librarian approval
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE TABLE IF NOT EXISTS donation_centers (
  center_id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  hours TEXT,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  created_by INT REFERENCES users(user_id)
);
ALTER TABLE donations ADD COLUMN IF NOT EXISTS center_id INT REFERENCES donation_centers(center_id);
ALTER TABLE donations ADD COLUMN IF NOT EXISTS tracking TEXT NOT NULL DEFAULT 'none' CHECK (tracking IN ('none','on_way','arrived'));
ALTER TABLE donations ADD COLUMN IF NOT EXISTS last_lat DOUBLE PRECISION;
ALTER TABLE donations ADD COLUMN IF NOT EXISTS last_lng DOUBLE PRECISION;
ALTER TABLE donations ADD COLUMN IF NOT EXISTS last_seen TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS admin_requests (
  request_id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(user_id),
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Approved','Rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- v4: Firebase auth, per-center stock, donation photos, renewals
ALTER TABLE book_copies ADD COLUMN IF NOT EXISTS center_id INT REFERENCES donation_centers(center_id);
ALTER TABLE donation_items ADD COLUMN IF NOT EXISTS photo TEXT;
ALTER TABLE loans ADD COLUMN IF NOT EXISTS renewals INT NOT NULL DEFAULT 0;
