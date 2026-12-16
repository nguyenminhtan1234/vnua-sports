const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function disconnectPrisma() {
  await prisma.$disconnect();
  await pool.end();
}

module.exports = { prisma, pool, disconnectPrisma };
