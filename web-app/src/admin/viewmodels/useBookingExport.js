import { useMemo, useRef, useState } from 'react';
import {
  defaultExportSelection, downloadMockBookingReport, prepareBookingExport,
} from '../models/bookingExport.js';

function useBookingExport(bookings, downloadReport = downloadMockBookingReport) {
  const [selection, setSelection] = useState(defaultExportSelection);
  const [openedAt, setOpenedAt] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const exportInProgress = useRef(false);
  const report = useMemo(() => openedAt === null ? null : prepareBookingExport(bookings, selection, openedAt),
    [bookings, selection, openedAt]);

  function open() {
    if (report) return;
    exportInProgress.current = false;
    setSelection(defaultExportSelection);
    setDownloadError('');
    setOpenedAt(Date.now());
  }

  function dismiss() {
    if (!exportInProgress.current) setOpenedAt(null);
  }

  function update(name, value) {
    setSelection((previous) => ({ ...previous, [name]: value }));
    setDownloadError('');
  }

  async function confirm() {
    if (!report?.records.length || report.error || exportInProgress.current) return;
    exportInProgress.current = true;
    setExporting(true);
    setDownloadError('');
    try {
      await downloadReport(report);
      setOpenedAt(null);
    } catch {
      exportInProgress.current = false;
      setDownloadError('The download could not start. Please try again.');
    } finally {
      setExporting(false);
    }
  }

  return { report, selection, exporting, downloadError, open, dismiss, update, confirm };
}

export default useBookingExport;
