const DEFAULT_DEVELOPMENT_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:8081',
  'http://localhost:19006',
];

const createCorsOptions = (env = process.env) => {
  const configuredOrigins = String(env.CORS_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (configuredOrigins.some(value => {
    const url = URL.parse(value);
    return !url || url.origin !== value || !['https:', 'http:'].includes(url.protocol) || value.includes('*');
  })) throw new Error('CORS_ORIGINS requires exact HTTP or HTTPS origins.');
  const allowedOrigins = new Set([
    ...configuredOrigins,
    ...(env.NODE_ENV === 'production' ? [] : DEFAULT_DEVELOPMENT_ORIGINS),
  ]);

  return {
    origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  };
};

module.exports = { createCorsOptions, DEFAULT_DEVELOPMENT_ORIGINS };
