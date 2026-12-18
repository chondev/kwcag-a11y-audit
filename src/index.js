'use strict';

const { loadConfig } = require('./config/load-config');
const { createDefaultConfig, STANDARDS, PROFILES } = require('./config/defaults');
const sitemap = require('./config/sitemap');
const { runSuite, auditPage } = require('./core/page-runner');
const { discoverUrls } = require('./core/discover');
const { createUiServer, startUiServer } = require('./ui/server');
const schema = require('./core/schema');
const baseline = require('./core/baseline');
const auditors = require('./auditors');
const reporters = require('./reporters');
const auth = require('./auth');

module.exports = {
  runSuite,
  auditPage,
  discoverUrls,
  createUiServer,
  startUiServer,
  loadConfig,
  createDefaultConfig,
  STANDARDS,
  PROFILES,
  sitemap,
  baseline,
  auditors,
  schema,
  reporters,
  auth,
};
