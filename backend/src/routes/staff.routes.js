const router = require('express').Router();
const staffController = require('../controllers/staff.controller');
const { authenticate, authorize } = require('../middlewares/auth.middleware');

router.use(authenticate, authorize('STAFF', 'OWNER'));
router.post('/bookings/:id/check-in', staffController.checkInBooking);
router.post('/bookings/:id/confirm-cash', staffController.confirmCashPayment);
router.post('/maintenances', staffController.createMaintenance);
router.patch('/maintenances/:id/release', staffController.removeMaintenance);

module.exports = router;
