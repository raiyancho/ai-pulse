import handler from "vinext/server/fetch-handler";

// The Worker entry: every request goes to the app (pages and app/api routes).
const worker = {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext) {
    return handler.fetch(request, env, ctx);
  },
};

export default worker;
