// Load the shared fail-closed preload before any app code. No loopback ports are registered here.
require("../../backend/test/trackBIsolation.cjs");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { transformSync } = require("@babel/core");

function compile(relativePath) {
  const filename = resolve(__dirname, "../src", relativePath);
  const { code } = transformSync(readFileSync(filename, "utf8"), {
    filename, configFile: false, babelrc: false,
    plugins: ["@babel/plugin-transform-modules-commonjs", "@babel/plugin-transform-react-jsx"],
  });
  const execute = new Function("module", "exports", "require", "fetch", "__DEV__", "process", code);
  return (dependencies = {}, fetchStub = globalThis.fetch, dev = false, env = process.env) => {
    const module = { exports: {} };
    execute(module, module.exports, name => {
      assert.ok(Object.hasOwn(dependencies, name), `Isolated mobile import is not mapped: ${name}`);
      return dependencies[name];
    }, fetchStub, dev, { env });
    return module.exports;
  };
}

const social = compile("services/directSocialAuth.js")();
const loadSession = compile("services/authSessionService.js");
const loadProvider = compile("viewmodels/AuthSessionProvider.js");
const loadLogin = compile("views/screens/LoginScreen.js");
const loadNativeAuth = compile("services/nativeCustomerAuth.js");
const loadEntry = compile("../index.js");
const loadPreview = compile("views/TrackB3Preview.js");
const googleQualification = compile("services/googleQualification.js")({ "./directSocialAuth": social });
const nonce = "A".repeat(43);
const nonceProof = "B".repeat(43);
const idToken = "synthetic.google.credential";
const wrongCredential = "synthetic-unsupported-credential";
const token = "synthetic.fitpod.jwt";
const user = { id: "customer-1", name: "Synthetic Customer", email: "test@example.test", userType: "CUSTOMER" };
const response = data => Response.json({ success: true, data });
const errorResponse = (status, code) => Response.json({ success: false, message: "raw-provider-marker", data: { code } }, { status });

function loadNativeAuthForUrl(baseUrl, { dev = false, optIn, fetchStub, bridge } = {}) {
  return loadNativeAuth({
    expo: { requireOptionalNativeModule: () => bridge },
    "react-native": { Platform: { OS: "android" } },
    "../config/api": { API_BASE_URL: baseUrl },
    "../config/apiUrl.cjs": require("../src/config/apiUrl.cjs"),
    "./directSocialAuth": social,
  }, fetchStub, dev, {
    EXPO_PUBLIC_ALLOW_INSECURE_DEV_LAN: optIn,
    EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: "synthetic.apps.googleusercontent.com",
  }).nativeCustomerAuth;
}

test("Android native Google sign-in uses the opted-in development LAN for nonce and exchange", async () => {
  const requests = [];
  const nativeCustomerAuth = loadNativeAuthForUrl("http://192.168.243.34:5000/api", {
    dev: true,
    optIn: "true",
    bridge: {
      providerAuthAllowed: () => true,
      async signInGoogle(receivedNonce, clientId) {
        assert.equal(receivedNonce, nonce);
        assert.equal(clientId, "synthetic.apps.googleusercontent.com");
        return { type: "success", idToken };
      },
    },
    async fetchStub(url, options) {
      assert.equal(options.method, "POST");
      assert.equal(options.redirect, "error");
      requests.push([url, JSON.parse(options.body)]);
      return requests.length === 1 ? response({ nonce, nonceProof }) : response({ token, user });
    },
  });
  assert.deepEqual(await nativeCustomerAuth().signIn("google", () => true), { status: "success", token, user });
  assert.deepEqual(requests, [
    ["http://192.168.243.34:5000/api/auth/google/nonce", {}],
    ["http://192.168.243.34:5000/api/auth/google", { idToken, nonceProof }],
  ]);
});

test("native auth requires exact development opt-in for private IPv4 HTTP and HTTPS in production", () => {
  const unsafeUrl = /A secure FitPod API URL is required/;
  for (const host of ["10.1.2.3", "172.16.0.1", "172.31.255.254", "192.168.243.34"]) {
    const url = `http://${host}:5000/api`;
    assert.doesNotThrow(loadNativeAuthForUrl(url, { dev: true, optIn: "true" }), url);
    assert.throws(loadNativeAuthForUrl(url, { optIn: "true" }), unsafeUrl, url);
    for (const optIn of [undefined, "false", "TRUE", "1"]) {
      assert.throws(loadNativeAuthForUrl(url, { dev: true, optIn }), unsafeUrl, url);
    }
  }
  for (const host of ["localhost", "127.0.0.1"]) {
    const url = `http://${host}:5000/api`;
    assert.throws(loadNativeAuthForUrl(url, { dev: true }), unsafeUrl, url);
    assert.doesNotThrow(loadNativeAuthForUrl(url, { dev: true, optIn: "true" }), url);
    assert.throws(loadNativeAuthForUrl("http://" + host + "/api", { dev: true, optIn: "true" }), unsafeUrl);
    assert.throws(loadNativeAuthForUrl(url, { optIn: "true" }), unsafeUrl, url);
  }
  assert.doesNotThrow(loadNativeAuthForUrl("https://fitpod.example.invalid/api"));
});

