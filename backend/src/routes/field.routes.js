const router = require('express').Router();
const fieldController = require('../controllers/field.controller');

router.get('/', fieldController.getFields);
router.get('/schedule', fieldController.getScheduleMatrix);
router.get('/:id', fieldController.getFieldById);

module.exports = router;
