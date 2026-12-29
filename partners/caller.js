// Turns the caller's network address into a code that can be counted but not read back. The address is never stored.
// Vercel sets X-Forwarded-For itself and overwrites what the caller sent. Elsewhere, only trust it behind such a proxy.
import { createHmac } from "node:crypto";
export function callerKey(request, secret) {
  let ip = request.headers.get("X-Forwarded-For")?.split(",")[0].trim().toLowerCase(); if (!ip) return null;
  ip = ip.replace(/^::ffff:(?=\d+\.)/, "");
  if (ip.includes(":")) { // one household or office gets a whole /64, so those count as one caller
    const [head, tail] = ip.split("::"), a = head ? head.split(":") : [], b = tail ? tail.split(":") : [];
    ip = [...a, ...Array(Math.max(0, tail === undefined ? 0 : 8 - a.length - b.length)).fill("0"), ...b].slice(0, 4).map(h => h.replace(/^0+(?=.)/, "")).join(":");
  }
  return createHmac("sha256", secret).update(ip).digest("hex").slice(0, 32);
}
