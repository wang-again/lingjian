const { copyFile } = require('node:fs/promises');
const { dirname, join } = require('node:path');

async function buildWindows() {
  if (process.platform === 'win32' && !process.env.ELECTRON_BUILDER_NSIS_DIR) {
    require('app-builder-lib');
    const { getMakeNsisPath } = require('app-builder-lib/out/toolsets/windows');
    const { path: launcher } = await getMakeNsisPath('1.2.1');
    const bundle = dirname(launcher);
    const windows = join(bundle, 'windows');
    // Invoke the compiler directly to preserve quotes around NSIS command arguments.
    await copyFile(join(bundle, 'elevate.exe'), join(windows, 'elevate.exe'));
    process.env.ELECTRON_BUILDER_NSIS_DIR = windows;
    process.env.ELECTRON_BUILDER_NSIS_RESOURCES_DIR ||= windows;
  }
  require('electron-builder/cli.js');
}

buildWindows().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
