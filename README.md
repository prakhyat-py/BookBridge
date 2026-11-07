# BookBridge

**Share a book. Build a future.**

BookBridge is a community library and book exchange for Bengaluru. People donate books, borrow them for free, renew and return them, and find nearby donation centers on a map. Librarians run the inventory from a separate admin site. The project supports **UN Sustainable Development Goal 4: Quality Education** by making books available to students who cannot afford to buy every title.

## Features

**For members**
- Browse and search the catalogue by title, author, ISBN, category and center
- Request books, renew a loan once, cancel a pending request
- Donate books and choose a drop-off center
- Share live location while on the way to a center, so the librarian knows when you arrive
- Find donation centers on a Google Map locked to Bengaluru, with directions and "centers near me"
- See due dates, overdue flags and fines in one place
- Edit profile, verify email, reset password

**For librarians** (separate site at `/admin/`)
- Add books with categories, copies, a center and an optional cover photo
- Approve, reject and receive donations
- Issue loans, record returns, charge a fine for damaged books
- Watch donors arrive on a live map with distance and ETA
- Add and remove donation centers by clicking the map
- Send overdue reminders by email, automatically once a day

**Under the hood**
- Firebase Authentication (email and password, optional Google sign-in)
- Librarian access by approval: a request is emailed to one approver
- Each physical copy is tracked separately, and a copy can never have two active loans
- Email notifications for overdue books, damage fines and librarian requests

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | JavaScript modules, Tailwind CSS (CDN), Material Symbols |
| Backend | Node.js 18+, Express |
| Database | PostgreSQL |
| Auth | Firebase Authentication, verified on the server with `firebase-admin` |
| Maps | Google Maps JavaScript API |
| Email | Nodemailer (Gmail SMTP) |

## Project structure

```
bookbridge/
├── server.js          API, business rules, email, token check
├── schema.sql         Database tables (created automatically at startup)
├── package.json
├── .env.example       Template for your settings
└── public/
    ├── index.html, login.html, donate.html,
    │   centers.html, mybooks.html, profile.html     Member site
    ├── admin/
    │   ├── index.html, login.html,
    │   │   centers.html, profile.html               Librarian site
    └── js/                                          One script per page + shared.js
```

## Getting started

### Prerequisites
- [Node.js](https://nodejs.org) 18 or newer
- [PostgreSQL](https://www.postgresql.org/download/) with an empty database named `bookbridge`
- A [Firebase](https://console.firebase.google.com) project
- A Google Cloud project with the Maps JavaScript API enabled
- A Gmail account with an App Password (optional, for sending email)

### 1. Clone and install
```bash
git clone https://github.com/YOUR-USERNAME/bookbridge.git
cd bookbridge
npm install
```

### 2. Set up Firebase
1. Create a project in the Firebase console.
2. Open **Build, then Authentication, then Get started, then Sign-in method**, and enable **Email/Password**. Enable **Google** too if you want that button.
3. Open **Project settings, then Your apps**, add a **Web app**, and copy `apiKey`, `projectId` and `appId`.

### 3. Set up Google Maps
1. In Google Cloud, enable the **Maps JavaScript API** and create an API key.
2. Restrict the key to your website addresses (for example `http://localhost:3000/*`).

### 4. Configure your environment
Copy the template and fill it in:
```bash
cp .env.example .env
```

| Setting | Meaning |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string, e.g. `postgres://postgres:PASSWORD@127.0.0.1:5432/bookbridge`. Encode special characters in the password (`@` becomes `%40`) |
| `DATABASE_SSL` | `false` locally, `true` for some hosted databases |
| `PORT`, `APP_URL` | Server port and public address (used in approval links) |
| `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY`, `FIREBASE_APP_ID` | From your Firebase web app |
| `ADMIN_EMAILS` | Addresses that become librarians once their email is verified |
| `ADMIN_APPROVER_EMAIL` | The one inbox that decides librarian requests |
| `GOOGLE_MAPS_API_KEY` | Your Maps key |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Email sending. Leave blank and emails are printed in the terminal instead |

### 5. Run
```bash
npm start
```
Wait for `BookBridge running`. The database tables are created automatically.

| Site | Address |
|---|---|
| Members | http://localhost:3000/ |
| Librarians | http://localhost:3000/admin/ |

### 6. Create your first librarian
1. Open `http://localhost:3000/admin/login.html` and choose **Request librarian access**.
2. Use the exact address you put in `ADMIN_EMAILS`.
3. Click the verification link Firebase emails you, then sign in again. The Librarian Desk appears.

Everyone else registers on the member site. To become a librarian they request access, and the approver gets an email with Approve and Reject buttons.

## Testing the main flow
1. As a librarian, add a donation center and a few books.
2. As a member (use a private window), request a book.
3. As the librarian, issue it. The member sees the due date and a Renew button.
4. As a member, donate a book and tap "I'm on my way". The donor appears on the librarian radar.
5. As the librarian, receive the donation. The book appears in the catalogue.
6. Record a return as damaged with a fine. The borrower is emailed.

Two people can only be logged in at once in separate browser profiles or a private window, because the browser keeps one login per profile.

## Deploying (Render example)
1. Push the repository to GitHub (see the security notes below).
2. On Render, create a **PostgreSQL** database and a **Web Service** from the repository. Build command: `npm install`. Start command: `npm start`.
3. Add the settings from the table above in the service's **Environment** section. Set `APP_URL` to your Render address.
4. In Firebase, add your Render domain under **Authentication, then Settings, then Authorized domains**.
5. Add your Render address to your Google Maps key restrictions.

## Security notes
- **Never commit `.env`.** It is already listed in `.gitignore`. Check with `git status` before every push.
- Passwords are handled by Firebase and never stored by BookBridge.
- Roles are checked on the server for every request. Librarian routes also require a verified email.
- Location sharing is the donor's choice, visible only to librarians, and deleted when the donation closes.
- If a secret is ever pushed by mistake, treat it as exposed and replace it (new password, new key).

## Known limitations
- Exchange and Impact pages are not built yet. The API supports them.
- Location sharing only works while the donor's page stays open, and the ETA is a straight-line estimate.
- Fines are entered by the librarian, not calculated per day.
- Cover photos are stored in the database, which suits a community pilot, not thousands of books.

## Roadmap
- Exchange and Impact pages
- Search-by-address when adding centers
- QR or barcode check-in for physical copies
- Multilingual interface (English and Kannada)

## License
Add a license of your choice, for example MIT, before making the repository public.
