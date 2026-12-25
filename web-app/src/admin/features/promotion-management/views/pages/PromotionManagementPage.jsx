import usePromotionManagement from '../../viewmodels/usePromotionManagement';
import AdminDialog from '../../../../../shared/components/Dialog';
import AdminScrollRegion from '../../../../components/AdminScrollRegion';

const inputClass = 'w-full rounded-lg border border-adm-line bg-adm-chip px-3 py-2.5 text-sm text-white outline-none focus:border-adm-lime';
const errorClass = 'mt-1 text-xs text-red-300';

function FieldError({ children }) {
  return children ? <p className={errorClass} role="alert">{children}</p> : null;
}

function PromotionStatus({ promotion }) {
  const status = promotion.isActive ? 'Enabled' : 'Disabled';
  const classes = promotion.isActive ? 'bg-[#20301A] text-adm-green' : 'bg-adm-chip text-adm-muted';
  return <span className={`inline-flex rounded-md px-2.5 py-1 text-xs font-semibold ${classes}`}>{status}</span>;
}

function displayDate(value, timeZone) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Invalid date';
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium', timeStyle: 'short', timeZone,
    }).format(date);
  } catch {
    return 'Timezone unavailable';
  }
}

function targetLabels(promotion, categories, items) {
  if (promotion.eligibilityScope === 'all_items') return 'All Café items';
  const categoryNames = categories.filter((category) => promotion.categoryIds.includes(category.id)).map((category) => category.name);
  const itemNames = items.filter((item) => promotion.productIds.includes(item.id)).map((item) => item.name);
  const labels = [...itemNames, ...categoryNames];
  return labels.length ? labels.join(', ') : 'Selected targets unavailable';
}

