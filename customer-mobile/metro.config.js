const { getDefaultConfig } = require("expo/metro-config");
const { withNativewind } = require("nativewind/metro");

/** @type {import("expo/metro-config").MetroConfig} */
const config = getDefaultConfig(__dirname);
const isolatedEntry = { b3: 'trackB3Entry', b42: 'trackB42Entry' }[process.env.FITPOD_ISOLATED_ENTRY];
if (isolatedEntry) {
  const rewrite = config.server.rewriteRequestUrl;
  config.server.rewriteRequestUrl = url => {
    const rewritten = rewrite(url);
    if (!/[?&]dev=true(?:&|$)/.test(rewritten)) return rewritten;
    return rewritten.replace(/\/index\.bundle(?=\?)/, `/scripts/${isolatedEntry}.bundle`);
  };
}

module.exports = withNativewind(config);
