# Android 打包工作流说明

工作流文件：[`.github/workflows/android.yml`](../workflows/android.yml)

## 触发方式

| 场景 | 说明 |
| --- | --- |
| 推送到 `main` / `arena/**` | 自动构建 **Debug + Release** APK 并上传为 Actions 产物 |
| Pull Request 到 `main` | 仅构建 Debug APK 用于验证 |
| Actions 页面手动运行 | 可选 `debug` / `release` / `both` |
| 发布 GitHub Release（打 tag） | 构建 Release APK + AAB，并自动附加到 Release 附件 |

## 下载 APK

1. 打开仓库 **Actions** → 左侧 **Android APK** → 选择最近一次运行；
2. 页面底部 **Artifacts** → 下载 `EasyTile-Android-<版本>`；
3. 解压后得到：
   - `EasyTile-<版本>-debug.apk`（包名 `com.easytile.app.debug`，可与正式版共存）
   - `EasyTile-<版本>-release.apk`（包名 `com.easytile.app`）

APK 传到手机后直接安装即可（需允许“安装未知来源应用”）。

## 正式签名（可选）

未配置签名时，`release` 使用 debug keystore，**可以直接安装**但无法上架 Google Play。
如需要正式签名，在仓库 **Settings → Secrets and variables → Actions** 中添加：

| Secret | 说明 |
| --- | --- |
| `EASY_TILE_KEYSTORE_BASE64` | keystore 文件的 Base64：`base64 -w0 easytile.jks` |
| `EASY_TILE_KEYSTORE_PASSWORD` | keystore 密码 |
| `EASY_TILE_KEY_ALIAS` | 密钥别名 |
| `EASY_TILE_KEY_PASSWORD` | 密钥密码 |

生成 keystore：

```bash
keytool -genkeypair -v \
  -keystore easytile.jks -storetype JKS \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -alias easytile -storepass <你的密码> -keypass <你的密码> \
  -dname "CN=EasyTile, OU=Mobile, O=EasyTile, L=Shanghai, S=Shanghai, C=CN"
```

> ⚠️ keystore 与密码请妥善保存，一旦丢失将无法覆盖升级已上架的应用。

## 版本号

修改 [`android/app/version.properties`](../../android/app/version.properties)：

```properties
versionCode=2
versionName=1.1.0
```

`versionCode` 每次发版必须递增。
