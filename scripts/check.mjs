// Runs the official checks and the contract check on dist/, served locally. Usage: npm run check
import { existsSync, readFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { start } from "./dev.mjs";
const SKILL = "vendor/agentify-website", origins = JSON.parse(readFileSync("origins.json", "utf8")).local, partners = Object.keys(origins).filter(k => k !== "site");
const run = (name, args) => new Promise(r => execFile("node", args, { maxBuffer: 1e8 }, (e, out, err) => { console.log(`${e ? "FAIL" : "ok  "} ${name}`); if (e) console.log(out + err); r(!e); }));
const sites = await start();
const results = await Promise.all([
  ...(existsSync("dist/site") ? [["site", "holdfast"]] : []).concat(partners.map(p => [p, p])).map(([dir, net]) => run(`build_network --check ${dir}`, [`${SKILL}/scripts/build_network.mjs`, `dist/${dir}/public/${net}.hocon`, "--manifest", `dist/${dir}/public/agent-manifest.json`, "--check"])),
  ...partners.map(p => run(`check_partner ${p}`, [`${SKILL}/scripts/check_partner.mjs`, `${origins[p]}/${p}`, "--origin", origins.site])),
  ...partners.map(p => run(`check-contract ${p}`, ["kit/check-contract.mjs", `${origins[p]}/mcp`, "--origin", origins.site])),
]);
await Promise.all(Object.values(sites).map(s => s.close()));
process.exit(results.every(Boolean) ? 0 : 1);
