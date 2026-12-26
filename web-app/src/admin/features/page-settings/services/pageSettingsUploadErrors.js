const knownFailures = {
  INVALID_WEBSITE_IMAGE_TARGET: 'Select an approved website image field.',
  INVALID_WEBSITE_CONTENT_VERSION: 'Load the database draft before uploading.',
  INVALID_IMAGE_UPLOAD_BODY: 'Choose a non-empty JPEG, PNG, or WebP image.',
  UNSUPPORTED_IMAGE_FORMAT: 'Choose a JPEG, PNG, or WebP image.',
  INVALID_IMAGE: 'The file could not be decoded as an image. Choose another file.',
  IMAGE_MIME_TYPE_MISMATCH: 'The file contents do not match the selected image type.',
  IMAGE_DIMENSIONS_EXCEEDED: 'The image dimensions exceed the allowed limit. Resize it and try again.',
  IMAGE_FILE_TOO_LARGE: 'Images must be 5 MiB or smaller.',
  ANIMATED_IMAGE_NOT_ALLOWED: 'Choose a still image. Animated images are unsupported.',
  IMAGE_UPLOAD_BUSY: 'Upload capacity is busy. Wait briefly, then try again.',
  IMAGE_VALIDATION_BUSY: 'Image validation is busy. Wait briefly, then try again.',
  IMAGE_VALIDATION_UNAVAILABLE: 'Image validation is unavailable. Try again when service is restored.',
  IMAGE_STORAGE_NOT_CONFIGURED: 'Image storage needs configuration. Contact an administrator.',
  IMAGE_STORAGE_UNAVAILABLE: 'Image storage is unavailable. Try again when service is restored.',
  IMAGE_PROVIDER_AUTH_FAILED: 'Image storage rejected the server credentials. Contact an administrator.',
  IMAGE_PROVIDER_RATE_LIMITED: 'Image storage is rate limited. Wait before trying again.',
  IMAGE_UPLOAD_RATE_LIMITED: 'Too many uploads. Wait before trying again.',
  IMAGE_REQUEST_TIMEOUT: 'Image transfer took too long. Check your connection and try again.',
  CONTENT_NOT_FOUND: 'This database target is unavailable. Refresh the server version.',
};

export function classifyPageSettingsUploadError(error) {
  const { status, kind, websiteContent } = error ?? {};
  const code = websiteContent?.code;
  if (status === 401 || kind === 'unauthorized') return { status: 'error', message: 'Sign in again before uploading.' };
  if (status === 403 || kind === 'forbidden') return { status: 'error', message: 'Your account cannot upload website images.' };
  if (code === 'VERSION_CONFLICT') return { status: 'conflict', message: 'The database draft changed. Refresh and review it before uploading.' };
  if (Object.hasOwn(knownFailures, code)) return { status: 'error', message: knownFailures[code] };
  if (status === 415) return { status: 'error', message: knownFailures.UNSUPPORTED_IMAGE_FORMAT };
  if (status === 413) return { status: 'error', message: knownFailures.IMAGE_FILE_TOO_LARGE };
  if (status === 429) return { status: 'error', message: knownFailures.IMAGE_UPLOAD_RATE_LIMITED };
  if (status === 400) return { status: 'error', message: 'The upload request was rejected. Review the selected file.' };
  const reason = kind === 'network' ? 'The connection dropped or timed out during upload.' : 'The upload outcome could not be confirmed.';
  return { status: 'uncertain', message: reason + ' Ask an administrator to verify it before retrying.' };
}
