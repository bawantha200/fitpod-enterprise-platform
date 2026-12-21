const service = require('../services/cafeReportService');

module.exports = {
  getAdminReport: async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      const report = await service.getReport({
        from: req.query.from,
        to: req.query.to,
        periodType: req.query.periodType,
        periodLabel: req.query.periodLabel,
        granularity: req.query.granularity,
        timeZone: req.query.timeZone,
        categoryId: req.query.categoryId || null,
        orderType: req.query.orderType || null,
      });
      return res.status(200).json({ success: true, data: report });
    } catch (error) {
      return next(error);
    }
  },
};
