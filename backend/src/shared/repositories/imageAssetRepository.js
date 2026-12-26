const createImageAssetRepository = ({ db }) => {
  if (!db || typeof db.query !== 'function') throw new TypeError('A query-capable database client is required.');
  return {
    async create(asset, executor = db) {
      const { rows: [row] } = await executor.query(
        `INSERT INTO image_assets (provider, provider_account, provider_environment, provider_public_id, provider_asset_id,
          secure_url, owner_module, media_category, resource_type, delivery_type, format, bytes, width, height, provider_version, lifecycle_status)
         VALUES ('cloudinary',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
        [asset.providerAccount, asset.providerEnvironment, asset.publicId, asset.assetId, asset.secureUrl,
          asset.module, asset.category, asset.resourceType, asset.deliveryType, asset.format, asset.bytes,
          asset.width, asset.height, asset.version, asset.lifecycleStatus || 'unattached']
      );
      return row;
    },
    async findById(id, executor = db, { forUpdate = false } = {}) {
      const { rows: [row] } = await executor.query(`SELECT * FROM image_assets WHERE id=$1${forUpdate ? ' FOR UPDATE' : ''}`, [id]);
      return row || null;
    },
    async findManagedWebsiteImageByUrl(secureUrl, executor = db) {
      const { rows: [row] } = await executor.query(
        `SELECT id FROM image_assets
          WHERE secure_url=$1 AND owner_module='M06' AND media_category='website-content'
            AND lifecycle_status NOT IN ('deletion_pending','deleted','reconciliation_required')
          LIMIT 1`,
        [secureUrl]
      );
      return row || null;
    },
    async updateStatus(id, status, executor = db) {
      const { rows: [row] } = await executor.query('UPDATE image_assets SET lifecycle_status=$2, updated_at=now() WHERE id=$1 RETURNING *', [id, status]);
      return row || null;
    },
  };
};

module.exports = { createImageAssetRepository };
