// Dev-only config for the end-to-end test in tests/e2e.spec.js.
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
    testDir: 'tests',
    testMatch: '*.spec.js',
    timeout: 180000,
    retries: 1,
    workers: 1,
    reporter: 'list',
});
