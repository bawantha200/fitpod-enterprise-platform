module.exports = {
  get createAuthRouter() { return require('./routes/authRoutes').createAuthRouter; },
  get createDirectSocialComposition() { return require('./services/directSocialComposition').createDirectSocialComposition; },
  get friendRouter() { return require('./routes/friendRoutes'); },
  get requireAuth() { return require('./middleware/requireAuth'); },
  get requireCustomerAuth() { return require('./middleware/requireCustomerAuth'); },
  get handleDirectSocialBodyError() { return require('./controllers/directSocialController').handleDirectSocialBodyError; },
};
