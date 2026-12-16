const { prisma } = require('../config/prisma');
const { sendSuccess } = require('../utils/apiResponse');

async function getServices(req, res, next) {
  try {
    const services = await prisma.service.findMany({
      where: { isActive: true },
      orderBy: { id: 'asc' },
    });
    return sendSuccess(res, services);
  } catch (err) {
    return next(err);
  }
}

module.exports = { getServices };
