BEGIN;

CREATE TABLE image_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (provider = 'cloudinary'),
  provider_account text NOT NULL CHECK (length(provider_account) BETWEEN 1 AND 128),
  provider_environment text NOT NULL CHECK (provider_environment IN ('development')),
  provider_public_id text NOT NULL CHECK (length(provider_public_id) BETWEEN 1 AND 255),
  provider_asset_id text NOT NULL CHECK (length(provider_asset_id) BETWEEN 1 AND 255),
  secure_url text NOT NULL CHECK (secure_url LIKE 'https://%'),
  owner_module text NOT NULL,
  media_category text NOT NULL,
  resource_type text NOT NULL DEFAULT 'image' CHECK (resource_type = 'image'),
  delivery_type text NOT NULL DEFAULT 'upload' CHECK (delivery_type = 'upload'),
  format text NOT NULL CHECK (format IN ('jpeg', 'png', 'webp')),
  bytes bigint NOT NULL CHECK (bytes BETWEEN 1 AND 5242880),
  width integer NOT NULL CHECK (width BETWEEN 1 AND 4096),
  height integer NOT NULL CHECK (height BETWEEN 1 AND 4096),
  provider_version bigint NOT NULL CHECK (provider_version > 0),
  lifecycle_status text NOT NULL DEFAULT 'unattached'
    CHECK (lifecycle_status IN ('unattached', 'active', 'deletion_pending', 'deleted', 'reconciliation_required')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT image_assets_pixel_limit_check CHECK (width::bigint * height::bigint <= 16777216),
  CONSTRAINT image_assets_module_category_check CHECK (
    (owner_module = 'M01' AND media_category = 'profile-pictures') OR
    (owner_module = 'M02' AND media_category = 'gym-pods') OR
    (owner_module = 'M04' AND media_category IN ('menu-items', 'products')) OR
    (owner_module = 'M06' AND media_category IN ('website-content', 'banners', 'branding'))
  ),
  CONSTRAINT image_assets_provider_public_identity_uq
    UNIQUE (provider, provider_account, provider_environment, resource_type, delivery_type, provider_public_id),
  CONSTRAINT image_assets_provider_asset_identity_uq
    UNIQUE (provider, provider_account, provider_environment, provider_asset_id)
);

CREATE INDEX image_assets_lifecycle_status_idx ON image_assets (lifecycle_status, updated_at);
CREATE INDEX image_assets_owner_category_idx ON image_assets (owner_module, media_category, lifecycle_status);

CREATE TABLE image_asset_operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL DEFAULT 'cloudinary' CHECK (provider = 'cloudinary'),
  provider_account text NOT NULL CHECK (length(provider_account) BETWEEN 1 AND 128),
  provider_environment text NOT NULL CHECK (provider_environment IN ('development')),
  operation_type text NOT NULL CHECK (operation_type IN ('upload', 'delete')),
  operation_status text NOT NULL DEFAULT 'prepared'
    CHECK (operation_status IN ('prepared', 'claimed', 'submitting', 'completed', 'provider_rejected', 'outcome_unknown', 'cancelled')),
  provider_public_id text NOT NULL CHECK (length(provider_public_id) BETWEEN 1 AND 255),
  asset_id uuid REFERENCES image_assets(id) ON DELETE RESTRICT,
  owner_module text NOT NULL,
  media_category text NOT NULL,
  actor_id text CHECK (actor_id IS NULL OR length(actor_id) <= 255),
  target_record_id uuid,
  target_key varchar(32),
  field_path text,
  expected_content_version integer CHECK (expected_content_version IS NULL OR expected_content_version > 0),
  claim_id uuid,
  claim_expires_at timestamptz,
  safe_failure_code text CHECK (safe_failure_code IS NULL OR safe_failure_code ~ '^[A-Z][A-Z0-9_]{0,79}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT image_asset_operations_module_category_check CHECK (
    (owner_module = 'M01' AND media_category = 'profile-pictures') OR
    (owner_module = 'M02' AND media_category = 'gym-pods') OR
    (owner_module = 'M04' AND media_category IN ('menu-items', 'products')) OR
    (owner_module = 'M06' AND media_category IN ('website-content', 'banners', 'branding'))
  ),
  CONSTRAINT image_asset_operations_claim_pair_check CHECK ((claim_id IS NULL) = (claim_expires_at IS NULL)),
  CONSTRAINT image_asset_operations_m06_target_check CHECK (
    owner_module <> 'M06' OR target_key IS NULL OR target_key IN (
      'home', 'about', 'our-pod', 'services', 'cafe', 'faq', 'contact', 'shared-header', 'shared-footer'
    )
  )
);

CREATE UNIQUE INDEX image_asset_operations_upload_identity_uq
  ON image_asset_operations (provider, provider_account, provider_environment, provider_public_id)
  WHERE operation_type = 'upload';
CREATE UNIQUE INDEX image_asset_operations_active_delete_uq
  ON image_asset_operations (asset_id)
  WHERE operation_type = 'delete' AND operation_status IN ('prepared', 'claimed', 'submitting', 'outcome_unknown');
CREATE INDEX image_asset_operations_recovery_idx
  ON image_asset_operations (operation_status, updated_at);
CREATE INDEX image_asset_operations_target_idx
  ON image_asset_operations (owner_module, target_key, target_record_id, created_at DESC);

CREATE TABLE m06_website_content_image_references (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_content_id uuid NOT NULL REFERENCES website_contents(id) ON DELETE RESTRICT,
  content_key varchar(32) NOT NULL REFERENCES website_contents(content_key) ON DELETE RESTRICT,
  asset_id uuid NOT NULL REFERENCES image_assets(id) ON DELETE RESTRICT,
  field_path text NOT NULL,
  reference_type text NOT NULL CHECK (reference_type IN ('draft', 'published')),
  content_version integer NOT NULL CHECK (content_version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT m06_website_content_image_reference_field_uq
    UNIQUE (website_content_id, field_path, reference_type),
  CONSTRAINT m06_website_content_image_reference_field_check CHECK (
    (content_key = 'home' AND field_path IN ('sections.hero.backgroundImage', 'sections.ourPod.image', 'sections.cafe.image')) OR
    (content_key = 'about' AND field_path IN ('sections.hero.image', 'sections.cafePromotion.image')) OR
    (content_key = 'our-pod' AND field_path IN ('sections.hero.image', 'sections.stepInside.images[0].image', 'sections.stepInside.images[1].image', 'sections.builtAroundYou.image')) OR
    (content_key = 'services' AND field_path = 'sections.hero.image') OR
    (content_key = 'cafe' AND field_path IN ('sections.hero.image', 'sections.cafeExperience.image'))
  )
);

CREATE INDEX m06_website_content_image_references_asset_idx
  ON m06_website_content_image_references (asset_id, reference_type);

COMMIT;
