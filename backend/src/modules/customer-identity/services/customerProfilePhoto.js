const pool = require('../../../shared/db/db');

const inputLimit = 4 * 1024 * 1024;
const storedLimit = 256 * 1024;
const formats = {
  'image/jpeg': { name: 'jpeg', matches: bytes => bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) },
  'image/png': { name: 'png', matches: bytes => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
  'image/webp': { name: 'webp', matches: bytes => bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' },
};
const eligible = `u.id = $1 AND u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL`;
const ownsProfile = `FROM public.customer_profiles p JOIN public.users u ON u.id = p.user_id`;
const problem = (status, message) => Object.assign(new Error(message), { status });
let processing = 0;

async function encodePhoto(bytes, contentType) {
  const format = formats[contentType];
  if (!format || !Buffer.isBuffer(bytes) || !format.matches(bytes)) {
    throw problem(415, 'Choose a valid JPEG, PNG, or WebP image.');
  }
  if (bytes.length > inputLimit) throw problem(413, 'Choose a photo no larger than 4 MiB.');
  if (processing >= 3) throw problem(503, 'Photo processing is busy. Try again shortly.');
  let sharp;
  try {
    sharp = require('sharp');
  } catch {
    throw problem(503, 'Photo processing is unavailable.');
  }
  processing += 1;
  try {
    const image = sharp(bytes, { limitInputPixels: 12_000_000, failOn: 'warning' });
    const { format: decoded, width, height, pages } = await image.metadata();
    if (decoded !== format.name || !(width > 0 && width <= 4096) || !(height > 0 && height <= 4096) || (pages ?? 1) !== 1) {
      throw problem(400, 'Choose a still image no wider or taller than 4096 pixels.');
    }
    const webp = await image.autoOrient().resize(384, 384, { fit: 'inside', withoutEnlargement: true })
      .timeout({ seconds: 5 }).webp({ quality: 82 }).toBuffer();
    if (webp.length > storedLimit) throw problem(413, 'The processed photo exceeds 256 KiB. Choose a smaller photo.');
    return webp;
  } catch (error) {
    if (error.status) throw error;
    throw problem(400, 'The image is invalid or exceeds processing limits.');
  } finally {
    processing -= 1;
  }
}

async function getPhoto(id) {
  const { rows: [photo] } = await pool.query(`SELECT photo.webp_bytes ${ownsProfile}
    JOIN public.customer_profile_photos photo ON photo.customer_profile_id = p.id WHERE ${eligible}`, [id]);
  return photo?.webp_bytes;
}

async function savePhoto(id, bytes, contentType) {
  const webp = await encodePhoto(bytes, contentType);
  const { rowCount } = await pool.query(`INSERT INTO public.customer_profile_photos (customer_profile_id, webp_bytes)
    SELECT p.id, $2 ${ownsProfile} WHERE ${eligible}
    ON CONFLICT (customer_profile_id) DO UPDATE SET webp_bytes = EXCLUDED.webp_bytes, updated_at = now()`, [id, webp]);
  if (rowCount !== 1) throw problem(404, 'Customer profile is unavailable.');
  return webp;
}

async function removePhoto(id) {
  await pool.query(`DELETE FROM public.customer_profile_photos photo USING public.customer_profiles p, public.users u
    WHERE photo.customer_profile_id = p.id AND p.user_id = u.id AND ${eligible}`, [id]);
}

module.exports = { getPhoto, savePhoto, removePhoto, inputLimit, supportedTypes: Object.keys(formats) };
