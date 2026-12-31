const { successResponse } = require('../../../shared/http/apiResponse');
const { createAdminPodService } = require('../services/adminPodService');

const createAdminPodController = (service = createAdminPodService()) => ({
  list: async (req, res, next) => {
    try { return successResponse(res, 'Pods retrieved successfully.', await service.listPods()); }
    catch (error) { return next(error); }
  },
  get: async (req, res, next) => {
    try { return successResponse(res, 'Pod retrieved successfully.', await service.getPod(req.params.id)); }
    catch (error) { return next(error); }
  },
  create: async (req, res, next) => {
    try { return successResponse(res, 'Pod created successfully.', await service.createPod(req.body), 201); }
    catch (error) { return next(error); }
  },
  update: async (req, res, next) => {
    try { return successResponse(res, 'Pod updated successfully.', await service.updatePod(req.params.id, req.body)); }
    catch (error) { return next(error); }
  },
  maintenance: async (req, res, next) => {
    try {
      const pod = await service.setMaintenance(req.params.id, req.body.maintenance);
      const data = req.user?.role === 'SYSTEM_ADMIN' ? { id: pod.id, status: pod.status } : pod;
      return successResponse(res, req.body.maintenance ? 'Pod placed in maintenance.' : 'Pod reopened.', data);
    }
    catch (error) { return next(error); }
  },
});

module.exports = { ...createAdminPodController(), createAdminPodController };
