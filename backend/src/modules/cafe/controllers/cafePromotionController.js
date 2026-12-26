const service = require('../services/cafePromotionService');

const send = (handler, statusCode = 200) => async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  try {
    const data = await handler(req);
    return res.status(statusCode).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  list: send(() => service.listPromotions()),
  get: send(async (req) => {
    const promotion = await service.getPromotion(req.params.promotionId);
    if (!promotion) throw Object.assign(new Error('Promotion not found.'), { statusCode: 404 });
    return promotion;
  }),
  create: send((req) => service.createPromotion(req.body), 201),
  update: send((req) => service.updatePromotion(req.params.promotionId, req.body)),
  setActive: send((req) => service.setPromotionActive(req.params.promotionId, req.body.isActive)),
};
