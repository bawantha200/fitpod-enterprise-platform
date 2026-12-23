# M06 Page Settings Cloudinary Image Upload Handover

## Scope

The Admin Page Settings editor can upload images for twelve approved website content fields. Header branding, banners, and physical asset deletion are not included. Cafe menu and checkout remain separate from the M06 Cafe marketing page.

## Request contract

`POST /api/admin/website-contents/:contentKey/images` accepts the raw image bytes as the request body. Send one JPEG, PNG, or WebP file (`Content-Type: image/jpeg`, `image/png`, or `image/webp`) with:

- `X-Website-Content-Field`: an approved field path for the content key.
- `X-Website-Content-Version`: the current positive content version.

The route applies existing Admin authentication before parsing the body, enforces the 5 MiB body limit, and selects the M06 `website-content` media category server-side. Browser requests use the existing authenticated Admin transport; Cloudinary credentials remain backend-only.

## Save and publication flow

Upload returns a verified secure URL and updates only local editor state and preview. Save Draft explicitly persists draft content and managed image references transactionally with version checks. Publish explicitly copies the draft to published content and updates published references transactionally. Reset/replacement changes editor content; it does not delete a provider asset. Published images remain referenced until a later explicit publication changes those references.

## Operations and checks

The backend stores assets, prepared operations, and M06 draft/published references in `image_assets`, `image_asset_operations`, and `m06_website_content_image_references`. The production migration was applied and the three tables and repository-required privileges were verified. Uploads use the shared Sharp validator and image storage service; provider outcomes are normalized and uncertain writes must not be blindly retried.

For local development, ensure `DATABASE_URL` and `DATABASE_NEON_BRANCH_ID` identify the intended database branch. Do not point local testing at production unless separately authorized. No Cloudinary credentials belong in frontend variables or browser requests.

## Known follow-up

Banner upload, shared-header logo upload, and physical deletion remain pending. Customer rendering of published Cafe marketing content remains a cross-module integration pending approval; Cafe storefront/menu behavior is outside this feature.
