const bannerService = require("../services/bannerService");

const getActiveBanner = async (req, res, next) => {
  try {
    const banner = await bannerService.getActiveBanner();

    return res.status(200).json({
      success: true,
      message: "Banner fetched successfully",
      data: banner,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getActiveBanner,
};