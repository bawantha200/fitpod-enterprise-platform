import { useEffect, useRef, useState } from 'react';
import { bookingDateTypes, defaultExportSelection } from '../models/bookingExport.js';
import { bookingDateRange } from '../models/bookingQueries.js';
import useBookingResource from './useBookingResource.js';

function saveReport({ blob, filename }) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  try {
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
}

export default function useBookingExport(api) {
  const [selection, setSelection] = useState(defaultExportSelection);
  const [openedAt, setOpenedAt] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const controllerRef = useRef(null);
  useEffect(() => () => controllerRef.current?.abort(), []);

  const range = openedAt === null ? {} : bookingDateRange(selection, openedAt);
  const days = (Date.parse(range.end) - Date.parse(range.start)) / 86_400_000 + 1;
  const error = range.error ?? (days > 366 ? 'Select at most 366 calendar days.' : null);
  const params = !error && range.start ? { dateType: selection.dateType, from: range.start, to: range.end } : null;
  const preview = useBookingResource(api.preview, params);
  const report = openedAt === null ? null : {
    ...range, error, dateType: bookingDateTypes.find(([value]) => value === selection.dateType)?.[1],
    preview,
  };

  function open() {
    if (report) return;
    setSelection(defaultExportSelection);
    setDownloadError('');
    setOpenedAt(Date.now());
  }

  function dismiss() {
    if (!controllerRef.current) setOpenedAt(null);
  }

  function update(name, value) {
    setSelection(previous => ({ ...previous, [name]: value }));
    setDownloadError('');
  }

  async function confirm() {
    if (!params || !preview.data?.exportable || !preview.data.matchingCount || controllerRef.current) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setExporting(true);
    setDownloadError('');
    try {
      const download = await api.download(params, controller.signal);
      if (controller.signal.aborted) return;
      saveReport(download);
      setOpenedAt(null);
    } catch (failure) {
      if (controller.signal.aborted) return;
      setDownloadError(failure.status === 422 ? 'This export is no longer available. Check the refreshed preview.'
        : 'The download could not start. Please try again.');
      if (failure.status === 422) preview.retry();
    } finally {
      controllerRef.current = null;
      if (!controller.signal.aborted) setExporting(false);
    }
  }

  return { report, selection, exporting, downloadError, open, dismiss, update, confirm };
}
