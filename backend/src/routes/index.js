const router = require('express').Router();

router.get('/health', (req, res) => {
  res.json({ success: true, service: 'vnua-sports-backend', timestamp: new Date().toISOString() });
});

router.use('/auth', require('./auth.routes'));
router.use('/fields', require('./field.routes'));
router.use('/services', require('./service.routes'));
router.use('/bookings', require('./booking.routes'));
router.use('/staff', require('./staff.routes'));
router.use('/owner', require('./owner.routes'));

module.exports = router;