test("development LAN opt-in rejects other hosts, credentials, queries, and fragments", () => {
  const options = { dev: true, optIn: "true" };
  for (const host of ["172.15.0.1", "172.32.0.1", "192.169.1.1", "169.254.1.1", "8.8.8.8",
    "192.168.1.1.example.test", "192.168.257", "0xc0a80101", "[fd00::1]"]) {
    const url = `http://${host}:5000/api`;
    assert.throws(loadNativeAuthForUrl(url, options), /A secure FitPod API URL is required/, url);
  }
  for (const url of ["http://name:password@192.168.1.1/api", "http://192.168.1.1/api?debug=true",
    "http://192.168.1.1/api#fragment", "https://fitpod.example.invalid/api?", "https://fitpod.example.invalid/api#"]) {
    assert.throws(loadNativeAuthForUrl(url, options), /A secure FitPod API URL is required/, url);
  }
});

function createSdkHarness({ googleResult } = {}) {
  const sdkCalls = [];
  const google = social.createGoogleSdkAdapter({
    async presentExplicitSignIn(options) {
      sdkCalls.push(["google", options]);
      return googleResult ? googleResult() : { type: "success", data: { idToken } };
    },
  });
  return { google, sdkCalls };
}

function createReactHarness() {
  let cursor = 0;
  const slots = [];
  const identity = value => value;
  return {
    resetCursor() { cursor = 0; },
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    createContext: () => ({ Provider: "SessionProvider" }),
    useCallback: identity,
    useMemo: callback => callback(),
    useEffect() {},
    useRef(value) {
      return slots[cursor++] ??= { current: value };
    },
    useState(value) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof value === "function" ? value() : value;
      return [slots[index], next => { slots[index] = next; }];
    },
  };
}

function createMobileHarness({ post, native, sessionFetch, simpleLan, ...sdkOptions } = {}) {
  const requests = [];
  const alerts = [];
  const navigation = [];
  const storage = new Map();
  const secure = new Map();
  const config = { API_BASE_URL: "https://fitpod.example.invalid/api", TOKEN_KEY: "fitpod_token", USER_KEY: "fitpod_user", REMEMBER_KEY: "fitpod_remember" };
  if (simpleLan) Object.assign(config, {
    SIMPLE_LAN: true, LAN_DEVELOPMENT: true, API_BASE_URL: "http://192.168.2.3:5105/api",
    TOKEN_KEY: "fitpod_simple_lan_token", USER_KEY: "fitpod_simple_lan_user", REMEMBER_KEY: "fitpod_simple_lan_remember",
  });
  const platform = { OS: "android" };
  const session = loadSession({
    "../config/api": config,
    "react-native": { Platform: platform },
    "@react-native-async-storage/async-storage": {
      multiGet: async keys => keys.map(key => [key, storage.get(key) ?? null]),
      multiSet: async entries => entries.forEach(([key, value]) => storage.set(key, value)),
      multiRemove: async keys => keys.forEach(key => storage.delete(key)),
    },
    "expo-secure-store": {
      getItemAsync: async key => secure.get(key) ?? null,
      setItemAsync: async (key, value) => secure.set(key, value),
      deleteItemAsync: async key => secure.delete(key),
    },
  }, sessionFetch);
  const providerReact = createReactHarness();
  const { AuthSessionProvider } = loadProvider({
    "../store/cafeCartStore": { cafeCartStore: {restore: async () => {}, forget: async () => {}} },
    react: providerReact,
    "../services/authSessionService": session,
  });
  const authContext = AuthSessionProvider({}).props.value;
  const react = createReactHarness();
  const nativeViews = Object.fromEntries([
    "View", "Text", "TextInput", "TouchableOpacity", "ActivityIndicator", "StatusBar", "KeyboardAvoidingView", "ScrollView",
  ].map(key => [key, key]));
  const sdk = createSdkHarness(sdkOptions);
  const transport = async (path, body) => {
    requests.push([path, body]);
    if (post) return post(path, body);
    return path.endsWith("/nonce") ? response({ nonce, nonceProof }) : response({ token, user });
  };
  const isolatedAuth = native
    ? social.createNativeAndroidSocialAuth({ ...native, post: transport })
    : social.createIsolatedMobileAuth({ ...sdk, post: transport });
  const LoginScreen = loadLogin({
    react,
    "react-native": { ...nativeViews, Platform: platform, Alert: { alert: (...args) => alerts.push(args) } },
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
    "lucide-react-native": { Mail: "Mail", Lock: "Lock", Eye: "Eye", EyeOff: "EyeOff" },
    "../../config/api": config,
    "../../viewmodels/AuthSessionProvider": { useAuthSession: () => authContext },
    "../../services/authSessionService": session,
    "../../services/nativeCustomerAuth": { nativeCustomerAuth: () => isolatedAuth },
    "../../services/directSocialAuth": social,
  }, async (url, options) => {
    assert.equal(url, "https://fitpod.example.invalid/api/auth/login");
    assert.equal(options.method, "POST");
    requests.push([url, JSON.parse(options.body)]);
    return response({ token, user });
  }).default;

  return {
    ...sdk, requests, alerts, navigation, secure, storage, session, authContext,
    render(isolated = true) {
      react.resetCursor();
      return LoginScreen({
        isolatedAuth: isolated ? isolatedAuth : undefined,
        navigation: { navigate: (...args) => navigation.push(args) },
      });
    },
  };
}

