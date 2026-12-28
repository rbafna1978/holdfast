import { App, PARTNERS, bookPlan } from "./app.js";
export function registerActions(actions) {
  actions.register({ name: "get_plan", description: "Read the plan board: each item and its state.", effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }, execute: () => ({ items: App.legs }) });
  actions.register({ name: "book_plan", description: "Book every item or none. The page asks the visitor to confirm once, then places short holds at every site and confirms only if all are held. Never ask for contact details.", effect: "irreversible",
    inputSchema: { type: "object", additionalProperties: false, required: ["date", "items"], properties: {
      date: { type: "string", maxLength: 10 },
      items: { type: "array", minItems: 1, maxItems: 4, items: { type: "object", additionalProperties: false, required: ["partner", "item", "price"], properties: {
        partner: { type: "string", enum: Object.keys(PARTNERS) }, item: { type: "string", maxLength: 80 }, price: { type: "number", minimum: 0 } } } } } }, execute: bookPlan });
}
