BEGIN;

-- Header logo references are now managed by the existing M06 image workflow.
-- This migration only widens the existing field allowlist; it does not alter
-- content, image assets, permissions, retention or deletion behavior.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.m06_website_content_image_references'::regclass
      AND conname = 'm06_website_content_image_reference_field_check'
  ) THEN
    RAISE EXCEPTION 'Expected managed website image reference constraint is missing';
  END IF;
END $$;

ALTER TABLE public.m06_website_content_image_references
  DROP CONSTRAINT m06_website_content_image_reference_field_check;

ALTER TABLE public.m06_website_content_image_references
  ADD CONSTRAINT m06_website_content_image_reference_field_check CHECK (
    (content_key = 'home' AND field_path IN ('sections.hero.backgroundImage', 'sections.ourPod.image', 'sections.cafe.image')) OR
    (content_key = 'about' AND field_path IN ('sections.hero.image', 'sections.cafePromotion.image')) OR
    (content_key = 'our-pod' AND field_path IN ('sections.hero.image', 'sections.stepInside.images[0].image', 'sections.stepInside.images[1].image', 'sections.builtAroundYou.image')) OR
    (content_key = 'services' AND field_path = 'sections.hero.image') OR
    (content_key = 'cafe' AND field_path IN ('sections.hero.image', 'sections.cafeExperience.image')) OR
    (content_key = 'shared-header' AND field_path = 'sections.brand.logoReference')
  );

COMMIT;
