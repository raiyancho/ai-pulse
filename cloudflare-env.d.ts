declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    SEC_USER_AGENT?: string;
    CLOUDFLARE_API_TOKEN?: string;
    PULSE_ALLOWED_HOSTS?: string;
    PORTFOLIO_LAB_URL?: string;
  }
}
