import type { NextConfig } from "next";

const headers = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg", "imapflow", "nodemailer", "mailparser"],
  outputFileTracingIncludes: { "/**": ["./db/migrations/*.sql"] },
  outputFileTracingExcludes: { "/**": ["./*.pdf", "./*.zip", "./*.jpg", "./*.md", "./.env*", "./.data/**", "./tests/**"] },
  async headers() {
    return [{ source: "/:path*", headers }];
  },
};

export default config;
