
import { useMemo, useState } from 'react';
import {
  mockCustomers,
  roleOptions,
} from '../models/userManagementModel';

export default function useUserManagement() {
  const [customers, setCustomers] = useState(mockCustomers);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [roleFilter, setRoleFilter] = useState('All');

  const [selectedId, setSelectedId] = useState('CU-0248');
  const [currentPage, setCurrentPage] = useState(1);

  const [showInviteModal, setShowInviteModal] = useState(false);

  const itemsPerPage = 5;

  // Search and filter customers
  const filteredCustomers = useMemo(() => {
    return customers.filter((customer) => {
      const searchText = search.toLowerCase();

      const matchesSearch =
        customer.name.toLowerCase().includes(searchText) ||
        customer.email.toLowerCase().includes(searchText) ||
        customer.phone.includes(search);

      const matchesStatus =
        statusFilter === 'All' ||
        customer.status === statusFilter;

      const matchesRole =
        roleFilter === 'All' ||
        customer.role === roleFilter;

      return matchesSearch && matchesStatus && matchesRole;
    });
  }, [customers, search, statusFilter, roleFilter]);

  // Pagination
  const totalPages = Math.max(
    1,
    Math.ceil(filteredCustomers.length / itemsPerPage)
  );

  const startIndex = (currentPage - 1) * itemsPerPage;

  const paginatedCustomers = filteredCustomers.slice(
    startIndex,
    startIndex + itemsPerPage
  );

  // Selected customer
  const selectedCustomer =
    customers.find((customer) => customer.id === selectedId) || null;

  // Select customer
  const selectCustomer = (id) => {
    setSelectedId(id);
  };

  // Change account status
  const toggleCustomerStatus = (id) => {
    setCustomers((previousCustomers) =>
      previousCustomers.map((customer) =>
        customer.id === id
          ? {
              ...customer,
              status:
                customer.status === 'Active'
                  ? 'Deactivated'
                  : 'Active',
            }
          : customer
      )
    );
  };

  // Change customer role
  const updateCustomerRole = (id, newRole) => {
    setCustomers((previousCustomers) =>
      previousCustomers.map((customer) =>
        customer.id === id
          ? { ...customer, role: newRole }
          : customer
      )
    );
  };

  // Reset pagination when filters change
  const updateSearch = (value) => {
    setSearch(value);
    setCurrentPage(1);
  };

  const updateStatusFilter = (value) => {
    setStatusFilter(value);
    setCurrentPage(1);
  };

  const updateRoleFilter = (value) => {
    setRoleFilter(value);
    setCurrentPage(1);
  };

  return {
    customers,
    filteredCustomers,
    paginatedCustomers,
    selectedCustomer,

    search,
    statusFilter,
    roleFilter,
    currentPage,
    totalPages,
    startIndex,

    roleOptions,
    showInviteModal,

    updateSearch,
    updateStatusFilter,
    updateRoleFilter,

    selectCustomer,
    toggleCustomerStatus,
    updateCustomerRole,

    setCurrentPage,
    setShowInviteModal,
  };
}
