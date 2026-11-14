'use strict';

// Entry point: "npm start" runs this file. "npm run dry-run" checks the setup without connecting.
require('dotenv').config({ quiet: true });
require('./src/bot').start();
