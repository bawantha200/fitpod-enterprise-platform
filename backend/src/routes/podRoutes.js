const express = require('express');
const podController = require('../controllers/podController');

const router = express.Router();

// Get all active pods
router.get('/', podController.getAllPods);

module.exports = router;
