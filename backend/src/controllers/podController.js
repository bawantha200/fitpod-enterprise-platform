const podService = require('../services/podService');
const { successResponse } = require('../utils/apiResponse');

const getAllPods = async (req, res, next) => {
  try {
    const pods = await podService.getAllPods();

    return successResponse(
      res,
      'Pods retrieved successfully.',
      pods
    );
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAllPods,
};
