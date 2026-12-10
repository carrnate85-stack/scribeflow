// The starter's optional database helper is not used by the local dictation app.
declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
  }
}
