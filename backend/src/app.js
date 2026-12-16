const express = require('express');
const cors = require('cors');
const apiRoutes = require('./routes');
const { errorMiddleware } = require('./middlewares/error.middleware');
const { sendError } = require('./utils/apiResponse');

const app = express();

app.use(cors());
app.use(express.json());

app.use('/api', apiRoutes);

app.use((req, res) => {
  return sendError(res, `Không tìm thấy đường dẫn ${req.originalUrl}`, 404);
});

app.use(errorMiddleware);

module.exports = app;
