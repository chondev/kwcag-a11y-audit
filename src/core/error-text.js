'use strict';

const { stripVTControlCharacters } = require('node:util');

/** Playwright colors its error messages for terminals; reports need plain text. */
function errorText(error) {
  return stripVTControlCharacters(error instanceof Error ? error.message : String(error));
}

module.exports = { errorText };
