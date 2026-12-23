import 'dotenv/config';
import { createApp, parseAllowedOrigins } from './app.js';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const app = createApp();

app.listen(PORT, HOST, () => {
  const displayHost = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log(`VNUA Sports running on http://${displayHost}:${PORT}`);
  console.log(`Healthcheck: http://${displayHost}:${PORT}/api/health`);
  console.log(`Allowed CORS origins: ${parseAllowedOrigins().join(', ')}`);
});
