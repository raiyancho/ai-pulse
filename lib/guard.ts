import { env } from "cloudflare:workers";
import { guard as check } from "./security";

// Hosts beyond this Mac that may open the app: PULSE_ALLOWED_HOSTS in .dev.vars, comma-separated (for example your Mac's
// private Tailscale name, your-mac.tail1234.ts.net). Unset means this Mac only.
export const allowedHosts=()=>(env.PULSE_ALLOWED_HOSTS??"").split(",").map(h=>h.trim().toLowerCase()).filter(Boolean);
export function guard(request:Request,write=false){check(request,write,allowedHosts());}