test("session restore times out on an unreachable API and allows retry", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let signal;
  const { session } = createMobileHarness({
    sessionFetch: async (_, options) => {
      if (signal) return { ok: true, json: async () => ({ success: true }) };
      signal = options.signal;
      return new Promise(() => {});
    },
  });
  const pending = session.getCurrentUser("fixture");
  t.mock.timers.tick(10000);
  await assert.rejects(pending, /timed out/);
  assert.equal(signal.aborted, true);
  assert.equal((await session.getCurrentUser("fixture")).result.success, true);
});

function find(node, predicate) {
  if (!node || typeof node !== "object") return undefined;
  if (predicate(node)) return node;
  for (const child of node.children || []) {
    const result = find(child, predicate);
    if (result) return result;
  }
}

const button = (tree, label) => {
  const result = find(tree, node => node.type === "TouchableOpacity" && find(node, child => child.children?.includes(label)));
  assert.ok(result, `Missing button ${label}`);
  return result.props;
};

test("Simple LAN never migrates or clears a secure session", async () => {
  const mobile = createMobileHarness({ simpleLan: true });
  mobile.storage.set("authToken", "legacy-token");
  mobile.secure.set("fitpod_token", "secure-token");
  assert.equal(await mobile.session.getStoredAuthToken(), null);
  await mobile.session.saveAuthSession(token, user);
  assert.equal(await mobile.session.getStoredAuthToken(), token);
  await mobile.session.clearAuthSession();
  assert.equal(mobile.secure.get("fitpod_token"), "secure-token");
  assert.equal(mobile.storage.get("authToken"), "legacy-token");
});

test("Simple LAN API clears one rejected session and a late 401 cannot clear the next sign-in", async () => {
  const mobile = createMobileHarness({ simpleLan: true });
  mobile.secure.set("fitpod_token", "secure-token");
  const baseURL = "http://192.168.2.3:5105/api";
  let intercept, reject;
  compile("services/api/apiClient.js")({
    "../../config/api": { API_BASE_URL: baseURL, LAN_DEVELOPMENT: true, SIMPLE_LAN: true },
    "../authSessionService": mobile.session,
    axios: { create: () => ({ interceptors: {
      request: { use(handler) { intercept = handler; } },
      response: { use(_, handler) { reject = handler; } },
    } }) },
  });
  let rejectedSessions = 0;
  const unsubscribe = mobile.session.subscribeToRejectedSession(() => rejectedSessions++);
  await mobile.authContext.establishSession(token, user);
  const request = () => intercept({ baseURL, url: "/wallet", headers: {} });
  const unauthenticated = config => assert.rejects(reject(Object.assign(new Error("Fixture 401"), {
    config, response: { status: 401 },
  })), /Fixture 401/);
  const [a, b, late] = await Promise.all([request(), request(), request()]);
  await Promise.all([unauthenticated(a), unauthenticated(b)]);
  assert.equal(rejectedSessions, 1);
  assert.equal(await mobile.session.getStoredAuthToken(), null);
  assert.equal((await request()).headers.Authorization, undefined);
  await mobile.authContext.establishSession("fixture-new-session", user);
  await unauthenticated(late);
  assert.equal(await mobile.session.getStoredAuthToken(), "fixture-new-session");
  assert.equal(mobile.secure.get("fitpod_token"), "secure-token");
  unsubscribe();
});

