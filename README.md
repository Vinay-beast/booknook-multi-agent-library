# BookNook — Multi-Agent Reading, Visualization and E-Library System

An online bookstore where users can buy, rent and gift books, read them online, and get book recommendations. It also supports searching for a book from an image and includes an admin panel for managing books and orders.

[Visit BookNook](https://vinay-beast.github.io/booknook-multi-agent-library/) | [Old frontend](https://vinay-beast.github.io/booknook-multi-agent-library/legacy/)

## Built with

React, Vite and Tailwind CSS on the frontend, with a Node.js and Express backend. Neon hosts the PostgreSQL database. Firebase handles Google sign-in, Azure stores files and handles OCR, Groq powers the book assistants, and Razorpay handles payments.

## Folders

| Folder | Contents |
| --- | --- |
| `frontend-react/` | Main React frontend |
| `frontend/` | Older HTML, CSS and JavaScript frontend |
| `backend/` | Express API |

## Start with an empty Neon database

1. In Neon, choose Connect and select the new branch, database and role. Enable pooling. Use the complete connection string including SSL parameters for DATABASE_URL in Render and in backend/.env for local runs. Use the same database for both if you want them to share data.
2. Before switching databases, generate a fresh JWT_SECRET in Render so old account sessions cannot refer to reused IDs. Sign out of the old site. Keep all backend credentials out of Git and Vite.
3. To initialize immediately, run [backend/db/schema.sql](backend/db/schema.sql) in the Neon SQL Editor on the selected database. Alternatively, the updated backend initializes Neon on startup, or you can run `npm run db:init` locally. The role must have permission to create tables and indexes. There are no demo users, migrated records or destructive resets.
4. Deploy the updated backend and frontend. Use `backend` as the Render root, `npm ci` for build, `npm start` for startup and `/live` for the platform health probe. `/api/health` tests the catalog table. `/api/books` should return an empty list before you add books.
5. Register your account. Confirm the account ID and email in Neon, then promote just that account with the SQL below. Change both sample values. Restart the backend or allow the five-minute user cache to expire, then sign out and back in.

```sql
SELECT id, name, email FROM users ORDER BY id;
UPDATE users SET is_admin = true
WHERE id = 1 AND email = 'your-account@example.com'
RETURNING id, email, is_admin;
```

## Check the assistants

Render builds run short synthetic provider checks during npm install. These can use API quota. The health endpoint at `/api/health` reports the running commit and timestamped build results. Polling it does not call the AI providers. Use the admin panel for a fresh runtime check.

Use **Admin / Dashboard / Test all services** to check the running server. Local CLI checks use local values. Groq and Gemini send short test prompts. Azure checks read metadata. A failed Azure Search count may also mean the index has not been created yet.

Upload a text PDF in the admin book form. Indexing continues after the upload response. Check the indexed page count before trying a page photo. The app extracts PDF text locally and uses Azure OCR for scans when available. The PostgreSQL page index stores extracted page text and counts toward database storage. The new catalog does not import legacy blob contents.

For image search, Azure OCR falls back to bundled English Tesseract. Recognized text goes through Azure AI Search, then PostgreSQL page and title matching. Groq suggests a title if those checks miss or fail. If no text can be read, the image can be sent to Groq vision directly. The result shows which provider was used. A suggestion is not proof of a catalog match. Use only material you can send to these services. Set GROQ_VISION_MODEL to override the vision model.

If a provider is unavailable, recommendations can show popular books, shopping understands simple commands such as "rent Dune for 30 days", and support can show order records. Gemini summaries can fall back to Groq. When both model providers fail, new AI summaries are unavailable.

## Run locally

Use Node.js 22.16 or later in the 22.x series and install the dependencies:

```sh
npm --prefix frontend-react ci
npm --prefix backend ci
```

Set your backend credentials in `backend/.env`. For local development, include http://localhost:3000 in FRONTEND_URLS and set `VITE_API_URL=http://localhost:5000/api` in `frontend-react/.env`.

Start the backend and frontend in separate terminals:

```sh
npm run dev:backend
npm run dev
```

## Build and hosting

```sh
npm run build
npm run preview
```

The build puts both frontends in `dist/`. GitHub Actions publishes them to GitHub Pages. The backend runs on Render from the `backend/` folder, using `npm ci` to install dependencies and `npm start` to run the server.

## Verification

Use Node.js 22 from the repository root after installing dependencies.

| Command | Coverage |
| --- | --- |
| `npm test` | Local fixtures for the AI pipelines, PDF summaries, indexing, requests and checkout. No live database or payment calls. |
| `npm run build` | Production React build and legacy assets. |
| `npm run check:agents` | Live provider checks with backend credentials. Sends short synthetic Groq and Gemini prompts that can use quota. Reads Azure OCR metadata, the book container properties and the search index count. |

The live checks exit with a nonzero status if any provider fails. They do not rebuild indexes or access PostgreSQL. Local credentials can differ from Render settings.

Groq powers recommendations, shopping, support and book identification. Image search also needs Azure Document Intelligence. Indexing requires Azure Blob Storage, Document Intelligence and Azure AI Search. Gemini generates summaries. Optional model overrides are `GROQ_MODEL` and `GEMINI_MODEL`.

The client caches up to 12 catalog responses for 15 seconds and clears them on writes and account changes. The summary service checks book access on every request and keeps up to 100 results in memory for 10 minutes. The reader's refresh button requests a fresh summary.

## Checkout and background processing

Use Node 22.16 or newer in the Node 22 series. React imports the pricing module from
`backend/pricing.mjs`. Build from a checkout containing both folders. Deploy the backend
before publishing the matching React build. Startup on Neon or local PostgreSQL
applies pending migrations from `backend/db/init.js`. The database role needs permission
to create the migration table and add the columns and indexes in `002-jobs.sql`.

- Checkout confirms purchases, rental terms and gift recipients separately. Prices
  round to paise per unit. A 30-day rental costs 35% and a 60-day rental costs 50%.
  COD adds INR 10 for purchases. A retry of the same checkout in the open page
  reuses its reservation.
- Configure `RAZORPAY_WEBHOOK_SECRET` in the backend to receive signed capture and
  failure events. The normal checkout verification route also confirms captures.
  Order activity triggers cleanup. Unlinked reservations expire after 30 minutes.
  After 24 hours, linked reservations require a provider check before release.
  Late captures enter payment review. Admin cleanup retains linked records.
- Confirmations use `AZURE_LOGIC_APP_URL` after payment or COD confirmation.
  Delivery may retry up to five attempts. Deduplicate on the `Idempotency-Key` header
  in the receiving workflow. PDF indexing retries transient failures up to three
  attempts. Refresh the admin Books tab to see the current indexing status.
  The backend checks for work at startup and on relevant requests. Jobs can be
  delayed while the host sleeps.
