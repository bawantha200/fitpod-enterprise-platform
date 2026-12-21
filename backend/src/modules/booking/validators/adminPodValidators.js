const { body, param } = require('express-validator');

const editableFields = [
  'name', 'location', 'description', 'capacity', 'equipment', 'image_url', 'hourly_rate',
];

const rejectUnsupportedFields = (req, res, next) => {
  const unsupported = Object.keys(req.body || {}).filter((key) => !editableFields.includes(key));
  if (unsupported.length) {
    return res.status(400).json({
      success: false,
      message: 'Unsupported pod fields.',
      errors: unsupported.map((field) => ({ field, message: 'This field cannot be changed.' })),
    });
  }
  next();
};

const validatePodId = [param('id').isUUID().withMessage('id must be a valid UUID.')];
const validatePodFields = ({ requireName }) => {
  const name = body('name');
  const checks = [
    requireName
      ? name.isString().withMessage('Name must be a string.').bail().trim().notEmpty().withMessage('Name is required.').bail().isLength({ max: 100 }).withMessage('Name must be 100 characters or fewer.')
      : name.optional().isString().withMessage('Name must be a string.').bail().trim().notEmpty().withMessage('Name cannot be empty.').bail().isLength({ max: 100 }).withMessage('Name must be 100 characters or fewer.'),
    body('location').optional({ values: 'null' }).isString().withMessage('Location must be a string or null.'),
    body('description').optional({ values: 'null' }).isString().withMessage('Description must be a string or null.'),
    body('capacity').optional().isInt({ min: 1 }).withMessage('Capacity must be a positive integer.'),
    body('equipment').optional().isArray().withMessage('Equipment must be an array of strings.'),
    body('equipment.*').optional().isString().withMessage('Equipment items must be strings.'),
    body('image_url').optional({ values: 'null' }).isURL({ protocols: ['http', 'https'], require_protocol: true }).withMessage('Image URL must be an absolute HTTP or HTTPS URL.'),
    body('hourly_rate').optional({ values: 'null' }).matches(/^\d{1,8}(?:\.\d{1,2})?$/).withMessage('Hourly rate must be non-negative and fit numeric(10,2).'),
  ];
  return checks;
};

const validateCreatePod = validatePodFields({ requireName: true });
const validateUpdatePod = [
  body().custom((value) => Object.keys(value || {}).length > 0)
    .withMessage('At least one editable pod field is required.'),
  ...validatePodFields({ requireName: false }),
];

module.exports = { editableFields, rejectUnsupportedFields, validatePodId, validateCreatePod, validateUpdatePod };