export default function PromotionManagementPage({ notificationsOnly = false } = {}) {
  const vm = usePromotionManagement();
  const updatePromotionField = (field, value) => vm.setPromotionForm((current) => ({ ...current, [field]: value }));
  const toggleSelection = (field, id) => updatePromotionField(field,
    vm.promotionForm[field].includes(id)
      ? vm.promotionForm[field].filter((value) => value !== id)
      : [...vm.promotionForm[field], id]);
  const handleSavePromotion = (event) => {
    event.preventDefault();
    void vm.savePromotion();
  };
  const handleSaveDraft = () => {
    alert(vm.saveDraft() ? 'Announcement draft saved in this page session.' : 'Please enter a title and message.');
  };
  const handlePreview = () => {
    if (!vm.form.title.trim() || !vm.form.message.trim()) {
      alert('Please enter a title and message.');
      return;
    }
    vm.setShowPreview(true);
  };

  return (
    <div className="min-h-full space-y-5 text-white">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold leading-tight">{notificationsOnly ? 'Notifications' : 'Café promotions'}</h1>
          <p className="mt-1 max-w-2xl text-sm text-adm-muted">
            {notificationsOnly
              ? 'Compose announcement previews and review clearly labelled sample history.'
              : 'Configure persisted Café offers. The backend validates eligibility, limits and the final order discount.'}
          </p>
        </div>
        {!notificationsOnly && <button type="button" onClick={vm.openCreatePromotion} className="w-full rounded-lg bg-adm-lime px-4 py-3 text-sm font-semibold text-black hover:brightness-110 sm:w-auto">
          + Create Café promotion
        </button>}
      </header>

      {!notificationsOnly && vm.notice && <p role="status" className="rounded-lg border border-adm-line bg-adm-card px-4 py-3 text-sm text-adm-green">{vm.notice}</p>}
      {!notificationsOnly && vm.actionError && <p role="alert" className="rounded-lg border border-red-900 bg-red-950/40 px-4 py-3 text-sm text-red-200">{vm.actionError}</p>}

      {!notificationsOnly && <section aria-labelledby="cafe-promotion-list-title" className="rounded-xl border border-adm-line bg-adm-card p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="cafe-promotion-list-title" className="text-base font-semibold">Saved Café promotions</h2>
            <p className="mt-1 text-xs text-adm-muted">Only promotions returned by the Café backend appear here.</p>
          </div>
          <button type="button" onClick={() => void vm.reloadPromotions()} disabled={vm.isLoading} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-sm font-semibold disabled:opacity-50">
            {vm.isLoading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        {vm.isLoading && <p role="status" className="rounded-lg bg-adm-chip p-5 text-sm text-adm-muted">Loading Café promotions…</p>}
        {!vm.isLoading && vm.loadError && (
          <div className="rounded-lg border border-red-900 bg-red-950/30 p-4" role="alert">
            <p className="text-sm text-red-200">{vm.loadError}</p>
            <button type="button" onClick={() => void vm.reloadPromotions()} className="mt-3 rounded-lg bg-adm-lime px-3 py-2 text-sm font-semibold text-black">Try again</button>
          </div>
        )}
        {!vm.isLoading && !vm.loadError && vm.promotions.length === 0 && (
          <p className="rounded-lg border border-dashed border-adm-line p-6 text-center text-sm text-adm-muted">No Café promotions have been created yet.</p>
        )}
        {!vm.isLoading && !vm.loadError && vm.promotions.length > 0 && (
          <div className="grid gap-3 lg:grid-cols-2">
            {vm.promotions.map((promotion) => (
              <article key={promotion.id} className="min-w-0 rounded-xl border border-adm-line bg-adm-chip p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="break-words text-base font-semibold">{promotion.name}</h3>
                    <p className="mt-1 text-xs text-adm-muted">{promotion.discountType === 'percentage'
                      ? `${promotion.discountValue}% discount`
                      : `LKR ${promotion.discountValue} fixed discount`}</p>
                  </div>
                  <PromotionStatus promotion={promotion} />
                </div>
                {promotion.description && <p className="mt-3 whitespace-pre-wrap text-sm text-adm-muted">{promotion.description}</p>}
                <dl className="mt-3 grid gap-x-3 gap-y-2 text-xs sm:grid-cols-2">
                  <div><dt className="text-adm-muted">Promo code</dt><dd className="mt-0.5 font-semibold">{promotion.promoCode || 'No code'}</dd></div>
                  <div><dt className="text-adm-muted">Audience</dt><dd className="mt-0.5">{promotion.audienceType === 'all_customers' ? 'All customers' : `${promotion.customerIds.length} selected customer(s)`}</dd></div>
                  <div className="sm:col-span-2"><dt className="text-adm-muted">Eligible items (product OR category)</dt><dd className="mt-0.5 break-words">{targetLabels(promotion, vm.catalog.categories, vm.catalog.items)}</dd></div>
                  <div><dt className="text-adm-muted">Starts</dt><dd className="mt-0.5">{displayDate(promotion.startsAt, promotion.timezoneName)}</dd></div>
                  <div><dt className="text-adm-muted">Ends</dt><dd className="mt-0.5">{displayDate(promotion.endsAt, promotion.timezoneName)}</dd></div>
                  <div><dt className="text-adm-muted">Global limit</dt><dd className="mt-0.5">{promotion.maxRedemptions ?? 'No limit'}</dd></div>
                  <div><dt className="text-adm-muted">Per-customer limit</dt><dd className="mt-0.5">{promotion.perCustomerLimit ?? 'No limit'}</dd></div>
                </dl>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={() => void vm.openPromotionDetails(promotion)} disabled={vm.isLoadingDetails} className="rounded-lg border border-adm-line px-3 py-2 text-xs font-semibold hover:bg-adm-line">View details</button>
                  <button type="button" onClick={() => void vm.openEditPromotion(promotion)} disabled={vm.isLoadingDetails} className="rounded-lg border border-adm-line px-3 py-2 text-xs font-semibold hover:bg-adm-line">Edit</button>
                  <button type="button" onClick={() => void vm.togglePromotionActive(promotion)} disabled={vm.busyPromotionId === promotion.id} className="rounded-lg bg-adm-lime px-3 py-2 text-xs font-semibold text-black disabled:opacity-50">
                    {vm.busyPromotionId === promotion.id ? 'Saving…' : promotion.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>}

      {!notificationsOnly && vm.isLoadingDetails && <p className="text-sm text-adm-muted" role="status">Loading promotion details…</p>}
      {!notificationsOnly && vm.detailsPromotion && (
        <AdminDialog labelledBy="promotion-details-title" onDismiss={vm.closePromotionDetails}>
          <div className="w-full max-w-xl rounded-xl border border-adm-line bg-adm-card p-5">
            <div className="flex items-start justify-between gap-3">
              <div><h2 id="promotion-details-title" className="text-lg font-semibold">{vm.detailsPromotion.name}</h2><p className="mt-1 text-xs text-adm-muted">Backend promotion details</p></div>
              <button type="button" aria-label="Close promotion details" onClick={vm.closePromotionDetails} className="size-11 shrink-0 rounded-lg text-xl text-adm-muted hover:text-white">×</button>
            </div>
            <dl className="mt-4 grid gap-3 rounded-lg bg-adm-chip p-4 text-sm sm:grid-cols-2">
              <div><dt className="text-xs text-adm-muted">Status</dt><dd className="mt-1"><PromotionStatus promotion={vm.detailsPromotion} /></dd></div>
              <div><dt className="text-xs text-adm-muted">Promo code</dt><dd className="mt-1 font-semibold">{vm.detailsPromotion.promoCode || 'No code'}</dd></div>
              <div><dt className="text-xs text-adm-muted">Discount</dt><dd className="mt-1">{vm.detailsPromotion.discountType === 'percentage' ? `${vm.detailsPromotion.discountValue}%` : `LKR ${vm.detailsPromotion.discountValue}`}</dd></div>
              <div><dt className="text-xs text-adm-muted">Audience</dt><dd className="mt-1">{vm.detailsPromotion.audienceType === 'all_customers' ? 'All customers' : `${vm.detailsPromotion.customerIds.length} selected customer(s)`}</dd></div>
              <div><dt className="text-xs text-adm-muted">Starts</dt><dd className="mt-1">{displayDate(vm.detailsPromotion.startsAt, vm.detailsPromotion.timezoneName)}</dd></div>
              <div><dt className="text-xs text-adm-muted">Ends</dt><dd className="mt-1">{displayDate(vm.detailsPromotion.endsAt, vm.detailsPromotion.timezoneName)}</dd></div>
              <div><dt className="text-xs text-adm-muted">Timezone</dt><dd className="mt-1">{vm.detailsPromotion.timezoneName}</dd></div>
              <div><dt className="text-xs text-adm-muted">Global / per-customer limit</dt><dd className="mt-1">{vm.detailsPromotion.maxRedemptions ?? 'No limit'} / {vm.detailsPromotion.perCustomerLimit ?? 'No limit'}</dd></div>
              <div className="sm:col-span-2"><dt className="text-xs text-adm-muted">Eligible items</dt><dd className="mt-1 break-words">{targetLabels(vm.detailsPromotion, vm.catalog.categories, vm.catalog.items)}</dd></div>
              {vm.detailsPromotion.description && <div className="sm:col-span-2"><dt className="text-xs text-adm-muted">Description</dt><dd className="mt-1 whitespace-pre-wrap">{vm.detailsPromotion.description}</dd></div>}
            </dl>
            <p className="mt-3 text-xs text-adm-muted">This view shows promotion configuration only; redemption totals and order pricing remain backend-owned.</p>
          </div>
        </AdminDialog>
      )}

      {notificationsOnly && <section className="grid gap-5 2xl:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="text-base font-semibold">Demo campaign placeholders</h2><p className="mt-1 text-xs text-adm-muted">Legacy sample content only; these rows are not Café promotion records.</p></div>
            <span className="rounded-md bg-adm-chip px-2 py-1 text-xs text-adm-muted">Demo only</span>
          </div>
          <AdminScrollRegion label="Demo campaign placeholders">
            <table className="mt-4 w-full min-w-[560px] text-left text-xs">
              <thead><tr className="bg-adm-chip text-adm-muted"><th className="rounded-l-lg px-3 py-3">Campaign</th><th className="px-3 py-3">Audience</th><th className="px-3 py-3">Validity</th><th className="rounded-r-lg px-3 py-3">Sample status</th></tr></thead>
              <tbody>{vm.campaigns.map((campaign) => <tr key={campaign.id} className="border-b border-adm-line"><td className="px-3 py-3 font-semibold">{campaign.name}</td><td className="px-3 py-3 text-adm-muted">{campaign.audience}</td><td className="px-3 py-3 text-adm-muted">{campaign.validity}</td><td className="px-3 py-3 text-adm-muted">{campaign.status}</td></tr>)}</tbody>
            </table>
          </AdminScrollRegion>
        </div>

        <div className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h2 className="text-base font-semibold">Announcement composer</h2><p className="mt-1 text-xs text-adm-muted">Notification delivery is not connected. Preview and drafts remain local only.</p></div>
            <span className="rounded-md bg-adm-chip px-2 py-1 text-xs text-adm-muted">Integration placeholder</span>
          </div>
          <div className="mt-4 space-y-3">
            <label className="block text-xs text-adm-muted">Title<input className={`${inputClass} mt-1`} value={vm.form.title} onChange={(event) => vm.updateForm('title', event.target.value)} /></label>
            <label className="block text-xs text-adm-muted">Audience<select className={`${inputClass} mt-1`} value={vm.form.audience} onChange={(event) => vm.updateForm('audience', event.target.value)}>{vm.audienceOptions.map((option) => <option key={option}>{option}</option>)}</select></label>
            <label className="block text-xs text-adm-muted">Channel<select className={`${inputClass} mt-1`} value={vm.form.channel} onChange={(event) => vm.updateForm('channel', event.target.value)}>{vm.channelOptions.map((option) => <option key={option}>{option}</option>)}</select></label>
            <label className="block text-xs text-adm-muted">Message<textarea rows="4" className={`${inputClass} mt-1 resize-y`} value={vm.form.message} onChange={(event) => vm.updateForm('message', event.target.value)} /></label>
            <label className="block text-xs text-adm-muted">Delivery<select className={`${inputClass} mt-1`} value={vm.form.delivery} onChange={(event) => vm.updateForm('delivery', event.target.value)}>{vm.deliveryOptions.map((option) => <option key={option}>{option}</option>)}</select></label>
            <div className="flex flex-wrap gap-2"><button type="button" onClick={handlePreview} className="rounded-lg border border-adm-line px-3 py-2 text-sm">Preview only</button><button type="button" onClick={handleSaveDraft} className="rounded-lg border border-adm-line px-3 py-2 text-sm">Save local draft</button></div>
            {vm.drafts.length > 0 && <p className="text-xs text-adm-muted">{vm.drafts.length} local draft(s) in this page session.</p>}
          </div>
        </div>
      </section>}

      {notificationsOnly && <section className="rounded-xl border border-adm-line bg-adm-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-base font-semibold">Demo notification history</h2><p className="mt-1 text-xs text-adm-muted">Sample rows only. They do not represent delivery or consent records.</p></div><span className="rounded-md bg-adm-chip px-2 py-1 text-xs text-adm-muted">No delivery API</span></div>
        <AdminScrollRegion label="Demo notification history">
          <table className="mt-4 w-full min-w-[560px] text-left text-xs"><thead><tr className="bg-adm-chip text-adm-muted"><th className="rounded-l-lg px-3 py-3">Sample date</th><th className="px-3 py-3">Announcement</th><th className="px-3 py-3">Sample audience</th><th className="rounded-r-lg px-3 py-3">Sample delivery</th></tr></thead>
            <tbody>{vm.notifications.map((notification) => <tr key={notification.id} className="border-b border-adm-line"><td className="px-3 py-3">{notification.sent}</td><td className="px-3 py-3">{notification.title}</td><td className="px-3 py-3 text-adm-muted">{notification.audience}</td><td className="px-3 py-3 text-adm-muted">{notification.delivered}</td></tr>)}</tbody>
          </table>
        </AdminScrollRegion>
      </section>}

      {notificationsOnly && vm.showPreview && <AdminDialog labelledBy="announcement-preview-title" onDismiss={() => vm.setShowPreview(false)}><div className="w-full max-w-md rounded-xl border border-adm-line bg-adm-card p-5"><h2 id="announcement-preview-title" className="text-lg font-semibold">Local announcement preview</h2><p className="mt-3 rounded-lg bg-adm-chip p-3 text-sm">{vm.form.message}</p><p className="mt-3 text-xs text-adm-muted">No notification will be sent. A shared delivery API is required.</p><button type="button" onClick={() => vm.setShowPreview(false)} className="mt-4 w-full rounded-lg border border-adm-line px-3 py-2">Close preview</button></div></AdminDialog>}

      {!notificationsOnly && vm.showPromotionForm && (
        <AdminDialog labelledBy="promotion-editor-title" onDismiss={vm.closePromotionForm}>
          <form onSubmit={handleSavePromotion} className="w-full max-w-3xl space-y-4 rounded-xl border border-adm-line bg-adm-card p-4 text-white sm:p-6">
            <div className="flex items-start justify-between gap-3"><div><h2 id="promotion-editor-title" className="text-lg font-semibold">{vm.editingPromotion ? 'Edit Café promotion' : 'Create Café promotion'}</h2><p className="mt-1 text-xs text-adm-muted">The backend applies discounts to eligible items and calculates order totals.</p></div><button type="button" aria-label="Close promotion editor" onClick={vm.closePromotionForm} className="size-11 shrink-0 rounded-lg text-xl text-adm-muted hover:text-white">×</button></div>

            {vm.saveError && <p className="rounded-lg border border-red-900 bg-red-950/30 p-3 text-sm text-red-200" role="alert">{vm.saveError}</p>}
            {vm.catalogError && <div className="rounded-lg border border-adm-line p-3 text-xs text-adm-orange" role="alert"><p>{vm.catalogError}</p><button type="button" onClick={() => void vm.reloadCatalog()} className="mt-2 underline">Retry product/category loading</button></div>}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-adm-muted sm:col-span-2">Promotion name<input className={`${inputClass} mt-1`} value={vm.promotionForm.name} maxLength={160} onChange={(event) => updatePromotionField('name', event.target.value)} /> <FieldError>{vm.formErrors.name}</FieldError></label>
              <label className="text-xs text-adm-muted sm:col-span-2">Description<textarea rows="3" className={`${inputClass} mt-1 resize-y`} value={vm.promotionForm.description} maxLength={2000} onChange={(event) => updatePromotionField('description', event.target.value)} /></label>
              <label className="text-xs text-adm-muted">Promo code (optional)<input className={`${inputClass} mt-1`} value={vm.promotionForm.promoCode} maxLength={80} onChange={(event) => updatePromotionField('promoCode', event.target.value)} /><FieldError>{vm.formErrors.promoCode}</FieldError></label>
              <label className="text-xs text-adm-muted">Discount type<select className={`${inputClass} mt-1`} value={vm.promotionForm.discountType} onChange={(event) => updatePromotionField('discountType', event.target.value)}><option value="percentage">Percentage</option><option value="fixed_amount">Fixed amount (LKR)</option></select></label>
              <label className="text-xs text-adm-muted">Discount value<input className={`${inputClass} mt-1`} type="number" min="0.01" max={vm.promotionForm.discountType === 'percentage' ? '100' : undefined} step="0.01" value={vm.promotionForm.discountValue} onChange={(event) => updatePromotionField('discountValue', event.target.value)} /><FieldError>{vm.formErrors.discountValue}</FieldError></label>
              <label className="text-xs text-adm-muted">Timezone<input className={`${inputClass} mt-1`} value={vm.promotionForm.timezoneName} onChange={(event) => updatePromotionField('timezoneName', event.target.value)} placeholder="Asia/Colombo" /><FieldError>{vm.formErrors.timezoneName}</FieldError></label>
              <label className="text-xs text-adm-muted">Starts at<input className={`${inputClass} mt-1`} type="datetime-local" value={vm.promotionForm.startsAt} onChange={(event) => updatePromotionField('startsAt', event.target.value)} /><FieldError>{vm.formErrors.startsAt}</FieldError></label>
              <label className="text-xs text-adm-muted">Ends at<input className={`${inputClass} mt-1`} type="datetime-local" value={vm.promotionForm.endsAt} onChange={(event) => updatePromotionField('endsAt', event.target.value)} /><FieldError>{vm.formErrors.endsAt}</FieldError></label>
              <label className="text-xs text-adm-muted">Global redemption limit (optional)<input className={`${inputClass} mt-1`} type="number" min="1" step="1" value={vm.promotionForm.maxRedemptions} onChange={(event) => updatePromotionField('maxRedemptions', event.target.value)} /><FieldError>{vm.formErrors.maxRedemptions}</FieldError></label>
              <label className="text-xs text-adm-muted">Per-customer limit (optional)<input className={`${inputClass} mt-1`} type="number" min="1" step="1" value={vm.promotionForm.perCustomerLimit} onChange={(event) => updatePromotionField('perCustomerLimit', event.target.value)} /><FieldError>{vm.formErrors.perCustomerLimit}</FieldError></label>
            </div>

            <fieldset className="rounded-lg border border-adm-line p-3"><legend className="px-1 text-xs font-semibold">Item eligibility</legend><div className="flex flex-wrap gap-4 text-sm"><label className="flex items-center gap-2"><input type="radio" name="eligibilityScope" value="all_items" checked={vm.promotionForm.eligibilityScope === 'all_items'} onChange={() => updatePromotionField('eligibilityScope', 'all_items')} />All items</label><label className="flex items-center gap-2"><input type="radio" name="eligibilityScope" value="selected_targets" checked={vm.promotionForm.eligibilityScope === 'selected_targets'} onChange={() => updatePromotionField('eligibilityScope', 'selected_targets')} />Selected products/categories</label></div><p className="mt-2 text-xs text-adm-muted">A line qualifies when its selected product OR selected category matches. The backend discounts eligible lines only.</p>
              {vm.promotionForm.eligibilityScope === 'selected_targets' && <div className="mt-3 grid gap-3 md:grid-cols-2"><fieldset><legend className="mb-1 text-xs text-adm-muted">Products</legend><div className="max-h-36 space-y-1 overflow-auto rounded-lg bg-adm-chip p-2">{vm.catalog.items.map((item) => <label key={item.id} className="flex items-start gap-2 py-1 text-xs"><input type="checkbox" checked={vm.promotionForm.productIds.includes(item.id)} onChange={() => toggleSelection('productIds', item.id)} /><span>{item.name} {item.isAvailable ? '' : '(unavailable)'}</span></label>)}{vm.catalog.items.length === 0 && <p className="text-xs text-adm-muted">No Café products loaded.</p>}</div></fieldset><fieldset><legend className="mb-1 text-xs text-adm-muted">Categories</legend><div className="max-h-36 space-y-1 overflow-auto rounded-lg bg-adm-chip p-2">{vm.catalog.categories.map((category) => <label key={category.id} className="flex items-start gap-2 py-1 text-xs"><input type="checkbox" checked={vm.promotionForm.categoryIds.includes(category.id)} onChange={() => toggleSelection('categoryIds', category.id)} /><span>{category.name} {category.isActive ? '' : '(inactive)'}</span></label>)}{vm.catalog.categories.length === 0 && <p className="text-xs text-adm-muted">No Café categories loaded.</p>}</div></fieldset></div>}
              <FieldError>{vm.formErrors.targets}</FieldError>
            </fieldset>

            <fieldset className="rounded-lg border border-adm-line p-3"><legend className="px-1 text-xs font-semibold">Customer audience</legend><div className="flex flex-wrap gap-4 text-sm"><label className="flex items-center gap-2"><input type="radio" name="audienceType" value="all_customers" checked={vm.promotionForm.audienceType === 'all_customers'} onChange={() => updatePromotionField('audienceType', 'all_customers')} />All customers</label><label className="flex items-center gap-2"><input type="radio" name="audienceType" value="selected_customers" checked={vm.promotionForm.audienceType === 'selected_customers'} onChange={() => updatePromotionField('audienceType', 'selected_customers')} />Selected customers</label></div>
              {vm.promotionForm.audienceType === 'selected_customers' && <label className="mt-3 block text-xs text-adm-muted">Customer profile UUIDs (one per line or comma separated)<textarea rows="3" className={`${inputClass} mt-1`} value={vm.promotionForm.customerIdsText} onChange={(event) => updatePromotionField('customerIdsText', event.target.value)} placeholder="Paste customer profile UUIDs" /><span className="mt-1 block">There is no customer search API in the current Admin contract; use verified customer profile IDs.</span><FieldError>{vm.formErrors.customerIdsText}</FieldError></label>}
            </fieldset>

            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={vm.promotionForm.isActive} onChange={(event) => updatePromotionField('isActive', event.target.checked)} />Create/update as active</label>
            <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={vm.closePromotionForm} className="rounded-lg border border-adm-line px-4 py-2 text-sm">Cancel</button><button type="submit" disabled={vm.isSaving} className="rounded-lg bg-adm-lime px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">{vm.isSaving ? 'Saving…' : vm.editingPromotion ? 'Save changes' : 'Create promotion'}</button></div>
          </form>
        </AdminDialog>
      )}
    </div>
  );
}
