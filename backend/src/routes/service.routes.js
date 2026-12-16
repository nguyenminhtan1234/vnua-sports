const router = require('express').Router();
const serviceController = require('../controllers/service.controller');

router.get('/', serviceController.getServices);

module.exports = router;
