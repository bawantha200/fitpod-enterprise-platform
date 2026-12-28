const { getDefaultConfig } = require("expo/metro-config");
const { withNativewind } = require("nativewind/metro");

/** @type {import("expo/metro-config").MetroConfig} */
const config = getDefaultConfig(__dirname);
const isolatedEntry = { b3: 'trackB3Entry', b42: 'trackB42Entry', booking06: 'bookingOptionsEntry' }[process.env.FITPOD_ISOLATED_ENTRY];
if (isolatedEntry) {
  const rewrite = config.server.rewriteRequestUrl;
  config.server.rewriteRequestUrl = url => {
    const rewritten = rewrite(url);
    if (!/[?&]dev=true(?:&|$)/.test(rewritten)) return rewritten;
    return rewritten.replace(/\/index\.bundle(?=\?)/, `/scripts/${isolatedEntry}.bundle`);
  };
}

const nativewindConfig = withNativewind(config);
const nativewindResolveRequest = nativewindConfig.resolver.resolveRequest;
if (process.env.EXPO_PUBLIC_FITPOD_PROFILE === 'lan' && process.env.EXPO_PUBLIC_FITPOD_LAN_METRO_URL) {
  const { createPayHereDiagnosticMiddleware } = require('./scripts/metro-payhere-diagnostics.cjs');
  const diagnostics = createPayHereDiagnosticMiddleware(new URL(process.env.EXPO_PUBLIC_FITPOD_LAN_METRO_URL).host);
  const enhance = nativewindConfig.server.enhanceMiddleware;
  nativewindConfig.server.enhanceMiddleware = (middleware, server) => {
    const next = enhance ? enhance(middleware, server) : middleware;
    return (req, res, done) => diagnostics(req, res, () => next(req, res, done));
  };
}

nativewindConfig.resolver.resolveRequest = (context, moduleName, platform) => {
  const origin = context.originModulePath.replace(/\\/g, "/");
  const isExpoAssetImport =
    moduleName === "react-native" && origin.includes("/node_modules/expo-asset/");

  // Expo Asset needs React Native's public AssetRegistry export. Nativewind's
  // component wrapper does not currently re-export it.
  if (isExpoAssetImport) {
    return context.resolveRequest(context, moduleName, platform);
  }

  return nativewindResolveRequest(context, moduleName, platform);
};

module.exports = nativewindConfig;
