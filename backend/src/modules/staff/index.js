module.exports = {
  get createStaffAuthorizationConfig() { return require('./config/staffAuthorizationConfig').createStaffAuthorizationConfig; },
  get createAdminPersistentSessions() { return require('./config/adminPersistentSessions').createAdminPersistentSessions; },
  get adminSessionCors() { return require('./config/adminPersistentSessions').adminSessionCors; },
  get createStaffAuthRouter() { return require('./routes/staffAuthRoutes').createStaffAuthRouter; },
  get requireAdminAuth() { return require('./middleware/requireAdminAuth'); },
  get createOperationalStaffRouter() { return require('./routes/operationalStaffRoutes').createOperationalStaffRouter; },
  get createStaffManagementRoutes() { return require('./routes/staffManagementRoutes').createStaffManagementRoutes; },
  get provisionStaff() { return require('./services/staffProvisioning').provisionStaff; },
  get validateStaffProvisioning() { return require('./services/staffProvisioning').validateStaffProvisioning; },
  get StaffProvisioningError() { return require('./services/staffProvisioning').StaffProvisioningError; },
};
