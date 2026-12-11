# Idea Lelo Store — Digital Product Storefront & Admin Panel

A mobile-responsive digital product store (`@idea.lelo`) built for **GitHub + Vercel** deployment with **server-verified Razorpay checkout** (so paid download links are never exposed before payment).

## Security Highlights (Vercel)
- **Hidden Paid Links**: `/api/products` strips `downloadLinks` and `downloadUrl` from all paid products (`salePrice > 0`) before sending data to the browser, and `vercel.json` rewrites `/data/products.json` to `/api/products`.
- **Server-Side Razorpay Verification**:
  - `/api/create-order` creates a Razorpay Order using server-side `RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET` and the real price from `data/products.json`.
  - `/api/verify-payment` verifies the HMAC-SHA256 `razorpay_signature` before returning the unlocked `downloadLinks`.

## Deploy on Vercel (From GitHub)
1. Push this project to a GitHub repository.
2. Go to **Vercel → Add New Project → Import your GitHub Repo**.
3. In **Vercel Project → Settings → Environment Variables**, add:
   - `RAZORPAY_KEY_ID` = `rzp_live_...` (or `rzp_test_...`)
   - `RAZORPAY_KEY_SECRET` = `your_razorpay_key_secret`
4. Deploy!
5. Open `/admin31` to manage products, categories, custom corner badges, and multiple download links, then use **GitHub Pages / Repo Sync** to commit `data/products.json` (Vercel auto-redeploys in ~20s).
