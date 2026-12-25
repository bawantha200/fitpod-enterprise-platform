module.exports = {
  get createAdminWebsiteContentRouter() { return require('./routes/adminWebsiteContentRoutes').createAdminWebsiteContentRouter; },
  get publicWebsiteContentRouter() { return require('./routes/publicWebsiteContentRoutes').router; },
  get bannerRouter() { return require('./routes/bannerRoutes'); },
};
