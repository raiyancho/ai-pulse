import { fileURLToPath } from "node:url";

// `npm run dev` (port 5174, for working on the app) and `npm run build` (the production build `npm start` serves).
const [command, ...args] = process.argv.slice(2);
if (!["dev", "build"].includes(command)) throw new Error("Expected dev or build.");

// Import in this process so the server keeps this PID and its signals.
const cli = new URL("../node_modules/vinext/dist/cli.js", import.meta.url);
process.argv = [process.execPath, fileURLToPath(cli), command, ...(command === "dev" ? ["--port", "5174"] : []), ...args];
await import(cli.href);