test("session restoration clears a non-JSON 401 and honors Retry-After after a 429", async () => {
  let status = 429;
  let checks = 0;
  const mobile = createMobileHarness({ simpleLan: true, sessionFetch() {
    checks++;
    return new Response("Fixture", { status, headers: { "Retry-After": "60" } });
  } });
  await mobile.authContext.establishSession(token, user);
  await Promise.all([mobile.authContext.retryInitialization(), mobile.authContext.retryInitialization()]);
  await mobile.authContext.retryInitialization();
  assert.equal(checks, 1);
  assert.equal(await mobile.session.getStoredAuthToken(), token);

  status = 401;
  const restarted = createMobileHarness({ simpleLan: true, sessionFetch() { return new Response("Expired", { status }); } });
  await restarted.authContext.establishSession(token, user);
  await restarted.authContext.retryInitialization();
  assert.equal(await restarted.session.getStoredAuthToken(), null);
});

test("Google button requests a bound nonce, calls the SDK, and stores only the returned FitPod JWT", async () => {
  const mobile = createMobileHarness();
  const loginScreen = mobile.render();
  assert.equal(find(loginScreen, node => node.children?.includes("Continue with Facebook")), undefined);
  await button(loginScreen, "Continue with Google").onPress();
  assert.deepEqual(mobile.sdkCalls, [["google", { nonce }]]);
  assert.deepEqual(mobile.requests, [
    ["/api/auth/google/nonce", undefined], ["/api/auth/google", { idToken, nonceProof }],
  ]);
  assert.equal(await mobile.session.getStoredAuthToken(), token);
  assert.deepEqual([...mobile.secure.values()], [token]);
  assert.doesNotMatch(JSON.stringify([...mobile.storage]), /synthetic\.google\.credential|BBBBBBBB/);
  assert.deepEqual(mobile.alerts, []);
});

test("logout revokes the FitPod JWT before clearing the local session", async () => {
  const calls = [];
  const mobile = createMobileHarness({
    async sessionFetch(url, options) {
      calls.push([url, options]);
      assert.equal(await mobile.session.getStoredAuthToken(), token);
      return response(null);
    },
  });
  await button(mobile.render(), "Continue with Google").onPress();
  assert.equal(mobile.storage.has("fitpod_user"), true);
  await mobile.authContext.signOut();
  assert.deepEqual(calls, [[
    "https://fitpod.example.invalid/api/auth/logout",
    { method: "POST", headers: { Authorization: `Bearer ${token}` } },
  ]]);
  assert.equal(await mobile.session.getStoredAuthToken(), null);
  assert.equal([...mobile.secure.values()].includes(token), false);
  assert.equal(mobile.storage.has("fitpod_user"), false);
});

test("booking, wallet and PayHere requests use the stored FitPod session after Google sign-in", async () => {
  const mobile = createMobileHarness();
  await button(mobile.render(), "Continue with Google").onPress();
  const apiBase = "https://fitpod.example.invalid/api";
  let intercept;
  const client = compile("services/api/apiClient.js")({
    "../../config/api": { API_BASE_URL: apiBase },
    "../authSessionService": mobile.session,
    axios: {
      create(config) {
        assert.equal(config.baseURL, apiBase);
        return {
          interceptors: { request: { use(handler) { intercept = handler; } } },
          async request(options) {
            const request = await intercept(options);
            const result = await fetchStub(config.baseURL + request.url, request);
            return { status: result.status, data: await result.json() };
          },
        };
      },
    },
  });
  const booking = await intercept({ url: "/bookings/mine", headers: {} });
  assert.equal(booking.headers.Authorization, `Bearer ${token}`);

  const requests = [];
  const fetchStub = async (url, options) => {
    assert.equal(options.headers.Authorization, `Bearer ${token}`);
    requests.push(url);
    if (url.endsWith("/wallet")) return response({ balance: 250 });
    if (url.endsWith("/payhere/checkout-order")) return response({ status: "paid" });
    return response({ orderId: "checkout-order" });
  };
  const dependencies = {
    "../features/payments/paymentRequest": compile("features/payments/paymentRequest.js")({
      "../../services/api/apiClient": client,
    }),
    "../features/payments/payHereSdk": compile("features/payments/payHereSdk.js")({
      "./payHereDiagnosticStages.cjs": require("../src/features/payments/payHereDiagnosticStages.cjs"),
      "react-native": { NativeModules: { PayhereOfficial: { startPayment() {} } } },
      "@payhere/payhere-mobilesdk-reactnative": {
        default: { startPayment(_order, completed) { completed("synthetic-payment"); } },
      },
    }),
  };
  const { getWalletBalance } = compile("services/walletService.js")(dependencies, fetchStub);
  assert.equal(await getWalletBalance(), 250);
  const { startPayment } = compile("services/paymentService.js")(dependencies, fetchStub);
  assert.equal((await startPayment({ bookingId: "booking-1" })).status, "success");
  assert.deepEqual(requests, [
    `${apiBase}/wallet`,
    `${apiBase}/bookings/booking-1/payhere`,
    `${apiBase}/bookings/payhere/checkout-order`,
  ]);
});

