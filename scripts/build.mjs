// Writes a folder for the site and for each partner, ready to deploy on its own: in dist/, or in dist-live/ for "live",
// so that running the tests never replaces a live build. Usage: node scripts/build.mjs [local|live]
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { instructions } from "../partners/template/network.mjs";
import { booker, planner } from "../site/network.mjs";
import { FAULTS } from "../partners/faults.js";
const SKILL = "vendor/agentify-website", target = process.argv[2] ?? "local", origins = JSON.parse(readFileSync("origins.json", "utf8"))[target];
if (!origins) throw new Error(`origins.json has no "${target}"`);
const DIST = target === "local" ? "dist" : `dist-${target}`;
// Empties a folder, but keeps Vercel's link to its project.
const empty = out => { if (existsSync(out)) for (const f of readdirSync(out)) if (f !== ".vercel") rmSync(`${out}/${f}`, { recursive: true }); };
const PARTNERS = Object.keys(origins).filter(k => k !== "site").map(id => JSON.parse(readFileSync(`partners/data/${id}.json`, "utf8")));
const read = f => readFileSync(f, "utf8"), json = (f, v) => writeFileSync(f, `${JSON.stringify(v, null, 2)}\n`);
const html = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`), request = { type: "object", properties: { request: { type: "string", description: "The request in plain language." } }, required: ["request"] };

const serverPackage = { private: true, type: "module", engines: { node: "24.x" }, dependencies: { "@neondatabase/serverless": JSON.parse(read("package-lock.json")).packages["node_modules/@neondatabase/serverless"].version } };

// The files every agent site publishes: the network, its manifest, the bridge and the unchanged runtime.
async function agentSite(out, { name, label, description, queries, agents, labels = {}, actions, module, peers = [], router, color = "#1d2a6d" }) {
  const pub = `${out}/public`;
  cpSync(`${SKILL}/runtime`, `${pub}/runtime`, { recursive: true });
  writeFileSync(`${pub}/${name}.hocon`, JSON.stringify({ metadata: { description, sample_queries: queries }, llm_config: { model_name: "alibaba/qwen3.8-flash" }, max_steps: 8, link_labels: labels, tools: agents }, null, 2));
  const m = JSON.parse(read(`${SKILL}/templates/agent-manifest.json`).replaceAll("<Site name>", label).replaceAll("<network_name>", name).replaceAll("<front_agent_name>", agents[0].name).replaceAll("<protocol_name>", "nsdeploy"));
  Object.assign(m.networks[0], { description, sample_queries: queries });
  if (peers.length) m.peer_policy.note = "Calls the partner sites in allowed_peers after the visitor agrees.";
  Object.assign(m, { allowed_peers: peers, actions: { ...m.actions, module, agentTools: actions }, ...(router && { llm_router: router }), theme: { primary: color } });
  json(`${pub}/agent-manifest.json`, m); json(`${pub}/links.json`, { version: 1, networks: { [name]: {} } });
  const { stdout } = await promisify(execFile)("node", [`${SKILL}/scripts/build_network.mjs`, `${pub}/${name}.hocon`, "--manifest", `${pub}/agent-manifest.json`]).catch(e => { throw new Error(`${name}: ${e.stdout}${e.stderr}`); });
  // Chat forms are off on purpose: the page's own board and dialog do that job.
  // Local addresses are expected in a local build.
  for (const w of stdout.split("\n").filter(l => /warn/i.test(l) && !/"cruse" block/.test(l) && !(target === "local" && /Before hosting/.test(l)))) console.log(`${name}: ${w}`);
  const cors = ["agent-manifest.json", `${name}.network.json`, "links.json", "agent-mcp.json", ".well-known/nsdeploy.json", ".well-known/nsdeploy-agent.json"];
  return [...cors.map(f => ({ source: `/${f}`, headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] })),
    { source: "/runtime/sandbox-worker.js", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'" }] }];
}

async function partner(site) {
  const out = `${DIST}/${site.id}`, pub = `${out}/public`; empty(out); mkdirSync(`${pub}/bridge`, { recursive: true });
  const fill = { ...site, caller: origins.site, options: site.options.map(o => `<li><b>${html(o.item)}</b><span>${html(o.detail)}. Up to ${o.capacity} people.</span><b>$${o.price}</b></li>`).join("\n") };
  writeFileSync(`${pub}/index.html`, read("partners/template/index.html").replace(/\{\{(\w+)\}\}/g, (_, k) => (k === "options" ? fill[k] : html(fill[k]))));
  cpSync("partners/template/styles.css", `${pub}/styles.css`); for (const f of ["bridge-actions.js", "hold-window.js"]) cpSync(`partners/template/${f}`, `${pub}/bridge/${f}`);
  writeFileSync(`${pub}/site.js`, `export const SITE = ${JSON.stringify({ label: site.label, color: site.color })}, CALLER = ${JSON.stringify(origins.site)};\n`);
  const headers = await agentSite(out, { name: site.id, label: site.label, description: `${site.label} offers ${site.offers}. This desk says what is on offer for a date and what it costs.`, queries: ["What do you have for 60 people on 2027-02-12?"], module: "./bridge/bridge-actions.js", actions: ["check_options"], color: site.color,
    agents: [{ name: `${site.id}_desk`, function: { description: `The desk of ${site.label}, which offers ${site.offers}.`, parameters: request }, instructions: instructions(site), tools: ["website_check_options"] }] });
  cpSync("partners/api", `${out}/api`, { recursive: true }); cpSync("partners/store.js", `${out}/store.js`);
  for (const f of ["handler.js", "faults.js", "caller.js"]) cpSync(`partners/${f}`, `${out}/partners/${f}`);
  for (const f of ["partner.js", "store-sql.js"]) cpSync(`kit/${f}`, `${out}/kit/${f}`);
  writeFileSync(`${out}/config.js`, `export const SITE = ${JSON.stringify(site)}, CALLER = ${JSON.stringify(origins.site)};\n`);
  json(`${out}/package.json`, serverPackage);
  json(`${out}/vercel.json`, { rewrites: [{ source: "/mcp", destination: "/api/mcp" }], crons: [{ path: "/api/purge", schedule: "0 9 * * *" }], headers });
}
async function holdfast() {
  const out = `${DIST}/site`, pub = `${out}/public`, url = p => `${origins[p.id]}/${p.id}`; empty(out); mkdirSync(pub, { recursive: true });
  for (const f of ["index.html", "styles.css", "icon.svg", "fonts", "app.js", "board.js", "claims.js", "needs.js", "site.js", "site-actions.js", "window-flow.js"]) cpSync(`site/${f}`, `${pub}/${f}`, { recursive: true });
  for (const f of ["coordinator.js", "check-plan.js", "client.js", "journal.js"]) cpSync(`kit/${f}`, `${pub}/kit/${f}`);
  writeFileSync(`${pub}/config.js`, `export const PARTNERS = ${JSON.stringify(Object.fromEntries(PARTNERS.map(p => [p.id, { label: p.label, offers: p.offers, origin: origins[p.id] }])))};\nexport const FAULTS = ${JSON.stringify(FAULTS)};\n`);
  const headers = await agentSite(out, { name: "holdfast", label: "Holdfast", description: "Holdfast books a room, food and AV from three sites: all of it, or none of it.", peers: PARTNERS.map(p => origins[p.id]), labels: Object.fromEntries(PARTNERS.map(p => [url(p), p.label])), module: "./site-actions.js", actions: ["get_plan", "book_plan"],
    queries: ["Book a room, food and AV for 60 people on 12 February 2027.", "What is booked right now?", "Can you take my credit card?"],
    router: { base_url: `${origins.site}/api/llm`, mock: true, byok_router: "https://api.otari.ai/api/v1" },
    agents: [{ name: "planner", function: { description: "Plans an event across three booking sites.", parameters: request }, instructions: planner, tools: [...PARTNERS.map(url), "booker", "website_get_plan"] },
      { name: "booker", function: { description: "Proposes the plan to the visitor and books it, all or nothing. Nothing is booked until this is called. Give the date and, for each site, its tool name, the exact option name and the exact price.", parameters: request }, instructions: booker, tools: ["website_book_plan", "website_get_plan"] }] });
  cpSync("site/api", `${out}/api`, { recursive: true }); for (const f of ["needs.js", "plans.js", "plans-api.js"]) cpSync(`site/${f}`, `${out}/${f}`); cpSync("partners/caller.js", `${out}/partners/caller.js`);
  for (const f of ["check-plan.js", "sweep.js", "coordinator.js", "client.js"]) cpSync(`kit/${f}`, `${out}/kit/${f}`);
  writeFileSync(`${out}/config.js`, `export const SITES = ${JSON.stringify(Object.fromEntries(PARTNERS.map(p => [p.id, `${origins[p.id]}/mcp`])))};\n`); json(`${out}/package.json`, serverPackage);
  // The visitor may use any AI provider over https, so connect-src allows https. Scripts come only from this site.
  const csp = `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; frame-src 'self' ${PARTNERS.map(p => origins[p.id]).join(" ")}; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  json(`${out}/vercel.json`, { rewrites: [{ source: "/api/llm/chat/completions", destination: "/api/llm" }], crons: [{ path: "/api/sweep", schedule: "0 10 * * *" }], headers: [...headers, ...["/", "/index.html"].map(source => ({ source, headers: [{ key: "Content-Security-Policy", value: csp }] }))] });
}
await Promise.all([holdfast(), ...PARTNERS.map(partner)]);
console.log(`Built site, ${PARTNERS.map(p => p.id).join(", ")} for ${target}.`);
