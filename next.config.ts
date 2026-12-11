import type { NextConfig } from "next";

// Default settings. The browser reads data files from public/data. The one
// piece of server code is app/api/detail/route.ts (the full-detail view).
const nextConfig: NextConfig = {
  // Don't let `next dev` write AGENTS.md (instructions for AI tools);
  // CLAUDE.md is the project's only rulebook (DECISIONS.md, 2026-12-10).
  agentRules: false,
};

export default nextConfig;
