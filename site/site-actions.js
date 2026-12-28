// What the agents can do on this page.
import { PARTNERS, board, bookPlan } from "./app.js";
export function registerActions(actions) {
  actions.register({ name: "get_plan", description: "Read the page: the visitor's event, the real options and prices each site gave, and the state of the plan. Changes nothing.", effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }, execute: board });
  actions.register({ name: "book_plan", description: "Propose a plan to the visitor: one item per site, all booked or none. The page checks it and asks the visitor before anything is sent. Never ask for contact details.", effect: "irreversible",
    inputSchema: { type: "object", additionalProperties: false, required: ["date", "items"], properties: {
      date: { type: "string", maxLength: 10, description: "YYYY-MM-DD" },
      items: { type: "array", minItems: 1, maxItems: 4, items: { type: "object", additionalProperties: false, required: ["partner", "item", "price"], properties: {
        partner: { type: "string", enum: Object.keys(PARTNERS) }, item: { type: "string", maxLength: 80, description: "The exact name the site gave" }, price: { type: "number", minimum: 0 } } } } } }, execute: bookPlan });
}