test("provider cancellation and unsupported token types never submit or save credentials", async () => {
  for (const [provider, options, alert, requests] of [
    ["Google", { googleResult: () => ({ type: "cancelled" }) }, "Google Sign-In Cancelled", 1],
    ["Google", { googleResult: () => ({ type: "success", data: { accessToken: wrongCredential } }) }, "Sign-In Unavailable", 1],





  ]) {
    const mobile = createMobileHarness(options);
    await button(mobile.render(), `Continue with ${provider}`).onPress();
    assert.equal(mobile.requests.length, requests);
    assert.equal(mobile.secure.size, 0);
    assert.equal(mobile.alerts[0][0], alert);
  }
});

test("mobile maps FitPod conflicts, incomplete email, replay, and disabled responses safely", async () => {
  for (const [provider, status, code, title] of [
    ["Google", 409, "ACCOUNT_LINKING_REQUIRED", "Existing FitPod Account"],
    ["Google", 409, "ACCOUNT_EMAIL_CONFLICT", "Account Could Not Be Resolved"],
    ["Google", 422, "PROVIDER_PROFILE_INCOMPLETE", "Registration Unavailable"],

    ["Google", 403, "ACCOUNT_INACTIVE", "Account Inactive"],
    ["Google", 403, "CUSTOMER_ACCOUNT_REQUIRED", "Customer Account Required"],
    ["Google", 401, "INVALID_PROVIDER_CREDENTIAL", "Sign-In Expired or Invalid"],
    ["Google", 401, "INVALID_OR_REPLAYED_CREDENTIAL", "Sign-In Expired or Invalid"],
    ["Google", 503, "DIRECT_SOCIAL_AUTH_DISABLED", "Sign-In Unavailable"],
    ["Google", 503, "PROVIDER_UNAVAILABLE", "Sign-In Unavailable"],
    ["Google", 500, "internal-raw-error", "Sign-In Failed"],
  ]) {
    const mobile = createMobileHarness({ post: path => path.endsWith("/nonce") && status !== 503
      ? response({ nonce, nonceProof }) : errorResponse(status, code) });
    await button(mobile.render(), `Continue with ${provider}`).onPress();
    assert.equal(mobile.alerts[0][0], title);
    assert.doesNotMatch(JSON.stringify(mobile.alerts), /raw-provider-marker|internal-raw-error/);
    assert.equal(mobile.secure.size, 0);
    if (status === 503 && provider === "Google") assert.deepEqual(mobile.sdkCalls, []);
  }
});

test("SDK and network errors expose only fixed UI messages", async () => {
  const marker = "synthetic-provider-token-from-error";
  const fail = () => { throw new Error(marker); };
  const original = Object.fromEntries(["log", "info", "warn", "error"].map(method => [method, console[method]]));
  const logs = [];
  for (const method of Object.keys(original)) console[method] = (...args) => logs.push(args);
  try {
    for (const [options, title] of [[{ googleResult: fail }, "Sign-In Failed"], [{ post: fail }, "Connection Error"]]) {
      const mobile = createMobileHarness(options);
      await button(mobile.render(), "Continue with Google").onPress();
      assert.equal(mobile.alerts[0][0], title);
      assert.doesNotMatch(JSON.stringify(mobile.alerts), /synthetic-provider-token-from-error/);
      assert.equal(mobile.secure.size, 0);
    }
  } finally {
    Object.assign(console, original);
  }
  assert.deepEqual(logs, []);
});

test("provider credentials and non-customer session responses cannot be persisted", async () => {
  for (const session of [{ token: idToken, user }, { token, user: { ...user, userType: "STAFF" } }]) {
    const mobile = createMobileHarness({ post: path => path.endsWith("/nonce")
      ? response({ nonce, nonceProof }) : response(session) });
    await button(mobile.render(), "Continue with Google").onPress();
    assert.equal(mobile.secure.size, 0);
    assert.equal(mobile.alerts[0][0], "Sign-In Failed");
  }
});

test("pending sign-in excludes competing actions and a stale result never reaches the API", async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const mobile = createMobileHarness({ googleResult: () => pending });
  const first = button(mobile.render(), "Continue with Google").onPress();
  const busy = mobile.render();
  assert.equal(button(busy, "Connecting to Google...").disabled, true);
  assert.equal(button(busy, "Sign In").disabled, true);
  mobile.session.reserveAuthSessionRevision();
  finish({ type: "success", data: { idToken } });
  await first;
  assert.deepEqual(mobile.requests, [["/api/auth/google/nonce", undefined]]);
  assert.equal(mobile.secure.size, 0);
});

