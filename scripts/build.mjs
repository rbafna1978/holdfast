// Writes dist/<partner>/, each folder ready to deploy on its own. Usage: node scripts/build.mjs [local|live]
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { instructions } from "../partners/template/network.mjs";
const SKILL = "vendor/agentify-website", target = process.argv[2] ?? "local", origins = JSON.parse(readFileSync("origins.json", "utf8"))[target];
if (!origins) throw new Error(`origins.json has no "${target}"`);
const PARTNERS = Object.keys(origins).filter(k => k !== "site").map(id => JSON.parse(readFileSync(`partners/data/${id}.json`, "utf8")));
const read = f => readFileSync(f, "utf8"), json = (f, v) => writeFileSync(f, `${JSON.stringify(v, null, 2)}\n`);
const html = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`), request = { type: "object", properties: { request: { type: "string", description: "The request in plain language." } }, required: ["request"] };

// The files every agent site publishes: the network, its manifest, the bridge and the unchanged runtime.
async function agentSite(out, { name, label, description, queries, agents, labels = {}, actions, module, peers = [], router }) {
  const pub = `${out}/public`;
  cpSync(`${SKILL}/runtime`, `${pub}/runtime`, { recursive: true });
  writeFileSync(`${pub}/${name}.hocon`, JSON.stringify({ metadata: { description, sample_queries: queries }, llm_config: { model_name: "alibaba/qwen3.8-flash" }, max_steps: 8, link_labels: labels, tools: agents }, null, 2));
  const m = JSON.parse(read(`${SKILL}/templates/agent-manifest.json`).replaceAll("<Site name>", label).replaceAll("<network_name>", name).replaceAll("<front_agent_name>", agents[0].name).replaceAll("<protocol_name>", "nsdeploy"));
  Object.assign(m.networks[0], { description, sample_queries: queries });
  if (peers.length) m.peer_policy.note = "Calls the partner sites in allowed_peers after the visitor agrees.";
  Object.assign(m, { allowed_peers: peers, actions: { ...m.actions, module, agentTools: actions }, ...(router && { llm_router: router }) });
  json(`${pub}/agent-manifest.json`, m); json(`${pub}/links.json`, { version: 1, networks: { [name]: {} } });
  const { stdout } = await promisify(execFile)("node", [`${SKILL}/scripts/build_network.mjs`, `${pub}/${name}.hocon`, "--manifest", `${pub}/agent-manifest.json`]).catch(e => { throw new Error(`${name}: ${e.stdout}${e.stderr}`); });
  // Chat forms are off on purpose: the page's own board and dialog do that job.
  for (const w of stdout.split("\n").filter(l => /warn/i.test(l) && !/"cruse" block/.test(l))) console.log(`${name}: ${w}`);
  const cors = ["agent-manifest.json", `${name}.network.json`, "links.json", "agent-mcp.json", ".well-known/nsdeploy.json", ".well-known/nsdeploy-agent.json"];
  return [...cors.map(f => ({ source: `/${f}`, headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] })),
    { source: "/runtime/sandbox-worker.js", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'" }] }];
}

async function partner(site) {
  const out = `dist/${site.id}`, pub = `${out}/public`; rmSync(out, { recursive: true, force: true }); mkdirSync(`${pub}/bridge`, { recursive: true });
  const fill = { ...site, caller: origins.site, options: site.options.map(o => `<li><b>${html(o.item)}</b><span>${html(o.detail)}. Up to ${o.capacity} people.</span><b>$${o.price}</b></li>`).join("\n") };
  writeFileSync(`${pub}/index.html`, read("partners/template/index.html").replace(/\{\{(\w+)\}\}/g, (_, k) => (k === "options" ? fill[k] : html(fill[k]))));
  cpSync("partners/template/styles.css", `${pub}/styles.css`); cpSync("partners/template/bridge-actions.js", `${pub}/bridge/bridge-actions.js`);
  writeFileSync(`${pub}/site.js`, `export const SITE = ${JSON.stringify({ label: site.label })}, CALLER = ${JSON.stringify(origins.site)};\n`);
  const headers = await agentSite(out, { name: site.id, label: site.label, description: `${site.label} offers ${site.offers}. This desk says what is on offer for a date and what it costs.`, queries: ["What do you have for 60 people on 2027-02-12?"], module: "./bridge/bridge-actions.js", actions: ["check_options"],
    agents: [{ name: `${site.id}_desk`, function: { description: `The desk of ${site.label}, which offers ${site.offers}.`, parameters: request }, instructions: instructions(site), tools: ["website_check_options"] }] });
  cpSync("partners/api", `${out}/api`, { recursive: true }); cpSync("partners/store.js", `${out}/store.js`);
  for (const f of ["handler.js", "faults.js"]) cpSync(`partners/${f}`, `${out}/partners/${f}`);
  for (const f of ["partner.js", "store-sql.js"]) cpSync(`kit/${f}`, `${out}/kit/${f}`);
  writeFileSync(`${out}/config.js`, `export const SITE = ${JSON.stringify(site)}, CALLER = ${JSON.stringify(origins.site)};\n`);
  json(`${out}/package.json`, { private: true, type: "module", engines: { node: "24.x" }, dependencies: JSON.parse(read("package.json")).dependencies });
  json(`${out}/vercel.json`, { rewrites: [{ source: "/mcp", destination: "/api/mcp" }], crons: [{ path: "/api/purge", schedule: "0 9 * * *" }], headers });
}
await Promise.all(PARTNERS.map(partner));
console.log(`Built ${PARTNERS.map(p => p.id).join(", ")} for ${target}.`);
