# Consent-window spike (throwaway)

Question: how many cards and windows does a visitor see when one plan books two partners?

    node make.mjs <path to agentic-web/skills/agentify-website>   # writes out/
    node server.mjs                                                # three sites, three origins
    npm i && node drive.mjs                                        # counts both flows in Chrome

- One-step flow: http://127.0.0.1:8080/
- Baseline (reference runtime's windows): http://127.0.0.1:8080/?mode=baseline

The model is scripted (server.mjs). The runtime is the skill's, copied unmodified.

Unknown-case tests (real HTTP partners on ports 8080, 8081, 8083): `node --test unknown.test.mjs`
