
import React from 'react';
import usePromotionManagement from '../../viewmodels/usePromotionManagement';
import AdminDialog from '../../../../../shared/components/Dialog';
import AdminScrollRegion from '../../../../components/AdminScrollRegion';

function StatusBadge({ status }) {
  const styles = {
    Active: 'bg-[#20301A] text-adm-green',
    Pending: 'bg-[#352A1C] text-adm-orange',
    Expired: 'bg-adm-chip text-adm-muted',
  };

  return (
    <span
      className={`inline-flex rounded-md px-2.5 py-1 text-xs font-semibold ${
        styles[status] || styles.Expired
      }`}
    >
      ● {status}
    </span>
  );
}

export default function PromotionManagementPage({ notificationsOnly = false }) {
  const {
    promotions,
    campaigns,
    notifications,
    drafts,

    form,
    showPreview,
    showPromotionForm,
    editingPromotion,

    audienceOptions,
    channelOptions,
    deliveryOptions,

    updateForm,
    setShowPreview,
    setShowPromotionForm,

    openCreatePromotion,
    openEditPromotion,
    savePromotion,

    saveDraft,
    sendAnnouncement,
  } = usePromotionManagement();

  const [promotionForm, setPromotionForm] = React.useState({
    title: '',
    type: 'Homepage banner',
    validity: '',
  });

  const handlePromotionSubmit = (e) => {
    e.preventDefault();

    if (!promotionForm.title.trim() || !promotionForm.validity.trim()) {
      return;
    }

    savePromotion(promotionForm);

    setPromotionForm({
      title: '',
      type: 'Homepage banner',
      validity: '',
    });
  };

  const handleEditPromotion = (promotion) => {
    setPromotionForm({
      title: promotion.title,
      type: promotion.type,
      validity: promotion.validity,
    });

    openEditPromotion(promotion);
  };

  const handleCreatePromotion = () => {
    setPromotionForm({
      title: '',
      type: 'Homepage banner',
      validity: '',
    });

    openCreatePromotion();
  };

  const handleSaveDraft = () => {
    const saved = saveDraft();

    if (saved) {
      alert('Announcement saved as draft.');
    } else {
      alert('Please enter a title and message.');
    }
  };

  const handlePreview = () => {
    if (!form.title.trim() || !form.message.trim()) {
      alert('Please enter a title and message.');
      return;
    }

    setShowPreview(true);
  };

  const handleSend = () => {
    const sent = sendAnnouncement();

    if (sent) {
      alert('Demo announcement added to notification history.');
    }
  };

  return (
    <div className="min-h-full space-y-5 text-white">

      {/* Page Heading */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold leading-tight">
            {notificationsOnly ? 'Notifications' : 'Promotions'}
          </h1>

          <p className="mt-1 text-xs text-adm-muted">
            {notificationsOnly ? 'Compose announcements and review notification history.'
              : 'Manage homepage banners, Café offers and seasonal campaigns.'}
          </p>
        </div>

        {!notificationsOnly && <button
          onClick={handleCreatePromotion}
          className="w-full rounded-lg bg-adm-lime px-4 py-3 text-sm font-semibold text-black hover:brightness-110 sm:w-auto"
        >
          + Create promotion
        </button>}
      </div>

      {/* Main Layout */}
      <div className={`grid grid-cols-1 items-start gap-5 ${notificationsOnly ? '2xl:grid-cols-[minmax(0,1fr)_342px]' : ''}`}>

        {/* Left Column */}
        <div className="min-w-0 space-y-5">

          {!notificationsOnly && <>
          {/* Promotion Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">

            {promotions.map((promotion) => (
              <div
                key={promotion.id}
                className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4"
              >
                <img
                  src={promotion.image}
                  alt={promotion.title}
                  className="mb-3 h-32 w-full rounded-lg object-cover"
                />

                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">
                    {promotion.title}
                  </h3>

                  <StatusBadge status={promotion.status} />
                </div>

                <p className="mt-2 text-xs text-adm-muted">
                  {promotion.type} · {promotion.validity}
                </p>

                <button
                  onClick={() => handleEditPromotion(promotion)}
                  className="mt-4 rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs font-semibold hover:bg-adm-line"
                >
                  {promotion.action}
                </button>
              </div>
            ))}

          </div>

          {/* Offers and Campaigns */}
          <div className="rounded-xl border border-adm-line bg-adm-card p-4">

            <h2 className="mb-4 text-base font-semibold">
              Offers & seasonal campaigns
            </h2>

            <AdminScrollRegion label="Offers and campaigns table">
              <table className="w-full min-w-[650px] text-left text-xs">

                <thead>
                  <tr className="bg-adm-chip text-adm-muted">
                    <th className="rounded-l-lg px-3 py-3">Campaign</th>
                    <th className="px-3 py-3">Audience</th>
                    <th className="px-3 py-3">Validity</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="rounded-r-lg px-3 py-3">Action</th>
                  </tr>
                </thead>

                <tbody>
                  {campaigns.map((campaign) => (
                    <tr
                      key={campaign.id}
                      className="border-b border-adm-line"
                    >
                      <td className="px-3 py-4 font-semibold">
                        {campaign.name}
                      </td>

                      <td className="px-3 py-4 text-adm-muted">
                        {campaign.audience}
                      </td>

                      <td className="px-3 py-4 text-adm-muted">
                        {campaign.validity}
                      </td>

                      <td className="px-3 py-4">
                        <StatusBadge status={campaign.status} />
                      </td>

                      <td className="px-3 py-4">
                        <button
                          onClick={() =>
                            alert(`Campaign: ${campaign.name}`)
                          }
                          className="font-medium text-adm-lime hover:underline"
                        >
                          {campaign.status === 'Expired'
                            ? 'View ↗'
                            : 'Edit ↗'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>

              </table>
            </AdminScrollRegion>
          </div>

          </>}
          {notificationsOnly && <>
          {/* Notification History */}
          <div className="rounded-xl border border-adm-line bg-adm-card p-4">

            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">
                Notification history
              </h2>

              <span className="text-xs text-adm-muted">
                Latest delivery events
              </span>
            </div>

            <AdminScrollRegion label="Notification history table">
              <table className="w-full min-w-[600px] text-left text-xs">

                <thead>
                  <tr className="bg-adm-chip text-adm-muted">
                    <th className="rounded-l-lg px-3 py-3">Sent</th>
                    <th className="px-3 py-3">Announcement</th>
                    <th className="px-3 py-3">Audience</th>
                    <th className="rounded-r-lg px-3 py-3">Delivered</th>
                  </tr>
                </thead>

                <tbody>
                  {notifications.map((notification) => (
                    <tr
                      key={notification.id}
                      className="border-b border-adm-line"
                    >
                      <td className="px-3 py-4 font-semibold">
                        {notification.sent}
                      </td>

                      <td className="px-3 py-4 text-adm-muted">
                        {notification.title}
                      </td>

                      <td className="px-3 py-4 text-adm-muted">
                        {notification.audience}
                      </td>

                      <td className="px-3 py-4 text-adm-muted">
                        {notification.delivered}
                      </td>
                    </tr>
                  ))}

                  {notifications.length === 0 && (
                    <tr>
                      <td
                        colSpan="4"
                        className="py-6 text-center text-adm-muted"
                      >
                        No notification history available.
                      </td>
                    </tr>
                  )}
                </tbody>

              </table>
            </AdminScrollRegion>
          </div>

          {/* Saved Drafts */}
          {drafts.length > 0 && (
            <div className="rounded-xl border border-adm-line bg-adm-card p-4">
              <h2 className="mb-3 text-base font-semibold">
                Saved drafts
              </h2>

              {drafts.map((draft) => (
                <div
                  key={draft.id}
                  className="border-b border-adm-line py-3 last:border-0"
                >
                  <p className="text-sm font-semibold">
                    {draft.title}
                  </p>

                  <p className="mt-1 text-xs text-adm-muted">
                    Saved: {draft.savedAt}
                  </p>
                </div>
              ))}
            </div>
          )}

          </>}
        </div>

        {/* Right Column - Announcement Composer */}
        {notificationsOnly && <div className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4">

          <h2 className="mb-4 text-base font-semibold">
            Announcement composer
          </h2>

          <div className="space-y-4">

            {/* Title */}
            <div>
              <label className="mb-2 block text-xs text-adm-muted">
                Title
              </label>

              <input
                type="text"
                value={form.title}
                onChange={(e) => updateForm('title', e.target.value)}
                placeholder="Enter announcement title"
                className="w-full rounded-lg border border-adm-line bg-adm-chip px-3 py-3 text-sm outline-none focus:border-adm-lime"
              />
            </div>

            {/* Audience */}
            <div>
              <label className="mb-2 block text-xs text-adm-muted">
                Audience
              </label>

              <select
                value={form.audience}
                onChange={(e) => updateForm('audience', e.target.value)}
                className="w-full rounded-lg border border-adm-line bg-adm-chip px-3 py-3 text-sm outline-none"
              >
                {audienceOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            {/* Channel */}
            <div>
              <label className="mb-2 block text-xs text-adm-muted">
                Channel
              </label>

              <select
                value={form.channel}
                onChange={(e) => updateForm('channel', e.target.value)}
                className="w-full rounded-lg border border-adm-line bg-adm-chip px-3 py-3 text-sm outline-none"
              >
                {channelOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            {/* Message */}
            <div>
              <label className="mb-2 block text-xs text-adm-muted">
                Message
              </label>

              <textarea
                rows="5"
                value={form.message}
                onChange={(e) => updateForm('message', e.target.value)}
                placeholder="Write your announcement..."
                className="w-full resize-y rounded-lg border border-adm-line bg-adm-chip p-3 text-sm outline-none focus:border-adm-lime"
              />
            </div>

            {/* Delivery */}
            <div>
              <label className="mb-2 block text-xs text-adm-muted">
                Delivery
              </label>

              <select
                value={form.delivery}
                onChange={(e) => updateForm('delivery', e.target.value)}
                className="w-full rounded-lg border border-adm-line bg-adm-chip px-3 py-3 text-sm outline-none"
              >
                {deliveryOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            {/* Preview Information */}
            <div className="rounded-lg bg-adm-chip p-3">
              <p className="text-xs font-semibold text-adm-muted">
                Preview before sending
              </p>

              <p className="mt-1 text-xs leading-5 text-adm-muted">
                This message reaches customers who opted into cafe offers.
                Booking alerts remain separate.
              </p>
            </div>

            {/* Actions */}
            <button
              onClick={handlePreview}
              className="w-full rounded-lg bg-adm-lime px-4 py-3 text-sm font-semibold text-black hover:brightness-110"
            >
              Preview & send announcement
            </button>

            <button
              onClick={handleSaveDraft}
              className="w-full rounded-lg border border-adm-line bg-adm-chip px-4 py-3 text-sm font-semibold hover:bg-adm-line"
            >
              Save as draft
            </button>

          </div>
        </div>}
      </div>

      {/* Create / Edit Promotion Modal */}
      {!notificationsOnly && showPromotionForm && (
        <AdminDialog labelledBy="promotion-editor-title" onDismiss={() => setShowPromotionForm(false)}>

          <form
            onSubmit={handlePromotionSubmit}
            className="w-full max-w-md space-y-4 rounded-xl border border-adm-line bg-adm-card p-6"
          >
            <div className="flex items-center justify-between">
              <h2 id="promotion-editor-title" className="text-lg font-semibold">
                {editingPromotion ? 'Edit promotion' : 'Create promotion'}
              </h2>

              <button
                type="button"
                aria-label="Close promotion editor"
                onClick={() => setShowPromotionForm(false)}
                className="size-11 shrink-0 rounded-lg text-xl text-adm-muted hover:text-white focus-visible:outline-2 focus-visible:outline-adm-lime"
              >
                ×
              </button>
            </div>

            <div>
              <label className="mb-2 block text-xs text-adm-muted">
                Promotion title
              </label>

              <input
                required
                value={promotionForm.title}
                onChange={(e) =>
                  setPromotionForm({
                    ...promotionForm,
                    title: e.target.value,
                  })
                }
                className="w-full rounded-lg border border-adm-line bg-adm-chip px-3 py-3 text-sm outline-none"
                placeholder="Enter promotion title"
              />
            </div>

            <div>
              <label className="mb-2 block text-xs text-adm-muted">
                Promotion type
              </label>

              <select
                value={promotionForm.type}
                onChange={(e) =>
                  setPromotionForm({
                    ...promotionForm,
                    type: e.target.value,
                  })
                }
                className="w-full rounded-lg border border-adm-line bg-adm-chip px-3 py-3 text-sm outline-none"
              >
                <option>Homepage banner</option>
                <option>Cafe discount</option>
                <option>Seasonal campaign</option>
              </select>
            </div>

            <div>
              <label className="mb-2 block text-xs text-adm-muted">
                Validity
              </label>

              <input
                required
                value={promotionForm.validity}
                onChange={(e) =>
                  setPromotionForm({
                    ...promotionForm,
                    validity: e.target.value,
                  })
                }
                placeholder="e.g. 01–30 Dec 2026"
                className="w-full rounded-lg border border-adm-line bg-adm-chip px-3 py-3 text-sm outline-none"
              />
            </div>

            <button
              type="submit"
              className="w-full rounded-lg bg-adm-lime px-4 py-3 text-sm font-semibold text-black"
            >
              {editingPromotion ? 'Save changes' : 'Create promotion'}
            </button>
          </form>
        </AdminDialog>
      )}

      {/* Announcement Preview Modal */}
      {notificationsOnly && showPreview && (
        <AdminDialog labelledBy="announcement-preview-title" onDismiss={() => setShowPreview(false)}>

          <div className="w-full max-w-md rounded-xl border border-adm-line bg-adm-card p-6">

            <div className="mb-5 flex items-center justify-between">
              <h2 id="announcement-preview-title" className="text-lg font-semibold">
                Announcement preview
              </h2>

              <button
                type="button"
                aria-label="Close announcement preview"
                onClick={() => setShowPreview(false)}
                className="size-11 shrink-0 rounded-lg text-xl text-adm-muted hover:text-white focus-visible:outline-2 focus-visible:outline-adm-lime"
              >
                ×
              </button>
            </div>

            <div className="space-y-3 rounded-lg border border-adm-line bg-adm-chip p-4">
              <h3 className="font-semibold [overflow-wrap:anywhere]">{form.title}</h3>

              <p className="whitespace-pre-wrap text-sm leading-6 text-adm-muted [overflow-wrap:anywhere]">
                {form.message}
              </p>

              <div className="border-t border-adm-line pt-3 text-xs text-adm-muted">
                <p>Audience: {form.audience}</p>
                <p className="mt-1">Channel: {form.channel}</p>
                <p className="mt-1">Delivery: {form.delivery}</p>
              </div>
            </div>

            <button
              onClick={handleSend}
              className="mt-5 w-full rounded-lg bg-adm-lime px-4 py-3 text-sm font-semibold text-black"
            >
              Confirm & send
            </button>

            <button
              onClick={() => setShowPreview(false)}
              className="mt-2 w-full rounded-lg border border-adm-line bg-adm-chip px-4 py-3 text-sm font-semibold"
            >
              Back to edit
            </button>

          </div>
        </AdminDialog>
      )}

    </div>
  );
}