function fillPasswordLogin(mobile, isolated) {
  const form = mobile.render(isolated);
  find(form, node => node.type === "TextInput" && node.props.keyboardType === "email-address")
    .props.onChangeText(" TEST@example.test ");
  find(form, node => node.type === "TextInput" && node.props.secureTextEntry === true)
    .props.onChangeText("synthetic-password");
  return mobile.render(isolated);
}

test("password login sends one request and stores the FitPod session with either transport", async () => {
  for (const isolated of [true, false]) {
    const mobile = createMobileHarness();
    const form = fillPasswordLogin(mobile, isolated);
    const submitPassword = find(form, node => node.props.onSubmitEditing).props.onSubmitEditing;
    await Promise.all([button(form, "Sign In").onPress(), submitPassword()]);
    assert.deepEqual(mobile.requests, [[isolated ? "/api/auth/login" : "https://fitpod.example.invalid/api/auth/login",
      { email: "test@example.test", password: "synthetic-password" }]]);
    assert.deepEqual([...mobile.secure.values()], [token]);
  }
});

test("password login handles non-JSON responses and leaves the session empty", async () => {
  for (const [status, message] of [
    [429, "Too many attempts. Please try again later."],
    [200, "Invalid authentication response from server."],
  ]) {
    const mobile = createMobileHarness({ post: () => new Response("<html>Unexpected response</html>", { status }) });
    const form = fillPasswordLogin(mobile, true);
    await button(form, "Sign In").onPress();
    assert.deepEqual(mobile.alerts, [["Sign-In Failed", message]]);
    assert.equal(mobile.requests.length, 1);
    assert.equal(mobile.secure.size, 0);
  }
});

test("mobile harness blocks production API and provider access and requires explicit transport", async () => {
  assert.equal(process.env.EXPO_PUBLIC_API_URL, undefined);
  for (const url of ["https://fitpod.example.invalid", "https://accounts.google.com"]) {
    await assert.rejects(fetch(url), /Track B isolation blocked/);
  }
  assert.throws(() => process.loadEnvFile(), /Track B isolation blocked/);
  assert.throws(() => social.createIsolatedMobileAuth({}), /explicit transport/);
});

function createNativeFixture(changes = {}) {
  const calls = [];
  const configuration = {
    platform: "android",
    googleClientId: "synthetic.apps.googleusercontent.com",
    bridge: {
      providerAuthAllowed: () => true,
      async signInGoogle(...args) {
        calls.push(["google", ...args]);
        return { type: "success", idToken };
      },
      ...changes.bridge,
    },
    ...changes.config,
  };
  return { calls, configuration };
}

test("Android Google bridge receives only the nonce and public client ID, with proof confined to FitPod", async () => {
  const { calls, configuration } = createNativeFixture();
  const mobile = createMobileHarness({ native: configuration });
  await button(mobile.render(), "Continue with Google").onPress();
  assert.deepEqual(calls, [["google", nonce, configuration.googleClientId]]);
  assert.deepEqual(mobile.requests, [
    ["/api/auth/google/nonce", undefined], ["/api/auth/google", { idToken, nonceProof }],
  ]);
  assert.deepEqual([...mobile.secure.values()], [token]);
});

test("native auth fails closed on unsupported platform, missing configuration and disabled build", async () => {
  for (const [provider, configuration, message] of [
    ["Google", { config: { googleClientId: "" } }, "This sign-in method is currently unavailable."],

    ["Google", { config: { platform: "ios" } }, "This sign-in method is unavailable on this device."],
    ["Google", { bridge: { providerAuthAllowed: () => false } }, "Direct social sign-in is currently disabled."],
  ]) {
    const { calls, configuration: native } = createNativeFixture(configuration);
    const mobile = createMobileHarness({ native });
    await button(mobile.render(), `Continue with ${provider}`).onPress();
    assert.equal(mobile.alerts[0][1], message);
    assert.deepEqual(calls, []);
    assert.deepEqual(mobile.requests, []);
    assert.equal(mobile.secure.size, 0);
  }
});

test("native cancellation and initialization errors never submit or log credentials", async () => {
  const marker = "synthetic-provider-error-contains-token";
  const original = Object.fromEntries(["info", "warn", "error", "log"].map(key => [key, console[key]]));
  const logs = [];
  for (const key of Object.keys(original)) console[key] = (...args) => logs.push(args);
  try {
    for (const [provider, bridge, title, requests] of [
      ["Google", { signInGoogle: async () => ({ type: "cancelled" }) }, "Google Sign-In Cancelled", 1],

      ["Google", { providerAuthAllowed: () => { throw Error(marker); } }, "Sign-In Failed", 0],


    ]) {
      const { configuration: native } = createNativeFixture({ bridge });
      const mobile = createMobileHarness({ native });
      await button(mobile.render(), `Continue with ${provider}`).onPress();
      assert.equal(mobile.alerts[0][0], title);
      assert.equal(mobile.secure.size, 0);
      assert.equal(mobile.requests.length, requests);
      assert.doesNotMatch(JSON.stringify(mobile.alerts), /synthetic-provider-error-contains-token/);
    }
  } finally {
    Object.assign(console, original);
  }
  assert.deepEqual(logs, []);
});

