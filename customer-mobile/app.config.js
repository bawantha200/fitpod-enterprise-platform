module.exports = ({ config }) => {
  const profile = process.env.EAS_BUILD_PROFILE;
  const developmentApp = profile
    ? ['development', 'development-secure'].includes(profile)
    : process.env.FITPOD_DEVELOPMENT_APP === 'true';
  if (!developmentApp) return config;

  return {
    ...config,
    owner: 'bawanthas-team',
    slug: 'fitpod',
    android: {
      ...config.android,
      package: 'com.fitpod.customer.dev',
    },
    extra: {
      ...config.extra,
      eas: {
        ...config.extra?.eas,
        projectId: 'b7726061-ac43-4658-9dd2-e411143d111d',
      },
    },
  };
};
