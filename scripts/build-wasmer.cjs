const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const api = path.join(root, 'api');
const web = path.join(root, 'web');
const build = path.join(root, 'build');
const pending = path.join(build, 'wasmer-pending');
const release = path.join(build, 'wasmer');
const output = path.join(pending, 'app');

function run(command, args, cwd, env = process.env) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed with status ${result.status}`);
}

function copyTree(source, target, extensions, strict = false) {
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) {
      if (strict) throw new Error(`Unexpected hidden asset: ${entry.name}`);
      continue;
    }
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Unexpected symbolic link: ${from}`);
    if (entry.isDirectory()) copyTree(from, to, extensions, strict);
    else if (entry.isFile() && extensions.includes(path.extname(entry.name).toLowerCase())) {
      fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    } else if (strict) {
      throw new Error(`Unexpected frontend asset: ${from}`);
    }
  }
}

if (fs.existsSync(release) || fs.existsSync(pending)) {
  throw new Error('A Wasmer build directory already exists. Review and remove build/wasmer or build/wasmer-pending before rebuilding.');
}

run('npm', ['run', 'build'], web, { ...process.env, VITE_API_BASE: '/api/v1' });
fs.mkdirSync(build, { recursive: true });
fs.mkdirSync(pending);
fs.mkdirSync(output);
for (const dir of ['app', 'config', 'routes', 'database/migrations', 'database/seeders']) {
  copyTree(path.join(api, dir), path.join(output, dir), ['.php', ...(dir === 'database/seeders' ? ['.csv'] : [])]);
}
for (const file of ['artisan', 'composer.json', 'composer.lock', 'bootstrap/app.php', 'public/index.php']) {
  const destination = path.join(output, file);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(path.join(api, file), destination, fs.constants.COPYFILE_EXCL);
}
fs.mkdirSync(path.join(output, 'wasmer'));
for (const file of ['php.ini', 'router.php']) {
  fs.copyFileSync(path.join(root, 'deploy', 'wasmer', file), path.join(output, 'wasmer', file), fs.constants.COPYFILE_EXCL);
}
for (const dir of ['bootstrap/cache', 'storage/app', 'storage/framework/cache/data', 'storage/framework/sessions', 'storage/framework/views', 'storage/logs']) {
  fs.mkdirSync(path.join(output, dir), { recursive: true });
}
copyTree(path.join(web, 'dist'), path.join(output, 'public'), [
  '.html', '.js', '.mjs', '.css', '.json', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.webp', '.woff', '.woff2', '.ttf',
], true);
run('composer', ['install', '--no-dev', '--no-scripts', '--no-plugins', '--optimize-autoloader', '--no-interaction'], output);
fs.renameSync(pending, release);
console.log(`Prepared Wasmer package at ${path.join(release, 'app')}`);
