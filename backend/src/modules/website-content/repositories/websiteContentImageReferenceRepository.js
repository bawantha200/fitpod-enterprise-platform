const FIELD_PATHS = Object.freeze({
  home: ['sections.hero.backgroundImage', 'sections.ourPod.image', 'sections.cafe.image'],
  about: ['sections.hero.image', 'sections.cafePromotion.image'],
  'our-pod': ['sections.hero.image', 'sections.stepInside.images[0].image', 'sections.stepInside.images[1].image', 'sections.builtAroundYou.image'],
  services: ['sections.hero.image'],
  cafe: ['sections.hero.image', 'sections.cafeExperience.image'],
  'shared-header': ['sections.brand.logoReference'],
});

const createWebsiteContentImageReferenceRepository = ({ db }) => {
  if (!db || typeof db.query !== 'function') throw new TypeError('A query-capable database client is required.');
  return {
    async replaceReferences({ websiteContentId, contentKey, assetByPath, referenceType, contentVersion }, executor = db) {
      if (!Object.hasOwn(FIELD_PATHS, contentKey) || !['draft', 'published'].includes(referenceType)
        || !Number.isSafeInteger(contentVersion) || contentVersion < 1) throw new TypeError('Invalid managed image reference contract.');
      const target = await executor.query('SELECT id FROM website_contents WHERE id=$1 AND content_key=$2 FOR UPDATE', [websiteContentId, contentKey]);
      if (!target.rows.length) throw new Error('Website content target does not match the requested content key.');
      const allowed = FIELD_PATHS[contentKey];
      for (const path of Object.keys(assetByPath || {})) if (!allowed.includes(path)) throw new TypeError('Unsupported website image field.');
      const existing = await executor.query('SELECT asset_id FROM m06_website_content_image_references WHERE website_content_id=$1 AND reference_type=$2 ORDER BY asset_id FOR UPDATE', [websiteContentId, referenceType]);
      const assetIds = [...new Set([...Object.values(assetByPath || {}), ...existing.rows.map((row) => row.asset_id)])].sort();
      if (assetIds.length) {
        const locked = await executor.query('SELECT id FROM image_assets WHERE id=ANY($1::uuid[]) AND lifecycle_status NOT IN (\'deletion_pending\',\'deleted\',\'reconciliation_required\') ORDER BY id FOR UPDATE', [assetIds]);
        if (locked.rows.length !== assetIds.length) throw new Error('A managed image is unavailable for reference.');
      }
      await executor.query('DELETE FROM m06_website_content_image_references WHERE website_content_id=$1 AND reference_type=$2', [websiteContentId, referenceType]);
      for (const [fieldPath, assetId] of Object.entries(assetByPath || {})) {
        await executor.query(`INSERT INTO m06_website_content_image_references
          (website_content_id, content_key, asset_id, field_path, reference_type, content_version)
          VALUES ($1,$2,$3,$4,$5,$6)`, [websiteContentId, contentKey, assetId, fieldPath, referenceType, contentVersion]);
        await executor.query("UPDATE image_assets SET lifecycle_status='active', updated_at=now() WHERE id=$1", [assetId]);
      }
    },
    async hasReferences(assetId, executor = db, { forUpdate = false } = {}) {
      const result = await executor.query('SELECT EXISTS(SELECT 1 FROM m06_website_content_image_references WHERE asset_id=$1) AS found', [assetId]);
      return Boolean(result.rows[0]?.found);
    },
  };
};

module.exports = { FIELD_PATHS, createWebsiteContentImageReferenceRepository };
