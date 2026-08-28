const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// Watch all files within the monorepo
config.watchFolders = [workspaceRoot];

// Let Metro know where to resolve packages and in what order
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

config.resolver.unstable_enablePackageExports = false;

config.resolver.extraNodeModules = {
  ...require('node-libs-react-native'),
};

// Define which packages need package exports enabled
const modulesToEnableExports = ['@privy-io/expo', '@privy-io/expo/passkey'];

// Handle .js imports pointing to .ts files (common in Node ESM) and privy exports
config.resolver.resolveRequest = (context, moduleName, platform) => {
  // Force jose to use the browser build instead of Node
  if (moduleName === 'jose') {
    return context.resolveRequest(context, 'jose/dist/browser/index.js', platform);
  }
  // If the module needs package exports enabled
  if (modulesToEnableExports.includes(moduleName) || moduleName.startsWith('@privy-io/expo')) {
    const ctx = {
      ...context,
      unstable_enablePackageExports: true,
    };
    return ctx.resolveRequest(ctx, moduleName, platform);
  }

  if (moduleName.endsWith('.js')) {
    // Try resolving as .ts first
    const tsName = moduleName.replace(/\.js$/, '.ts');
    try {
      return context.resolveRequest(context, tsName, platform);
    } catch (e) {
      // Ignore and let it fall through
    }
  }

  // Fallback to default resolution
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
