// The plans live in Neon. DATABASE_URL is set in Vercel only. Without it these two endpoints fail and the rest works.
import { neon } from "@neondatabase/serverless";
import { sqlPlans } from "./kit/sweep.js";
import { plansApi } from "./plans-api.js";
import { SITES } from "./config.js";
export const api = plansApi({ store: sqlPlans(neon(process.env.DATABASE_URL)), sites: SITES, secret: process.env.DATABASE_URL });
