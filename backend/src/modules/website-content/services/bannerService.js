const bannerRepository = require("../repositories/bannerRepository");

const getActiveBanner = async () => {
  return await bannerRepository.getActiveBanner();
};

module.exports = {
  getActiveBanner,
};