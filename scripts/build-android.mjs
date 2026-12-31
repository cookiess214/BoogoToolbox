#!/usr/bin/env node
// 生成安卓端用户包并构建 APK（用户端只读内容，与电脑端 vX.Y.Z 同步）
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKSPACE = resolve(ROOT, '..');
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const FROM_ARG = process.argv.indexOf('--from');
const WEB_SRC = FROM_ARG >= 0 ? resolve(ROOT, process.argv[FROM_ARG + 1] || '') : join(ROOT, 'desktop', 'app');
const ANDROID_DIR = join(ROOT, 'android');
const ASSETS_WEB = join(ANDROID_DIR, 'app', 'src', 'main', 'assets', 'web');
const APK_NAME = `boogo-toolbox-android-v${VERSION}.apk`;
const APK_OUT = join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'release', APK_NAME);

const SDK = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(WORKSPACE, 'build-tools', 'android-sdk');
const GRADLE = process.env.GRADLE_BIN || join(WORKSPACE, 'build-tools', 'gradle-8.9', 'bin', 'gradle.bat');
const GRADLE_HOME = process.env.GRADLE_USER_HOME || join(WORKSPACE, 'build-tools', 'gradle-home');

if (!existsSync(join(WEB_SRC, 'index.html'))) throw new Error(`用户端资源目录缺少 index.html：${WEB_SRC}`);
const NON_USER_ENTRY = 'work' + '.html';
if (existsSync(join(WEB_SRC, NON_USER_ENTRY)) || existsSync(join(WEB_SRC, 'assets', 'work'))) {
  throw new Error(`源目录包含非用户端内容，请使用 --from=.public-staging/desktop/app 或先构建 --target=user：${WEB_SRC}`);
}
if (!existsSync(GRADLE)) throw new Error(`未找到 Gradle：${GRADLE}`);
if (!existsSync(SDK)) throw new Error(`未找到 Android SDK：${SDK}`);

// 同步 user 构建产物（仅 index.html / assets / data），并把客户端标识改为 android
rmSync(ASSETS_WEB, { recursive: true, force: true });
mkdirSync(ASSETS_WEB, { recursive: true });
const androidIndex = readFileSync(join(WEB_SRC, 'index.html'), 'utf8')
  .replace(/\s*data-client="[^"]*"/, ' data-client="android"');
writeFileSync(join(ASSETS_WEB, 'index.html'), androidIndex, 'utf8');
for (const dir of ['assets', 'data']) {
  const src = join(WEB_SRC, dir);
  if (existsSync(src)) cpSync(src, join(ASSETS_WEB, dir), { recursive: true });
}

// 同步版本号
const gradleFile = join(ANDROID_DIR, 'app', 'build.gradle');
let gradleText = readFileSync(gradleFile, 'utf8');
const code = Number(VERSION.replace(/[^0-9]/g, '').slice(0, 6)) || 1;
gradleText = gradleText.replace(/versionCode\s+\d+/, `versionCode ${code}`).replace(/versionName\s+'[^']+'/, `versionName '${VERSION}'`);
writeFileSync(gradleFile, gradleText, 'utf8');
const mainFile = join(ANDROID_DIR, 'app', 'src', 'main', 'java', 'cn', 'xbgd', 'guide', 'toolbox', 'android', 'MainActivity.java');
writeFileSync(mainFile, readFileSync(mainFile, 'utf8').replace(/XbgdAndroid\/[\d.]+/, `XbgdAndroid/${VERSION}`), 'utf8');

console.log(`[android] 打包用户端资源 -> ${ASSETS_WEB}`);
const KEYSTORE = join(ANDROID_DIR, 'app', 'debug.keystore');
if (!existsSync(KEYSTORE)) {
  console.log('[android] 生成签名密钥 ->', KEYSTORE);
  const JDK_KEYTOOL = 'C:\\Program Files\\Java\\jdk-21\\bin\\keytool.exe';
  const keytoolBin = process.env.KEYTOOL_BIN || (existsSync(JDK_KEYTOOL) ? JDK_KEYTOOL : 'keytool');
  execFileSync(keytoolBin, [
    '-genkeypair', '-keystore', KEYSTORE, '-storepass', 'android',
    '-alias', 'androiddebugkey', '-keypass', 'android',
    '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10950',
    '-dname', 'CN=Android Debug,O=Android,C=US',
  ], { stdio: 'inherit' });
}
execFileSync(GRADLE, ['assembleRelease', '--no-daemon'], {
  cwd: ANDROID_DIR,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: {
    ...process.env,
    ANDROID_HOME: SDK,
    ANDROID_SDK_ROOT: SDK,
    GRADLE_USER_HOME: GRADLE_HOME,
  },
});

const built = join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
if (!existsSync(built)) throw new Error(`Gradle 未生成 APK：${built}`);
cpSync(built, APK_OUT);
console.log(`[android] 完成：${APK_OUT} (${statSync(APK_OUT).size} bytes)`);
