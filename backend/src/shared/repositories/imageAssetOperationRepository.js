const createImageAssetOperationRepository = ({ db }) => {
  if (!db || typeof db.query !== 'function') throw new TypeError('A query-capable database client is required.');
  return {
    async prepare(operation, executor = db) {
      const { rows: [row] } = await executor.query(
        `INSERT INTO image_asset_operations (id, provider, provider_account, provider_environment, operation_type,
          operation_status, provider_public_id, asset_id, owner_module, media_category, actor_id, target_record_id, target_key, field_path, expected_content_version)
         VALUES ($1,'cloudinary',$2,'development',$3,'prepared',$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
        [operation.id, operation.providerAccount, operation.type, operation.publicId, operation.assetId || null, operation.module, operation.category,
          operation.actorId || null, operation.targetRecordId || null, operation.targetKey || null, operation.fieldPath || null,
          operation.expectedContentVersion || null]
      );
      return row;
    },
    async claim(id, claimId, executor = db) {
      const { rows: [row] } = await executor.query(
        `UPDATE image_asset_operations SET operation_status='claimed', claim_id=$2, claim_expires_at=now()+interval '2 minutes', updated_at=now()
         WHERE id=$1 AND operation_status='prepared' RETURNING *`, [id, claimId]
      );
      return row || null;
    },
    async setStatus(id, status, code, executor = db) {
      const { rows: [row] } = await executor.query(
        `UPDATE image_asset_operations SET operation_status=$2, safe_failure_code=$3, updated_at=now(),
         completed_at=CASE WHEN $2 IN ('completed','provider_rejected','cancelled') THEN now() ELSE completed_at END
         WHERE id=$1 RETURNING *`, [id, status, code || null]
      );
      return row || null;
    },
    async get(id, executor = db) {
      const { rows: [row] } = await executor.query('SELECT * FROM image_asset_operations WHERE id=$1', [id]);
      return row || null;
    },
  };
};

module.exports = { createImageAssetOperationRepository };