test("the mock entry is development-only and its preview never calls a real SDK or API", async () => {
  const prior = process.env.EXPO_PUBLIC_FITPOD_TRACK_B3;
  const registered = [];
  const entries = {
    expo: { registerRootComponent: component => registered.push(component) },
    "./App": "normal",
    "./src/views/TrackB3Preview": { default: "mock" },
  };
  try {
    process.env.EXPO_PUBLIC_FITPOD_TRACK_B3 = "mock";
    loadEntry(entries, globalThis.fetch, false);
    loadEntry(entries, globalThis.fetch, true);
    delete process.env.EXPO_PUBLIC_FITPOD_TRACK_B3;
    loadEntry(entries, globalThis.fetch, true);
    assert.deepEqual(registered, ["normal", "normal", "normal"]);
  } finally {
    if (prior === undefined) delete process.env.EXPO_PUBLIC_FITPOD_TRACK_B3;
    else process.env.EXPO_PUBLIC_FITPOD_TRACK_B3 = prior;
  }

  const react = createReactHarness();
  const fail = () => assert.fail("Preview must not initialize a provider or call a remote API");
  const effects = [];
  react.useEffect = effect => effects.push(effect);
  const persisted = new Map();
  const previewExports = loadPreview({
    react,
    "../../global.css": {},
    "react-native": { Platform: { OS: "android" }, View: "View", Text: "Text", TouchableOpacity: "TouchableOpacity" },
    "react-native-safe-area-context": { SafeAreaProvider: "SafeAreaProvider" },
    expo: { requireOptionalNativeModule: name => {
      assert.equal(name, "FitPodSocialAuth");
      return { signInGoogle: fail, providerAuthAllowed: () => false };
    } },
    "expo-secure-store": {
      getItemAsync: async key => persisted.get(key) ?? null,
      setItemAsync: async (key, value) => persisted.set(key, value),
      deleteItemAsync: async key => persisted.delete(key),
    },
    "../services/directSocialAuth": social,
    "../viewmodels/AuthSessionProvider": { IsolatedSessionBoundary: "SessionBoundary" },
    "./screens/LoginScreen": "LoginScreen",
  }, fail);
  const preview = previewExports.default;
  preview();
  effects[0]();
  await new Promise(resolve => setImmediate(resolve));
  react.resetCursor();
  const tree = preview();
  const login = find(tree, element => element.type === "LoginScreen");
  const boundary = find(tree, element => element.type === "SessionBoundary");
  for (const provider of ["google"]) {
    const result = await login.props.isolatedAuth.signIn(provider, () => true);
    assert.equal(result.status, "success");
    assert.equal(result.token, "synthetic.fitpod.session");
    await boundary.props.establishSession(result.token, result.user);
    assert.deepEqual([...persisted.keys()], ["fitpod.track_b41.mock_session"]);
  }
  await assert.rejects(boundary.props.establishSession("other.jwt.value", { id: "other-user" }));
  assert.equal((await previewExports.createPreviewAuth('Cancelled').signIn('google', () => true)).status, 'cancelled');
  for (const [scenario, provider, code] of [
    ["Invalid credential", "google", "INVALID_PROVIDER_CREDENTIAL"],
    ["Linking required", "google", "ACCOUNT_LINKING_REQUIRED"],
    ["Onboarding blocked", "google", "PROVIDER_PROFILE_INCOMPLETE"],
    ["Unsupported token", "google", "UNSUPPORTED_PROVIDER_TOKEN"],
    ["Disabled", "google", "DIRECT_SOCIAL_AUTH_DISABLED"],
    ["Network failure", "google", "NETWORK_ERROR"],
  ]) {
    await assert.rejects(previewExports.createPreviewAuth(scenario).signIn(provider, () => true), { code });
  }
});

