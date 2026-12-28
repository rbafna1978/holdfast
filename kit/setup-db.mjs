// Creates the bookings table. Safe to run again. Usage: node kit/setup-db.mjs (reads DATABASE_URL, or .env.local)
import { existsSync, readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (!URL.canParse(process.env.DATABASE_URL ?? "")) { console.error("DATABASE_URL is missing or is not a postgresql:// address."); process.exit(2); }
const sql = neon(process.env.DATABASE_URL), schema = readFileSync(new URL("./schema.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
for (const statement of schema.split(";").map(s => s.trim()).filter(Boolean)) await sql.query(statement);
console.log("Table ready.");
