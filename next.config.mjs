/** @type {import('next').NextConfig} */
const nextConfig = {
  // Pages moved to /archive: keep old links and bookmarks working
  async redirects() {
    return [
      { source: "/blog-attribution", destination: "/archive/blog-attribution", permanent: false },
      { source: "/icp-sourcing", destination: "/archive/icp-sourcing", permanent: false },
      { source: "/funnel/mql", destination: "/archive/mql", permanent: false },
      { source: "/self-serve", destination: "/archive/self-serve", permanent: false },
    ]
  },
}

export default nextConfig