test("the Expo mock launcher uses one host option with offline mode and a dedicated port", () => {
  const launcher = readFileSync(resolve(__dirname, "../scripts/startTrackB3.cjs"), "utf8");
  const calls = [];
  const requireStub = name => {
    if (name === "node:path") return { resolve };
    assert.equal(name, "node:child_process");
    return { spawn: (...args) => { calls.push(args); return { on() {} }; } };
  };
  requireStub.resolve = name => { assert.equal(name, "expo/bin/cli"); return "mock-cli"; };
  const sandboxProcess = { execPath: "mock-node", env: { EXPO_PUBLIC_API_URL: "https://example.invalid" } };
  new Function("require", "process", "__dirname", launcher)(requireStub, sandboxProcess, __dirname);
  assert.equal(calls.length, 1);
  const [binary, args, options] = calls[0];
  assert.equal(binary, "mock-node");
  assert.deepEqual(args, ["mock-cli", "start", "--dev-client", "--localhost", "--port", "8094"]);
  assert.equal(options.env.EXPO_OFFLINE, "1");
  assert.equal(options.env.EXPO_NO_DOTENV, "1");
  assert.equal(options.env.EXPO_PUBLIC_API_URL, undefined);
});

test("the normal entry stays on FitPod even when the native module supports qualification", () => {
  const entries = {
    expo: { registerRootComponent: component => { assert.equal(component, "normal"); },
      requireOptionalNativeModule: () => ({ googleQualificationAllowed: () => true }) },
    "./App": "normal",
  };
  loadEntry(entries, globalThis.fetch, true);
  loadEntry(entries, globalThis.fetch, false);
});

test("Google qualification verifies both negative proof probes, replay, and the isolated session without returning the JWT", async () => {
  const webClientId = "123-synthetic-web.apps.googleusercontent.com";
  const calls = [];
  let challengeCount = 0;
  let redeemed = false;
  let rejectRedemption = false;
  let sessionAccepted = true;
  const stored = new Map();
  const storageCalls = [];
  const secureStore = {
    async setItemAsync(key, value) { storageCalls.push(['set', key]); stored.set(key, value); },
    async getItemAsync(key) { storageCalls.push(['read', key]); return stored.get(key); },
    async deleteItemAsync(key) { storageCalls.push(['delete', key]); stored.delete(key); },
  };
  const bridge = {
    googleQualificationAllowed: () => true,
    async signInGoogle(signedNonce, clientId) {
      assert.equal(signedNonce, nonce);
      assert.equal(clientId, webClientId);
      return { type: "success", idToken };
    },
    async postGoogleQualification(path, json) {
      const body = JSON.parse(json);
      calls.push([path, body]);
      const reply = (status, data) => ({ status, body: JSON.stringify({ success: status === 200, data }) });
      if (path === "/qualification/config") return reply(200, { webClientId });
      if (path === "/api/auth/google/nonce") return ++challengeCount === 1
        ? reply(200, { nonce, nonceProof }) : reply(200, { nonce: "C".repeat(43), nonceProof: "D".repeat(43) });
      if (path === "/qualification/session") return reply(sessionAccepted ? 200 : 401, {
        qualificationSession: body.token === token && stored.get('fitpod.track-b42.jwt') === token,
      });
      assert.equal(path, "/api/auth/google");
      assert.equal(body.idToken, idToken);
      if (rejectRedemption || redeemed || body.nonceProof !== nonceProof) return reply(401, { code: "INVALID_OR_REPLAYED_CREDENTIAL" });
      redeemed = true;
      return reply(200, { token, user });
    },
  };
  const stages = [];
  assert.deepEqual(await googleQualification.qualifyGoogleSession(bridge, () => true, secureStore, stage => stages.push(stage)),
    { status: "success", secureStoreVerified: true });
  assert.deepEqual(stages, ['config', 'challenge', 'google', 'exchange', 'secureStore']);
  assert.deepEqual(calls.filter(([path]) => path === "/api/auth/google").map(([, body]) => body.nonceProof),
    ["A".repeat(43), "D".repeat(43), nonceProof, nonceProof]);
  assert.equal(calls.at(-1)[0], "/qualification/session");
  const storageRoundTrip = [['set', 'fitpod.track-b42.jwt'], ['read', 'fitpod.track-b42.jwt'], ['delete', 'fitpod.track-b42.jwt']];
  assert.deepEqual(storageCalls, storageRoundTrip);
  assert.equal(stored.size, 0);
  challengeCount = 0;
  redeemed = false;
  sessionAccepted = false;
  await assert.rejects(googleQualification.qualifyGoogleSession(bridge, () => true, secureStore), /session verification failed/);
  assert.deepEqual(storageCalls, [...storageRoundTrip, ...storageRoundTrip]);
  assert.equal(stored.size, 0);
  challengeCount = 0;
  redeemed = false;
  rejectRedemption = true;
  await assert.rejects(googleQualification.qualifyGoogleSession(bridge, () => true, secureStore),
    { code: 'INVALID_OR_REPLAYED_CREDENTIAL' });
  assert.deepEqual(storageCalls, [...storageRoundTrip, ...storageRoundTrip]);
  await assert.rejects(googleQualification.qualifyGoogleSession({ googleQualificationAllowed: () => false }, () => true), /build required/);
});
