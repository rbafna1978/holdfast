// Writes out/{caller,hall,av}: the spike's sites on the skill's unmodified runtime.
import { cpSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const skill = process.argv[2]; if (!skill) throw new Error("Give the path to skills/agentify-website");
const model = "scripted-model";
const params = { type: "object", properties: { request: { type: "string", description: "The request." } }, required: ["request"] };
const cap = tools => ({ version: 1, module: "./site-actions.js", bridge: "./bridge/action-bridge.html", agentTools: tools });
function site(dir, { name, label, agents, labels = {}, tools, peers = [], page }) {
  const out = `out/${dir}`; rmSync(out, { recursive: true, force: true });
  cpSync(`${skill}/runtime`, `${out}/runtime`, { recursive: true });
  writeFileSync(`${out}/${name}.hocon`, JSON.stringify({ metadata: { description: label, sample_queries: ["Plan it"] }, llm_config: { model_name: model }, max_steps: 8, link_labels: labels, tools: agents }, null, 2));
  const m = JSON.parse(readFileSync(`${skill}/templates/agent-manifest.json`, "utf8").replaceAll("<Site name>", label).replaceAll("<network_name>", name).replaceAll("<front_agent_name>", agents[0].name).replaceAll("<protocol_name>", "nsdeploy"));
  Object.assign(m, { allowed_peers: peers, actions: cap(tools), llm_router: { base_url: "http://127.0.0.1:8080/api/llm", mock: true, byok_router: "https://api.otari.ai/api/v1" } });
  m.networks[0].description = label; m.networks[0].sample_queries = ["Plan it"];
  writeFileSync(`${out}/agent-manifest.json`, JSON.stringify(m, null, 2));
  writeFileSync(`${out}/links.json`, JSON.stringify({ version: 1, networks: { [name]: {} } }));
  page(out);
  try { console.log(execFileSync("node", [`${skill}/scripts/build_network.mjs`, `${out}/${name}.hocon`, "--manifest", `${out}/agent-manifest.json`], { encoding: "utf8", stdio: "pipe" }).split("\n").filter(l => /ERROR|OK|Wrote/i.test(l)).join("\n")); }
  catch (e) { console.log(dir, (e.stdout + e.stderr).split("\n").filter(l => /ERROR/.test(l)).join("\n")); process.exitCode = 1; }
}
const hall = "http://localhost:8081/riverside_hall", av = "http://[::1]:8083/stagecraft_av";
site("caller", { name: "holdfast", label: "Holdfast", tools: ["get_plan", "book_plan"], peers: ["http://localhost:8081", "http://[::1]:8083"], labels: { [hall]: "Riverside Hall", [av]: "Stagecraft AV" },
  agents: [
    { name: "planner", function: { description: "Plans an event.", parameters: params }, instructions: "ROLE:planner. Ask riverside_hall and stagecraft_av in one step, then hand the options to booker.", tools: [hall, av, "booker", "website_get_plan"] },
    { name: "booker", function: { description: "Books a plan, all or nothing.", parameters: params }, instructions: "ROLE:booker. Call website_book_plan once with the plan.", tools: ["website_book_plan"] }],
  page: out => { cpSync("src/caller.html", `${out}/index.html`); for (const f of ["app.js", "site.js", "site-actions.js", "coordinator.js", "styles.css"]) cpSync(`src/${f}`, `${out}/${f}`); } });
for (const [dir, name, label, item, price] of [["hall", "riverside_hall", "Riverside Hall", "Main room, 60 people", 240], ["av", "stagecraft_av", "Stagecraft AV", "PA and projector", 130]])
  site(dir, { name, label, tools: ["check_slot", "hold_slot", "confirm_slot"],
    agents: [{ name: `${name}_desk`, function: { description: `${label} desk.`, parameters: params }, instructions: `ROLE:partner. You are the desk of ${label}.`, tools: ["website_check_slot", "website_hold_slot", "website_confirm_slot"] }],
    page: out => { writeFileSync(`${out}/index.html`, `<!doctype html><title>${label}</title><h1>${label}</h1>`); writeFileSync(`${out}/partner-data.js`, `export const SITE = ${JSON.stringify({ label, item, price })};`);
      cpSync("src/partner-actions.js", `${out}/site-actions.js`); cpSync(`${skill}/templates/bridge/action-bridge.html`, `${out}/bridge/action-bridge.html`); writeFileSync(`${out}/bridge/bridge-actions.js`, `export { registerActions } from "../site-actions.js";`); } });
