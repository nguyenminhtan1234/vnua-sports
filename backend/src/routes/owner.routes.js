const router = require('express').Router();
const ownerController = require('../controllers/owner.controller');
const { authenticate, authorize } = require('../middlewares/auth.middleware');

router.use(authenticate, authorize('OWNER'));
router.put('/pricing-rules', ownerController.upsertPricingRule);
router.put('/services', ownerController.upsertService);
router.get('/reports/revenue', ownerController.getRevenueReport);
router.get('/reports/occupancy', ownerController.getOccupancyReport);

module.exports = router;
