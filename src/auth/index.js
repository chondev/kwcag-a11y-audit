'use strict';

const fs = require('node:fs');

function validateAuthConfig(auth = {}) {
  const type = auth.type || 'none';
  if (!['none', 'storageState', 'custom'].includes(type)) {
    throw new Error(`Unsupported auth type: "${type}".`);
  }
  if (type === 'storageState') {
    if (!auth.storageStatePath) {
      throw new Error('auth.storageStatePath is required when auth.type is "storageState".');
    }
    if (!fs.existsSync(auth.storageStatePath)) {
      throw new Error(`Storage state file not found: ${auth.storageStatePath}`);
    }
  }
  if (type === 'custom' && typeof auth.login !== 'function') {
    throw new Error('auth.login(page, context) function is required when auth.type is "custom".');
  }
  if (auth.isLoggedOut != null && typeof auth.isLoggedOut !== 'function') {
    throw new Error('auth.isLoggedOut must be a function when provided.');
  }
}

function getContextAuthOptions(auth = {}) {
  if (auth.type === 'storageState' && !auth.skipLogin) {
    validateAuthConfig(auth);
    return { storageState: auth.storageStatePath };
  }
  return {};
}

async function authenticate({ auth = {}, page, context }) {
  if (!auth || auth.type === 'none' || auth.skipLogin) {
    return { attempted: false, succeeded: null, error: null };
  }

  validateAuthConfig(auth);

  if (auth.type === 'storageState') {
    return { attempted: true, succeeded: true, error: null };
  }

  try {
    const result = await auth.login(page, context);
    const succeeded = result === undefined ? true : Boolean(result);
    return { attempted: true, succeeded, error: succeeded ? null : 'Custom login returned falsy result.' };
  } catch (error) {
    return {
      attempted: true,
      succeeded: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function detectLoggedOut({ auth = {}, url, html = '', requestedUrl = null }) {
  if (!auth || typeof auth.isLoggedOut !== 'function') {
    return false;
  }
  return Boolean(await auth.isLoggedOut(url, html, requestedUrl));
}

module.exports = {
  validateAuthConfig,
  getContextAuthOptions,
  authenticate,
  detectLoggedOut,
};
