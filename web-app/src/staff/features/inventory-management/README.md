# Module 05 — Inventory Staff interface

The Staff Portal uses browser-local inventory under `/staff/inventory`. Records are scoped to the signed-in Staff ID and browser origin. They are not synchronized with Neon, other devices, or the live Café catalogue. Browser storage is readable by users of the same browser profile. Use non-sensitive practice data only. Clearing site data removes it.

In **Recipes**, choose **Add recipe**, enter a name, and select an active ingredient. **Add raw material** is available inside the editor with material creation permission. Enter quantities per serving and save. Select a saved recipe to edit it. Recipes do not deduct stock.

The separate preview in `web-app/tests/inventoryPreview.jsx` uses sample data in memory. It resets on refresh. The live database recipe integration remains unmounted pending review.
