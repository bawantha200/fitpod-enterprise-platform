const express = require('express');
const controller = require('../controllers/adminPodController');
const validateRequest = require('../../../shared/http/validateRequest');
const {
  validatePodId,
  rejectUnsupportedFields,
  validateCreatePod,
  validateUpdatePod,
} = require('../validators/adminPodValidators');

const router = express.Router();
router.get('/', controller.list);
router.get('/:id', validatePodId, validateRequest, controller.get);
router.post('/', rejectUnsupportedFields, validateCreatePod, validateRequest, controller.create);
router.patch('/:id', validatePodId, rejectUnsupportedFields, validateUpdatePod, validateRequest, controller.update);

// Intentionally not mounted in app.js until verified Admin authorization exists.
module.exports = router;
