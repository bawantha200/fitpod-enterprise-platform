import { useMemo, useState } from 'react';
import {
  auditLogs,
  auditCategories,
} from '../models/auditLogsModel';

const ITEMS_PER_PAGE = 8;

export default function useAuditLogs() {
  const [search, setSearch] = useState('');
  const [actor, setActor] = useState('All users & system');
  const [category, setCategory] = useState('All events');
  const [selectedDate, setSelectedDate] = useState('2026-11-01');
  const [page, setPage] = useState(1);
  const [selectedEvent, setSelectedEvent] = useState(auditLogs[0]);

  const filteredLogs = useMemo(() => {
    return auditLogs.filter((log) => {
      const searchMatch =
        log.action.toLowerCase().includes(search.toLowerCase()) ||
        log.reference.toLowerCase().includes(search.toLowerCase()) ||
        log.actor.toLowerCase().includes(search.toLowerCase()) ||
        log.id.toLowerCase().includes(search.toLowerCase());

      const actorMatch =
        actor === 'All users & system' || log.actor === actor;

      const categoryMatch =
        category === 'All events' || log.category === category;

      const dateMatch =
        !selectedDate || log.date === selectedDate;

      return searchMatch && actorMatch && categoryMatch && dateMatch;
    });
  }, [search, actor, category, selectedDate]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredLogs.length / ITEMS_PER_PAGE)
  );

  const currentPage = Math.min(page, totalPages);

  const paginatedLogs = filteredLogs.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  );

  const updateSearch = (value) => {
    setSearch(value);
    setPage(1);
  };

  const updateActor = (value) => {
    setActor(value);
    setPage(1);
  };

  const updateCategory = (value) => {
    setCategory(value);
    setPage(1);
  };

  const updateDate = (value) => {
    setSelectedDate(value);
    setPage(1);
  };

  const changePage = (value) => {
    setPage(Math.max(1, Math.min(value, totalPages)));
  };

  const exportLogs = () => {
    const headers = [
      'Event ID',
      'Date',
      'Time',
      'Actor',
      'Role',
      'Action',
      'Category',
      'Reference',
      'Details',
      'Result',
    ];

    const rows = filteredLogs.map((log) => [
      log.id,
      log.date,
      log.time,
      log.actor,
      log.role,
      log.action,
      log.category,
      log.reference,
      log.details,
      log.result,
    ]);

    const csvContent = [
      headers,
      ...rows,
    ]
      .map((row) =>
        row.map((value) =>
          `"${String(value ?? '').replace(/"/g, '""')}"`
        ).join(',')
      )
      .join('\n');

    const blob = new Blob(
      ['\uFEFF' + csvContent],
      { type: 'text/csv;charset=utf-8;' }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = 'fitpod-audit-logs.csv';
    link.click();

    URL.revokeObjectURL(url);
  };

  return {
    search,
    actor,
    category,
    selectedDate,
    selectedEvent,
    filteredLogs,
    paginatedLogs,
    currentPage,
    totalPages,
    auditCategories,
    setSelectedEvent,
    updateSearch,
    updateActor,
    updateCategory,
    updateDate,
    changePage,
    exportLogs,
  };
}