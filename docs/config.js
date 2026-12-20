// Public settings for the GitHub Pages build.
//
// The anon/publishable key is safe to expose in static HTML as long as Row Level
// Security is enabled on every table (this project uses RLS). The service_role
// key must NEVER go here or in any browser code.
//
// Fill these in from Supabase > Project settings > API, then commit this file so
// GitHub Pages can load it. Without both values, sign-in is disabled on the
// published Pages site and no separate per-browser dataset is created.
window.SUPABASE_CONFIG = {
  url: "",
  anonKey: "",
};