/** @type {import('next').NextConfig} */
const peak = process.env.PEAK_ORIGIN
module.exports = {
  reactStrictMode: true,
  async rewrites() {
    return peak ? [
      {source:'/peak',destination:peak+'/'},
      {source:'/peak/:path+',destination:peak+'/:path+'}
    ] : []
  }
}
