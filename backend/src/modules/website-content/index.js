module.exports = {
  get publicWebsiteContentRouter() { return require('./routes/publicWebsiteContentRoutes').router; },
  get bannerRouter() { return require('./routes/bannerRoutes'); },
};
