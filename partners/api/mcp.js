import { makeHandler } from "../partners/handler.js";
import { SITE, CALLER } from "../config.js";
import { store } from "../store.js";
const handler = makeHandler({ site: SITE, caller: CALLER, store });
export { handler as POST, handler as OPTIONS, handler as GET };
