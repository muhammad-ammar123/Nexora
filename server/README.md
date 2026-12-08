# NEXORA server

The Express server serves the storefront and its same-origin API. MongoDB stores the product catalog, accounts, sessions, and orders. The initial catalog is seeded from `../js/products.js`; later dashboard changes are stored in MongoDB.

## Run locally

1. Install Node.js 20 or newer and start MongoDB locally, or create a MongoDB Atlas database.
2. Copy `.env.example` to `.env`. Set `MONGODB_URI` to your local or Atlas connection string and replace `SESSION_SECRET` with a private random value of at least 32 characters. Keep `.env` private and do not send database credentials in chat.
3. From the `server` directory run `npm install`, then `npm run dev`. You can also start the backend from the project root with `npm run dev`.
4. Open `http://localhost:3000`. If you use VS Code Live Server on port 5500, the frontend automatically calls the API on port 3000 and the example CORS origins allow it. Do not open the HTML files directly from disk for account or checkout actions.

## Store administration

1. Register your account at `http://localhost:3000/profile.html` if you have not already.
2. From the project root, grant administrator access to that account:
   `npm run admin:promote -- your-account@example.com`
   This command uses `server/.env` and only promotes an existing account.
3. Sign in at `http://localhost:3000/admin/` with that account.
4. Add or edit product details in the dashboard, including title, description, comma-separated keywords, category, price, color, and stock/listing settings. Use “Add new category” in the category selector to create a category when saving a product. Upload 1–4 JPG, PNG, or WebP product photos, up to 5 MB each. The first photo is the storefront cover; shoppers can view the full gallery in quick view.

The admin API checks the signed-in account role on every management request. Admin privileges are assigned by the local promotion command, not by public registration. The dashboard supports category filtering, product deletion, profile/password updates, and paginated user management with each account's purchase history. Password changes require the current password and keep the active admin session signed in. Product images are stored in `../uploads/products` and their paths and descriptions are saved with the product in MongoDB. Use the visibility control to hide a product without deleting it.

Registration and login use hashed passwords and server-managed sessions. Password resets use single-use links that expire after one hour. Order confirmations with item, payment, total, and delivery details are sent to the signed-in customer's registered email. To enable email delivery, configure `PUBLIC_BASE_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, and `SMTP_FROM` in `server/.env`; set `SMTP_USER` and `SMTP_PASS` when your mail relay requires authentication. For Gmail, use an App Password rather than your normal account password. For production, use your domain's transactional email provider and set `PUBLIC_BASE_URL` to the public HTTPS site URL. Never commit SMTP credentials or paste them into source files.

The forgot-password form intentionally gives the same response whether an account exists or not. Reset tokens are stored only as hashes, expire after one hour, and can only be used once; resetting a password invalidates existing login sessions.

Orders and receipt data are saved in MongoDB. Stock is reserved when an order is submitted and returned if a pending order is cancelled. Payment verification and delivery fulfillment are not connected, so the checkout delivery estimate is illustrative.

Existing browser-only demo profiles and orders are not migrated. Register again with your email and a password to create a server account; previous browser-only order history will not appear in the database.
