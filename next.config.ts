import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ['@electric-sql/pglite'],
  // Make sure fixtures + migrations ship with serverless functions on Vercel.
  outputFileTracingIncludes: {
    '/**/*': ['./fixtures/**/*', './db/migrations/**/*', './data/processed/**/*'],
  },
};
export default config;
