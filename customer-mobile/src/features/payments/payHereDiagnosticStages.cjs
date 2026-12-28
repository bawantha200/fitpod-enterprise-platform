const diagnosticPrefix = '/__fitpod_lan/payhere/';
// These exact strings are emitted by the Android PayHere bridge and SDK.
const nativeErrors = new Map([
  ['Network Error', 'SDK_NETWORK_ERROR'],
  ['Parameter Validation Error', 'SDK_PARAMETER_VALIDATION'],
  ['Intent Data not Present', 'SDK_MISSING_INTENT_DATA'],
  ['Unknown callback', 'SDK_UNKNOWN_CALLBACK'],
  ['Invalid amount', 'SDK_INVALID_AMOUNT'],
  ['Invalid currency', 'SDK_INVALID_CURRENCY'],
  ['Invalid merchant ID', 'SDK_INVALID_MERCHANT_ID'],
  ['Internal Error. Could not map success response.', 'SDK_RESPONSE_MAPPING_FAILED'],
  ['Unknown Error Occurred, response was null', 'SDK_RESPONSE_NULL'],
  ['Unknown Error Occurred. PayHere Response was null.', 'SDK_RESPONSE_WITHOUT_DATA'],
  ['Unknown error occurred while extracting error message', 'SDK_RESPONSE_PARSE_FAILED'],
  ['Unknown Error Occurred.', 'SDK_NATIVE_UNKNOWN_ERROR'],
  ['Null error', 'SDK_ERROR_MESSAGE_MISSING'],
  ['Illegal request', 'SDK_ILLEGAL_REQUEST'],
  ['Request data not found', 'SDK_MISSING_REQUEST_DATA'],
  ['Unable to get order status', 'SDK_ORDER_STATUS_UNAVAILABLE'],
  ['Unable to connect to the internet', 'SDK_NETWORK_ERROR'],
  ['Session timeout', 'SDK_SESSION_EXPIRED'],
  ['Your session has expired', 'SDK_SESSION_EXPIRED'],
  ['Payment failed. Check response data', 'SDK_PAYMENT_FAILED'],
  ['Payment Error', 'SDK_PAYMENT_FAILED'],
]);

// PHResponse codes are distinct from payment settlement status codes.
const sdkCodes = new Map([
  ['-1', 'SDK_NATIVE_UNKNOWN_ERROR'],
  ['-2', 'SDK_MISSING_INTENT_DATA'],
  ['-3', 'SDK_PARAMETER_VALIDATION'],
  ['-4', 'SDK_NETWORK_ERROR'],
  ['-5', 'SDK_PAYMENT_FAILED'],
  ['-6', 'SDK_PAYMENT_CANCELLED'],
  ['-7', 'SDK_SESSION_EXPIRED'],
]);
// The provider's initialization message can contain private data. Only emit
// predefined reasons, never matches, substrings or arbitrary numeric codes.
const reasons = [
  [/\b(?:invalid|missing|incorrect|expired|mismatch(?:ed)?)\s+(?:payment )?(?:hash|signature|checksum)\b|\b(?:hash|signature|checksum) (?:is )?(?:invalid|missing|required|incorrect|expired|mismatch(?:ed)?)\b/i, 'SDK_INVALID_SIGNATURE'],
  [/\b(?:duplicate order|order(?:[ _-]id)? (?:already (?:exists|used|paid)|is already (?:used|paid)))\b/i, 'SDK_DUPLICATE_ORDER'],
  [/\b(?:invalid|missing|incorrect) (?:notify|callback)[ _-]?url\b|\b(?:notify|callback)[ _-]?url (?:is )?(?:invalid|missing|required)\b/i, 'SDK_INVALID_CALLBACK_URL'],
  [/\b(?:invalid|missing|incorrect) order[ _-]?id\b|\border[ _-]?id (?:is )?(?:invalid|missing|required)\b/i, 'SDK_INVALID_ORDER_ID'],
  [/\b(?:invalid|unsupported|incorrect) currency\b|\bcurrency (?:is )?not supported\b/i, 'SDK_INVALID_CURRENCY'],
  [/\b(?:invalid|incorrect) amount\b|\bamount (?:is )?(?:invalid|too (?:low|high))\b/i, 'SDK_INVALID_AMOUNT'],
  [/\b(?:invalid|incorrect|unknown) merchant[ _-]?id\b|\bmerchant[ _-]?id (?:is )?(?:invalid|missing|required)\b/i, 'SDK_INVALID_MERCHANT_ID'],
  [/\bmerchant (?:account )?(?:is )?(?:inactive|disabled|suspended|blocked|not active|not approved)\b/i, 'SDK_MERCHANT_INACTIVE'],
  [/\b(?:unregistered|unknown|invalid) (?:app(?:lication)?|package|domain)\b|\b(?:app(?:lication)?|package|domain)(?:[ _-](?:name|id))? (?:is )?not (?:registered|approved|whitelisted)\b/i, 'SDK_APP_REGISTRATION_ERROR'],
  [/\b(?:access denied|unauthori[sz]ed|forbidden|not authori[sz]ed)\b/i, 'SDK_ACCESS_DENIED'],
  [/\b(?:invalid|missing|incorrect) (?:phone|email|address|first[ _-]name|last[ _-]name)\b/i, 'SDK_INVALID_CUSTOMER_DETAILS'],
  [/\b(?:invalid|missing|incorrect) (?:payment |checkout )?(?:request|data|parameters?)\b/i, 'SDK_PARAMETER_VALIDATION'],
  [/\b(?:sandbox|live|test) (?:mode|environment) mismatch\b/i, 'SDK_ENVIRONMENT_MISMATCH'],
  [/\b(?:payment method|payment option) (?:is )?(?:disabled|unavailable|not (?:available|enabled|supported))\b/i, 'SDK_PAYMENT_METHOD_UNAVAILABLE'],
  [/\b(?:insufficient funds|insufficient balance)\b/i, 'SDK_INSUFFICIENT_FUNDS'],
  [/\b(?:declined|payment rejected|transaction rejected)\b/i, 'SDK_PAYMENT_DECLINED'],
  [/\b(?:session (?:has )?expired|session timeout)\b/i, 'SDK_SESSION_EXPIRED'],
  [/\b(?:sslhandshakeexception|certificate verification failed|tls handshake failed)\b/i, 'SDK_TLS_ERROR'],
  [/\b(?:unknownhostexception|unable to resolve host|unable to connect to the internet|network error|connection refused)\b/i, 'SDK_NETWORK_ERROR'],
  [/\b(?:sockettimeoutexception|timed out|connection timeout|read timeout)\b/i, 'SDK_NETWORK_TIMEOUT'],
  [/\b(?:parameter validation error|invalid parameter|missing required (?:field|parameter))\b/i, 'SDK_PARAMETER_VALIDATION'],
];
const allowedHttpCodes = new Set(['400', '401', '403', '404', '409', '422', '429', '500', '502', '503', '504']);
const stages = new Set([
  'SDK_WRAPPER_READY', 'MODULE_UNAVAILABLE', 'SANDBOX_REQUIRED', 'INVALID_CHECKOUT',
  'SDK_START', 'SDK_START_FAILED', 'SDK_APP_REGISTRATION_ERROR', 'SDK_MERCHANT_OR_APP_ERROR',
  'SDK_PAYMENT_INITIALIZATION_FAILED', 'completed', 'dismissed',
  'SDK_ERROR_UNRECOGNIZED_MESSAGE', 'SDK_ERROR_UNRECOGNIZED_OBJECT', 'SDK_ERROR_UNEXPECTED_TYPE',
  ...sdkCodes.values(), ...reasons.map(([, stage]) => stage),
  ...nativeErrors.values(), ...Array.from(allowedHttpCodes, code => `SDK_PROVIDER_HTTP_${code}`),
]);

