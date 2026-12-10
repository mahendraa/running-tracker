/** @type {import('next').NextConfig} */
const nextConfig = {
  // Self-contained build in .next/standalone: this is what the Dockerfile ships.
  output: 'standalone',
  poweredByHeader: false,
};

export default nextConfig;
