const service = require('../services/cafeStaffReportService');

module.exports = {
  getStaffReport: async (req, res, sendFailure) => {
    res.set('Cache-Control', 'no-store');
    try {
      const report = await service.getReport({
        from: req.query.from,
        to: req.query.to,
        timeZone: req.query.timeZone,
        orderType: req.query.orderType || null,
      });
      return res.status(200).json({ success: true, data: report });
    } catch (error) {
      return sendFailure(error);
    }
  },
};
