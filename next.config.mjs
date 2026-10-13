/** @type {import('next').NextConfig} */
const nextConfig = {
  // ESLint runs separately (`npm run lint`); type errors still fail the build.
  eslint: {
    ignoreDuringBuilds: true,
  },
  experimental: {
    // Excel lead imports are parsed in the browser and sent in chunks, but a
    // chunk of a few thousand rows is still past the 1MB default.
    serverActions: { bodySizeLimit: "10mb" },
  },
};

export default nextConfig;
