// Bookings live in Neon. DATABASE_URL is set in Vercel only, and there is no fallback, so a missing setting fails.
import { neon } from "@neondatabase/serverless";
import { sqlStore } from "./kit/store-sql.js";
import { SITE } from "./config.js";
export const store = sqlStore(neon(process.env.DATABASE_URL), SITE.id);
