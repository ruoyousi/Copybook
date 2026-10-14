@echo off
setlocal
rem ============================================================
rem  Copybook 构建脚本
rem  功能: 构建 Release(前端 + Rust + 安装包), 并把 exe 复制到 out\
rem  用法: 在项目根目录双击运行, 或命令行执行 build.bat
rem
rem  注意: 本文件为 GBK 编码, 请勿用 UTF-8 保存,
rem        否则中文提示会乱码 / 语句被截断.
rem ============================================================
cd /d "%~dp0"

echo.
echo === 字帖生成器 Copybook ^| Release 构建 ===
echo.

rem ---- 0) 前置: Tauri CLI 的 Windows 原生绑定(npm 可选依赖 bug 会漏装) ----
if not exist "node_modules\@tauri-apps\cli-win32-x64-msvc" (
  echo [0/3] 补装 Tauri CLI 的 Windows 原生绑定 ...
  call npm install -D @tauri-apps/cli-win32-x64-msvc --registry=https://registry.npmmirror.com
  if errorlevel 1 goto fail
)

rem ---- 1) Release 构建: 前端 vue-tsc + vite, Rust 编译, MSI/NSIS 打包 ----
echo [1/3] 正在构建 Release, 首次编译需要数分钟, 请耐心等待 ...
call npm run tauri build
if errorlevel 1 goto fail

rem ---- 2) 复制 exe 到 out\ ----
if not exist "out" mkdir "out"
echo [2/3] 复制可执行文件到 out\
copy /y "src-tauri\target\release\copybook.exe" "out\copybook.exe" >nul
if errorlevel 1 goto fail
rem 绿色版若要支持笔顺贴, 需与 exe 同目录的 resources\(约 31MB);
rem 取消下一行注释即可一并复制:
rem if exist "src-tauri\target\release\resources" xcopy /e /i /y "src-tauri\target\release\resources" "out\resources" >nul

rem ---- 3) 汇总 ----
echo [3/3] 构建完成
echo.
echo   裸程序: out\copybook.exe
echo   安装包: src-tauri\target\release\bundle\nsis\Copybook_*_x64-setup.exe
echo           src-tauri\target\release\bundle\msi\Copybook_*_x64_en-US.msi
echo.
exit /b 0

:fail
echo.
echo [ERROR] 构建失败, 请查看上方日志.
exit /b 1
