// Plain JavaScript so Jest can read it without ts-node (jest.config.ts needed
// ts-node, which is not installed, so the test runner could not start).
/** @type {import('ts-jest').JestConfigWithTsJest} */
export default {
  preset: 'ts-jest/presets/default-esm',
  testEnvironment: 'node',
  moduleNameMapper: {
    '^(\.{1,2}/.*)\.js$': '$1', // Maps ESM .js imports to TS source files
  },
  transform: {
    '^.+\.tsx?$': ['ts-jest', { useESM: true }],
  },
  extensionsToTreatAsEsm: ['.ts'],
};
