import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ['@electric-sql/pglite', '@langfuse/otel', '@langfuse/tracing', '@opentelemetry/sdk-node'],
  // Make sure fixtures + migrations ship with serverless functions on Vercel.
  outputFileTracingIncludes: {
    '/**/*': ['./fixtures/**/*', './db/migrations/**/*', './data/processed/**/*', './config/**/*'],
  },
};
export default config;
