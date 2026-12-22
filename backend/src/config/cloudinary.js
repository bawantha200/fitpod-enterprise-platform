const createImageStorageError = (code, message) => {
  const error = new Error(message);
  error.name = 'ImageStorageConfigurationError';
  error.code = code;
  error.statusCode = 503;
  return error;
};

const missingConfigurationError = () => createImageStorageError(
  'IMAGE_STORAGE_NOT_CONFIGURED',
  'Image storage is not configured.'
);

const initializationError = () => createImageStorageError(
  'IMAGE_STORAGE_UNAVAILABLE',
  'Image storage is temporarily unavailable.'
);

const createCloudinaryConfig = ({ env = process.env, sdk } = {}) => {
  let client;

  const getCloudinaryAccountIdentity = () => {
    const cloudName = env.CLOUDINARY_CLOUD_NAME;
    const apiKey = env.CLOUDINARY_API_KEY;
    const apiSecret = env.CLOUDINARY_API_SECRET;
    if ([cloudName, apiKey, apiSecret].some((value) => typeof value !== 'string' || value.trim() === '')) {
      throw missingConfigurationError();
    }
    return cloudName;
  };

  const getCloudinaryClient = () => {
    if (client) return client;

    const cloudName = getCloudinaryAccountIdentity();
    const apiKey = env.CLOUDINARY_API_KEY;
    const apiSecret = env.CLOUDINARY_API_SECRET;

    let cloudinary;
    try {
      cloudinary = sdk || require('cloudinary').v2;
      if (!cloudinary || typeof cloudinary.config !== 'function') {
        throw new Error('Cloudinary SDK configuration is unavailable.');
      }

      cloudinary.config({
        cloud_name: cloudName,
        api_key: apiKey,
        api_secret: apiSecret,
        secure: true,
      });
    } catch (_error) {
      throw initializationError();
    }

    client = cloudinary;
    return client;
  };

  return { getCloudinaryClient, getCloudinaryAccountIdentity };
};

const defaultConfig = createCloudinaryConfig();

module.exports = {
  createCloudinaryConfig,
  getCloudinaryClient: defaultConfig.getCloudinaryClient,
  getCloudinaryAccountIdentity: defaultConfig.getCloudinaryAccountIdentity,
};