function sdkErrorStage(errorData) {
  // Android forwards jsdata as a string. The wrapper can forward a caught Error.
  const object = errorData !== null && typeof errorData === 'object';
  const reason = object ? errorData.message : errorData;
  const code = object ? errorData.code : undefined;
  if (typeof code === 'number' || typeof code === 'string') {
    const known = sdkCodes.get(String(code));
    if (known) return known;
    if (allowedHttpCodes.has(String(code))) return 'SDK_PROVIDER_HTTP_' + code;
  }
  if (reason == null || reason === '') return 'SDK_ERROR_MESSAGE_MISSING';
  if (typeof reason !== 'string') return 'SDK_ERROR_UNEXPECTED_TYPE';
  const message = reason.slice(0, 2048).trim().replace(/\s+/g, ' ');
  if (!message) return 'SDK_ERROR_MESSAGE_MISSING';
  const exact = nativeErrors.get(message);
  if (exact) return exact;
  if (/^PayHere(?:KeyExtraction|ItemProcessing)Exception\b/.test(message)) return 'SDK_PARAMETER_VALIDATION';

  // Forward only known labels, never the provider message or arbitrary numeric values.
  const httpCode = /\b(?:HTTP(?:\/\d(?:\.\d)?)?(?:\s+status(?:\s+code)?)?|response code|status code)\s*[:=]?\s*(\d{3})\b/i.exec(message)?.[1];
  if (allowedHttpCodes.has(httpCode)) return `SDK_PROVIDER_HTTP_${httpCode}`;
  const sdkCode = /\b(?:PHResponse\{status|(?:error|sdk)[ _-]?code)\s*[:=]\s*(-[1-7])\b/i.exec(message)?.[1];
  if (sdkCodes.has(sdkCode)) return sdkCodes.get(sdkCode);
  for (const [pattern, stage] of reasons) {
    if (pattern.test(message)) return stage;
  }
  if (/\b(?:package name|application id|app id|app signature|unregistered app)\b/i.test(message)) return 'SDK_APP_REGISTRATION_ERROR';
  if (/\b(?:merchant|package)\b/i.test(message)) return 'SDK_MERCHANT_OR_APP_ERROR';
  if (message.startsWith('Init Payment method call failed')) return 'SDK_PAYMENT_INITIALIZATION_FAILED';
  return object ? 'SDK_ERROR_UNRECOGNIZED_OBJECT' : 'SDK_ERROR_UNRECOGNIZED_MESSAGE';
}

module.exports = { diagnosticPrefix, isPayHereStage: value => stages.has(value), sdkErrorStage };
