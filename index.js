const express = require('express');
const path = require('path');
const http = require('http');
const errorLogger = require("./utils/errorLogs.js")
const { getProducer } = require("./config/kafka");
require("./controllers/automation.js");
require("dotenv").config();

const { createJobRolesTable } = require('./models/jobRolesModel.js');
const { createservicesTable } = require('./models/servicesModel.js');
const { createDesignationsTable } = require('./models/designations.js');
const   superAdminRoutes = require('./routes/superAdminRoutes.js');
const   clubRoutes = require('./routes/clubRoutes.js')
const shareRoutes = require('./routes/shareRoutes.js');
const app = express();
const server = http.createServer(app);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static('uploads'));

// Routes

app.get('/', (req, res) => {
  res.send('Hello from ram World yrh');
});
app.use( '/api/superadmin',superAdminRoutes);
app.use( '/api/clubs',clubRoutes);
app.use('/',shareRoutes);

(async () => {
  try {
    await createJobRolesTable();
    await createservicesTable();
    await createDesignationsTable();
  } catch (err) {
    console.error("❌ Error during table creation:", err);
  }

  const PORT = process.env.PORT || 3000;
  server.listen(PORT, () => {
    console.log(`✅ Server running at http://localhost:${PORT}`);
  });
})();
(async () => {
  await getProducer();
})();
app.use(errorLogger);
