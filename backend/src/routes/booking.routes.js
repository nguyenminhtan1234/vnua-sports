const router = require('express').Router();
const bookingController = require('../controllers/booking.controller');
const { authenticate } = require('../middlewares/auth.middleware');

router.use(authenticate);
router.post('/', bookingController.createBooking);
router.get('/my', bookingController.getMyBookings);
router.post('/:id/simulate-qr', bookingController.simulateQrPayment);
router.post('/:id/cancel', bookingController.cancelBooking);

module.exports = router;
